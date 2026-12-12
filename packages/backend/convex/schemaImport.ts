import {
  getProjectTemplate,
  planSchemaImport,
  type SchemaImportPlan,
  type SchemaSnapshot,
  schemaImportResolutionV,
  schemaSnapshotV,
  templateSchema,
} from "@tessera-cms/core";
import { v } from "convex/values";
import { validate } from "convex-helpers/validators";
import type { Id } from "./_generated/dataModel";
import { internalMutation } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { authenticateToken } from "./lib/apiTokens";
import { proposeChangeset } from "./lib/changesets";
import { tokenEnvironment } from "./lib/environments";
import { fail } from "./lib/errors";
import { mutation } from "./lib/functions";
import { loadSnapshot } from "./lib/snapshot";
import { TOKEN_ACTOR } from "./lib/webhooks";

/**
 * Schema import (MOD-12): copies models, components, enumerations and taxonomies from another
 * project or environment the caller can read, or from a starter template, into a draft changeset
 * of this environment (packages/core/src/schemaImport.ts plans it). Nothing changes until someone
 * applies it under Schema → Proposed changes. Content and taxonomy terms aren't copied.
 */

const resolutionsV = v.record(v.string(), schemaImportResolutionV);

/** What the plan made of each item, for the caller to show. */
const summaryOf = (plan: SchemaImportPlan) =>
  plan.items.map((item) => ({
    kind: item.kind,
    apiId: item.apiId,
    action: item.action,
    targetApiId: item.targetApiId,
    dependency: !item.selected,
    adds: item.adds,
  }));

/**
 * The Studio's "Import schema…": the picked items (source apiIds) from another environment the
 * caller can read (content:read) or from a starter template, as a draft changeset (schema:write).
 * Fails INVALID_SCHEMA with the plan's issues.
 */
export const propose = mutation({
  args: {
    environmentId: v.id("environments"),
    source: v.union(
      v.object({ environmentId: v.id("environments") }),
      v.object({ template: v.string() }),
    ),
    items: v.array(v.string()),
    resolutions: resolutionsV,
    title: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const environment = await ctx.db.get(args.environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    const { userId } = await requirePermission(ctx, environment.projectId, "schema:write");
    let source: SchemaSnapshot;
    let sourceName: string;
    if ("template" in args.source) {
      const template = getProjectTemplate(args.source.template);
      if (!template) fail("NOT_FOUND", `No starter template "${args.source.template}"`);
      source = templateSchema(template);
      sourceName = `the ${template.name} template`;
    } else {
      const sourceEnvironment = await ctx.db.get(args.source.environmentId);
      if (!sourceEnvironment) fail("NOT_FOUND", "Source environment not found");
      // Reading another project's schema takes the same permission as reading its content.
      await requirePermission(ctx, sourceEnvironment.projectId, "content:read");
      const project = await ctx.db.get(sourceEnvironment.projectId);
      source = await loadSnapshot(ctx, sourceEnvironment._id);
      sourceName = `${project?.slug ?? "project"}/${sourceEnvironment.apiId}`;
    }
    if (args.items.length === 0) fail("VALIDATION_FAILED", "Pick at least one item to import");
    const plan = planSchemaImport(
      source,
      await loadSnapshot(ctx, environment._id),
      args.items,
      args.resolutions,
    );
    if (plan.issues.length > 0) {
      fail(
        "INVALID_SCHEMA",
        "The import doesn't fit this schema",
        plan.issues.map((issue) => ({ ...issue })),
      );
    }
    const changesetId = await proposeChangeset(ctx, {
      environment,
      userId,
      title: args.title ?? importTitle(plan, sourceName),
      source: "ui",
      ops: plan.ops,
    });
    return { changesetId, items: summaryOf(plan) };
  },
});

const importTitle = (plan: SchemaImportPlan, sourceName: string) => {
  const picked = plan.items.filter((item) => item.selected).map((item) => item.apiId);
  return `Import ${picked.join(", ")} from ${sourceName}`;
};

/**
 * `POST /management/v1/schema/import`: body `{ template?: string, snapshot?: SchemaSnapshot,
 * items: string[], resolutions?: Record<apiId, resolution>, title?: string, dryRun?: boolean }`.
 * The source is a starter template, or a schema the caller read with another token (the CLI's
 * `tessera schema import --from`). Answers the plan and, unless `dryRun`, the draft changeset.
 */
export const managementImport = internalMutation({
  args: { token: v.string(), body: v.string() },
  returns: v.object({ status: v.number(), body: v.string() }),
  handler: async (ctx, { token: secret, body: raw }) => {
    const respond = (status: number, body: unknown) => ({ status, body: JSON.stringify(body) });
    const error = (status: number, code: string, message: string, details?: unknown) =>
      respond(status, { error: { code, message, ...(details === undefined ? {} : { details }) } });
    const token = await authenticateToken(ctx, secret);
    if (!token) return error(401, "UNAUTHENTICATED", "Invalid or expired API token");
    const environment = await tokenEnvironment(ctx, token);
    if (!environment) return error(404, "NOT_FOUND", "Environment not found");

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      body = undefined;
    }
    const bodyV = v.object({
      template: v.optional(v.string()),
      snapshot: v.optional(schemaSnapshotV),
      items: v.array(v.string()),
      resolutions: v.optional(resolutionsV),
      title: v.optional(v.string()),
      dryRun: v.optional(v.boolean()),
    });
    const usage = "Send { template | snapshot, items, resolutions?, title?, dryRun? }";
    if (!validate(bodyV, body)) return error(400, "BAD_REQUEST", usage);
    if (!body.dryRun && !token.permissions.includes("schema:write")) {
      return error(403, "FORBIDDEN", "This token can't change the schema: give it schema:write");
    }
    let source: SchemaSnapshot;
    let sourceName = "another schema";
    if (body.template !== undefined && body.snapshot === undefined) {
      const template = getProjectTemplate(body.template);
      if (!template) return error(404, "NOT_FOUND", `No starter template "${body.template}"`);
      source = templateSchema(template);
      sourceName = `the ${template.name} template`;
    } else if (body.snapshot !== undefined && body.template === undefined) {
      source = body.snapshot;
    } else return error(400, "BAD_REQUEST", usage);
    const plan = planSchemaImport(
      source,
      await loadSnapshot(ctx, environment._id),
      body.items,
      body.resolutions ?? {},
    );
    const result = { items: summaryOf(plan), ops: plan.ops, issues: plan.issues };
    if (plan.issues.length > 0) {
      return error(422, "INVALID_SCHEMA", "The import doesn't fit this schema", plan.issues);
    }
    if (body.dryRun) return respond(200, result);
    const changesetId: Id<"schemaChangesets"> = await proposeChangeset(ctx, {
      environment,
      userId: `${TOKEN_ACTOR}${token._id}`,
      title: body.title ?? importTitle(plan, sourceName),
      source: "code",
      ops: plan.ops,
    });
    return respond(200, { ...result, changesetId });
  },
});
