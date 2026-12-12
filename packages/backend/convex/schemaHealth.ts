import { lintSchema, type SchemaLintFinding } from "@tessera-cms/core";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalQuery, type QueryCtx } from "./_generated/server";
import { permissionsOf, requirePermission } from "./lib/access";
import { authenticateToken } from "./lib/apiTokens";
import { tokenEnvironment } from "./lib/environments";
import { fail } from "./lib/errors";
import { query } from "./lib/functions";
import { loadSnapshot } from "./lib/snapshot";

/**
 * Schema health (MOD-17): the environment's schema linted (packages/core/src/schemaLint.ts),
 * with entry counts per model for the rules that depend on size. For the Studio's Schema health
 * panel, the Copilot's `lintSchema` tool and `GET /management/v1/schema/lint` (the CLI's
 * `tessera lint --live`). Fixes are ops the caller proposes as a draft changeset.
 */

/** Entries counted per model; enough to tell a large model (LARGE_MODEL_ENTRIES) apart. */
const COUNT_CAP = 1000;

async function lintEnvironment(
  ctx: QueryCtx,
  environmentId: Id<"environments">,
): Promise<{ findings: SchemaLintFinding[]; entryCounts: Record<string, number> }> {
  const snapshot = await loadSnapshot(ctx, environmentId);
  const entryCounts: Record<string, number> = {};
  for (const model of snapshot.models) {
    if (model.kind === "component") continue;
    const entries = await ctx.db
      .query("entries")
      .withIndex("by_env_model", (q) =>
        q.eq("environmentId", environmentId).eq("modelId", model.id),
      )
      .take(COUNT_CAP);
    // Trashed entries don't count.
    entryCounts[model.id] = entries.filter((entry) => entry.deletedAt === undefined).length;
  }
  return { findings: lintSchema(snapshot, { entryCounts }), entryCounts };
}

/** The Studio's Schema health panel: findings, worst first, at the current schema version. */
export const lint = query({
  args: { environmentId: v.id("environments") },
  handler: async (ctx, { environmentId }) => {
    const environment = await ctx.db.get(environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    await requirePermission(ctx, environment.projectId, "content:read");
    const { findings } = await lintEnvironment(ctx, environmentId);
    return { schemaVersion: environment.schemaVersion, findings };
  },
});

/** The Copilot's `lintSchema` tool, run for the person it works for. */
export const lintFor = internalQuery({
  args: { environmentId: v.id("environments"), userId: v.string() },
  handler: async (ctx, { environmentId, userId }) => {
    const environment = await ctx.db.get(environmentId);
    if (!environment) return { error: "Environment not found" };
    const permissions = await permissionsOf(ctx, environment.projectId, userId);
    if (!permissions?.includes("content:read")) return { error: "No access to this project" };
    return await lintEnvironment(ctx, environmentId);
  },
});

/** `GET /management/v1/schema/lint`: any valid token of the environment may read it. */
export const managementLint = internalQuery({
  args: { token: v.string() },
  returns: v.object({ status: v.number(), body: v.string() }),
  handler: async (ctx, { token: secret }) => {
    const token = await authenticateToken(ctx, secret);
    if (!token) {
      return {
        status: 401,
        body: JSON.stringify({
          error: { code: "UNAUTHENTICATED", message: "Invalid or expired API token" },
        }),
      };
    }
    const environment = await tokenEnvironment(ctx, token);
    if (!environment) {
      return {
        status: 404,
        body: JSON.stringify({ error: { code: "NOT_FOUND", message: "Environment not found" } }),
      };
    }
    const project = await ctx.db.get(environment.projectId);
    const { findings, entryCounts } = await lintEnvironment(ctx, environment._id);
    return {
      status: 200,
      body: JSON.stringify({
        project: project?.slug ?? null,
        environment: environment.apiId,
        schemaVersion: environment.schemaVersion,
        entryCounts,
        findings,
      }),
    };
  },
});
