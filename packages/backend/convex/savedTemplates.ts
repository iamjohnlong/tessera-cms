import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { getInstanceRole, requirePermission } from "./lib/access";
import { audit } from "./lib/audit";
import { requireUserId } from "./lib/auth";
import { contentGuard } from "./lib/contentRules";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";
import { logEvent } from "./lib/log";
import { captureTemplate, SAVED_TEMPLATE_PREFIX } from "./lib/savedTemplates";
import { importEntries, importTerms, MAX_IMPORT_BATCH, MAX_TERM_BATCH } from "./lib/transfer";

/**
 * Saved project templates (ORG-03, docs/PROJECTS.md): "Save as template" keeps an environment's
 * schema and settings (and optionally its content as sample entries) in the instance; "New
 * project" offers them next to the starter templates, as `saved:<id>` (convex/projects.ts
 * `create`, lib/savedTemplates.ts).
 */

const isInstanceAdmin = (role: string | null) => role === "owner" || role === "admin";

/** The saved templates, for those who can create projects (instance owners and admins). */
export const list = query({
  args: {},
  returns: v.array(
    v.object({
      id: v.string(),
      name: v.string(),
      description: v.optional(v.string()),
      sourceName: v.string(),
      models: v.array(v.object({ displayName: v.string(), kind: v.string() })),
      enumerations: v.number(),
      samples: v.number(),
      createdAt: v.number(),
    }),
  ),
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    if (!isInstanceAdmin(await getInstanceRole(ctx, userId))) return [];
    const templates = await ctx.db.query("savedTemplates").order("desc").take(100);
    return templates.map((template) => ({
      id: `${SAVED_TEMPLATE_PREFIX}${template._id}`,
      name: template.name,
      ...(template.description ? { description: template.description } : {}),
      sourceName: template.sourceName,
      models: template.schema.models.map(({ displayName, kind }) => ({ displayName, kind })),
      enumerations: template.schema.enumerations.length,
      samples: template.samples.length,
      createdAt: template._creationTime,
    }));
  },
});

/**
 * Saves an environment as a template (settings:write in its project, and an instance owner or
 * admin, since templates belong to the instance). With `includeContent`, its entries (as the
 * saver can read them) and taxonomy terms come along as sample content.
 */
export const save = mutation({
  args: {
    environmentId: v.id("environments"),
    name: v.string(),
    description: v.optional(v.string()),
    includeContent: v.boolean(),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const environment = await ctx.db.get(args.environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    const { userId } = await requirePermission(ctx, environment.projectId, "settings:write");
    if (!isInstanceAdmin(await getInstanceRole(ctx, userId))) {
      fail("FORBIDDEN", "Only instance owners and admins can save project templates");
    }
    const name = args.name.trim();
    if (!name || name.length > 64) {
      fail("VALIDATION_FAILED", "A template needs a name of up to 64 characters", {
        field: "name",
      });
    }
    const description = args.description?.trim();
    const project = await ctx.db.get(environment.projectId);
    const captured = await captureTemplate(ctx, {
      environment,
      content: args.includeContent,
      guard: await contentGuard(ctx, { environment, principal: { kind: "user", userId } }),
    });
    const templateId = await ctx.db.insert("savedTemplates", {
      name,
      ...(description ? { description: description.slice(0, 280) } : {}),
      sourceName: `${project?.name ?? "Project"} / ${environment.displayName}`,
      ...captured,
      createdBy: userId,
    });
    await audit(ctx, {
      projectId: environment.projectId,
      environmentId: environment._id,
      actorId: userId,
      action: "projectTemplate.save",
      targetType: "savedTemplate",
      targetId: templateId,
      details: { name, samples: captured.samples.length },
    });
    return `${SAVED_TEMPLATE_PREFIX}${templateId}`;
  },
});

/** Deletes a saved template; projects made from it keep what they got. */
export const remove = mutation({
  args: { id: v.string() },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const userId = await requireUserId(ctx);
    if (!isInstanceAdmin(await getInstanceRole(ctx, userId))) {
      fail("FORBIDDEN", "Only instance owners and admins can delete project templates");
    }
    const templateId = ctx.db.normalizeId("savedTemplates", id.slice(SAVED_TEMPLATE_PREFIX.length));
    if (templateId && (await ctx.db.get(templateId))) await ctx.db.delete(templateId);
    return null;
  },
});

/**
 * Imports a template's sample content into a new project's environment, a batch per run: its
 * taxonomy terms, then its entries in two passes (create drafts, then link and publish), through
 * lib/transfer.ts like any bundle import. An entry that fails is logged and skipped.
 */
export const importSamples = internalMutation({
  args: {
    templateId: v.id("savedTemplates"),
    environmentId: v.id("environments"),
    userId: v.string(),
    phase: v.union(v.literal("terms"), v.literal("create"), v.literal("link")),
    offset: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const [template, environment] = await Promise.all([
      ctx.db.get(args.templateId),
      ctx.db.get(args.environmentId),
    ]);
    if (!template || !environment || !(await ctx.db.get(environment.projectId))) return null;
    const source = `template:${template._id}`;
    const batch = args.phase === "terms" ? MAX_TERM_BATCH : MAX_IMPORT_BATCH;
    const total = args.phase === "terms" ? template.terms.length : template.samples.length;
    let failed = 0;
    if (args.phase === "terms") {
      const results = await importTerms(ctx, {
        environment,
        userId: args.userId,
        source,
        terms: template.terms.slice(args.offset, args.offset + batch),
      });
      failed = results.filter((result) => result.status === "failed").length;
    } else {
      const results = await importEntries(ctx, {
        environment,
        userId: args.userId,
        source,
        pass: args.phase,
        entries: template.samples.slice(args.offset, args.offset + batch),
        locales: {},
      });
      failed = results.filter((result) => result.error !== undefined).length;
    }
    if (failed > 0) {
      logEvent("warn", "template.samples_failed", {
        template: template._id,
        environment: environment._id,
        phase: args.phase,
        failed,
      });
    }
    const next =
      args.offset + batch < total
        ? { phase: args.phase, offset: args.offset + batch }
        : args.phase === "terms"
          ? { phase: "create" as const, offset: 0 }
          : args.phase === "create"
            ? { phase: "link" as const, offset: 0 }
            : undefined;
    if (next) {
      await ctx.scheduler.runAfter(0, internal.savedTemplates.importSamples, { ...args, ...next });
    }
    return null;
  },
});
