import { diffSchemas, EMPTY_SNAPSHOT } from "@tessera-cms/core";
import type { BundleEntry, BundleTerm } from "@tessera-cms/importers";
import type { WithoutSystemFields } from "convex/server";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { applyChangeset, proposeChangeset } from "./changesets";
import type { ContentGuard } from "./contentRules";
import { fail } from "./errors";
import { loadSnapshot } from "./snapshot";
import { exportEntries, exportTerms } from "./transfer";

/**
 * Saved project templates (ORG-03, convex/savedTemplates.ts, docs/PROJECTS.md): an environment's
 * schema and settings, and optionally its content as sample entries, kept in the instance and
 * offered in "New project" as `saved:<id>`.
 */

export const SAVED_TEMPLATE_PREFIX = "saved:";
/** Sample entries a template keeps at most. */
export const MAX_TEMPLATE_ENTRIES = 200;
const MAX_TEMPLATE_TERMS = 1000;
/** A template is one document: it must stay under Convex's 1 MiB limit. */
export const MAX_TEMPLATE_BYTES = 900_000;

/** The saved template `saved:<id>` names, or NOT_FOUND. */
export async function savedTemplateOf(
  ctx: MutationCtx,
  id: string,
): Promise<Doc<"savedTemplates">> {
  const templateId = ctx.db.normalizeId("savedTemplates", id.slice(SAVED_TEMPLATE_PREFIX.length));
  const template = templateId ? await ctx.db.get(templateId) : null;
  if (!template) fail("NOT_FOUND", "That saved template doesn't exist any more");
  return template;
}

/**
 * What a template of `environment` keeps: its locales, stages, schema, brand kit and workflows,
 * and with `content` its entries (every stage, as `guard` lets the saver read them) and
 * taxonomy terms. Fails VALIDATION_FAILED when the content is more than a template holds.
 */
export async function captureTemplate(
  ctx: MutationCtx,
  args: {
    environment: Doc<"environments">;
    content: boolean;
    guard: ContentGuard;
  },
): Promise<
  Pick<
    WithoutSystemFields<Doc<"savedTemplates">>,
    "settings" | "schema" | "brandKit" | "workflows" | "samples" | "terms"
  >
> {
  const { environment } = args;
  const [schema, brandKit, workflows] = await Promise.all([
    loadSnapshot(ctx, environment._id),
    ctx.db
      .query("brandKits")
      .withIndex("by_environment", (q) => q.eq("environmentId", environment._id))
      .first(),
    ctx.db
      .query("workflows")
      .withIndex("by_env", (q) => q.eq("environmentId", environment._id))
      .take(100),
  ]);
  const samples: BundleEntry[] = [];
  const terms: BundleTerm[] = [];
  if (args.content) {
    let cursor: string | null = null;
    for (;;) {
      const page = await exportEntries(ctx, {
        environment,
        stages: environment.stages.map((stage) => stage.apiId),
        guard: args.guard,
        cursor,
        numItems: 100,
      });
      samples.push(...page.entries);
      if (samples.length > MAX_TEMPLATE_ENTRIES) {
        fail(
          "VALIDATION_FAILED",
          `A template keeps at most ${MAX_TEMPLATE_ENTRIES} sample entries: save it without content`,
        );
      }
      if (page.isDone) break;
      cursor = page.continueCursor;
    }
    cursor = null;
    for (;;) {
      const page = await exportTerms(ctx, { environment, cursor, numItems: 100 });
      terms.push(...page.terms);
      if (terms.length > MAX_TEMPLATE_TERMS) {
        fail("VALIDATION_FAILED", `A template keeps at most ${MAX_TEMPLATE_TERMS} taxonomy terms`);
      }
      if (page.isDone) break;
      cursor = page.continueCursor;
    }
  }
  let kit: Doc<"savedTemplates">["brandKit"];
  if (brandKit) {
    const {
      _id,
      _creationTime,
      projectId: _p,
      environmentId: _e,
      updatedBy: _u,
      ...fields
    } = brandKit;
    kit = fields;
  }
  const captured = {
    settings: {
      defaultLocale: environment.defaultLocale,
      locales: environment.locales,
      stages: environment.stages,
    },
    schema,
    ...(kit ? { brandKit: kit } : {}),
    workflows: workflows.map(({ name, modelIds, steps, overrideRoleKeys, locales, perLocale }) => ({
      name,
      modelIds,
      steps,
      overrideRoleKeys,
      ...(locales ? { locales } : {}),
      ...(perLocale ? { perLocale } : {}),
    })),
    samples,
    terms,
  };
  if (JSON.stringify(captured).length > MAX_TEMPLATE_BYTES) {
    fail(
      "VALIDATION_FAILED",
      "This environment is too big for a template (900 KB): save it without content",
    );
  }
  return captured;
}

/**
 * Applies a saved template to a new project's `main` environment (created with the template's
 * locales and stages): its schema as one changeset (stable ids kept), its brand kit and
 * workflows; with `sampleContent`, its terms and entries are imported in the background
 * (convex/savedTemplates.ts `importSamples`).
 */
export async function applySavedTemplate(
  ctx: MutationCtx,
  args: {
    environmentId: Id<"environments">;
    userId: string;
    template: Doc<"savedTemplates">;
    sampleContent: boolean;
  },
): Promise<void> {
  const { template, userId, environmentId } = args;
  const environment = await ctx.db.get(environmentId);
  if (!environment) fail("NOT_FOUND", "Environment not found");
  const ops = diffSchemas(EMPTY_SNAPSHOT, template.schema);
  if (ops.length > 0) {
    const changesetId = await proposeChangeset(ctx, {
      environment,
      userId,
      title: `Apply the ${template.name} template`,
      source: "ui",
      ops,
    });
    const changeset = await ctx.db.get(changesetId);
    if (!changeset) fail("NOT_FOUND", "Changeset not found");
    await applyChangeset(ctx, { changeset, environment, userId, confirmDestructive: false });
  }
  if (template.brandKit) {
    await ctx.db.insert("brandKits", {
      projectId: environment.projectId,
      environmentId,
      ...template.brandKit,
      updatedBy: userId,
    });
  }
  for (const workflow of template.workflows) {
    await ctx.db.insert("workflows", {
      projectId: environment.projectId,
      environmentId,
      ...workflow,
      createdBy: userId,
      updatedBy: userId,
    });
  }
  if (args.sampleContent && (template.samples.length > 0 || template.terms.length > 0)) {
    await ctx.scheduler.runAfter(0, internal.savedTemplates.importSamples, {
      templateId: template._id,
      environmentId,
      userId,
      phase: "terms",
      offset: 0,
    });
  }
}
