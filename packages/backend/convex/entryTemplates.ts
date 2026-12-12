import { mergeLocalized, toApi, UNIQUE_CAPABLE_TYPES } from "@tessera-cms/core";
import { v } from "convex/values";
import { components } from "./_generated/api";
import { requirePermission } from "./lib/access";
import { audit } from "./lib/audit";
import { actorGuard, writableData } from "./lib/contentRules";
import { mapEntryData } from "./lib/entryCopy";
import { getDocument, NEUTRAL_LOCALE } from "./lib/entryStore";
import { assertLocale, createEntry, DRAFT, modelById } from "./lib/entryWrites";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";
import { getModelByApiId, loadSnapshot } from "./lib/snapshot";
import { assertNotTrashed } from "./lib/trash";

/**
 * Entry templates: an entry's values saved under a name, per model and shared in the project,
 * to start new entries from. Unique fields and slugs aren't saved, so each new entry gets its
 * own.
 */

const MAX_TEMPLATES = 100;

export const list = query({
  args: { environmentId: v.id("environments"), modelApiId: v.string() },
  returns: v.array(
    v.object({
      _id: v.id("entryTemplates"),
      name: v.string(),
      description: v.union(v.string(), v.null()),
      fields: v.number(),
      createdAt: v.number(),
      createdBy: v.union(v.string(), v.null()),
    }),
  ),
  handler: async (ctx, args) => {
    const environment = await ctx.db.get(args.environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    await requirePermission(ctx, environment.projectId, "content:read");
    const rows = await ctx.db
      .query("entryTemplates")
      .withIndex("by_project_model", (q) =>
        q.eq("projectId", environment.projectId).eq("modelApiId", args.modelApiId),
      )
      .take(MAX_TEMPLATES);
    const names = new Map<string, string | null>();
    for (const row of rows) {
      if (names.has(row.createdBy)) continue;
      names.set(
        row.createdBy,
        await ctx.runQuery(components.authUsername.public.getUsername, { userId: row.createdBy }),
      );
    }
    return rows
      .map((row) => ({
        _id: row._id,
        name: row.name,
        description: row.description ?? null,
        fields: Object.keys(row.data).length,
        createdAt: row._creationTime,
        createdBy: names.get(row.createdBy) ?? null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

/** Saves an entry's draft in `locale` (its neutral fields and that locale's) as a template. */
export const save = mutation({
  args: {
    entryId: v.id("entries"),
    locale: v.string(),
    name: v.string(),
    description: v.optional(v.string()),
  },
  returns: v.id("entryTemplates"),
  handler: async (ctx, args) => {
    const entry = await ctx.db.get(args.entryId);
    if (!entry) fail("NOT_FOUND", "Entry not found");
    assertNotTrashed(entry);
    const environment = await ctx.db.get(entry.environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    const { userId } = await requirePermission(ctx, entry.projectId, "content:create");
    assertLocale(environment, args.locale);
    const name = args.name.trim();
    if (!name || name.length > 80) {
      fail("VALIDATION_FAILED", "Give the template a name of up to 80 characters", {
        errors: [{ path: "name", code: "required", message: "Name it, in up to 80 characters" }],
      });
    }
    const snapshot = await loadSnapshot(ctx, environment._id);
    const model = modelById(snapshot, entry.modelId);
    const existing = await ctx.db
      .query("entryTemplates")
      .withIndex("by_project_model", (q) =>
        q.eq("projectId", entry.projectId).eq("modelApiId", model.apiId),
      )
      .take(MAX_TEMPLATES);
    if (existing.length >= MAX_TEMPLATES) {
      fail("VALIDATION_FAILED", `A model has at most ${MAX_TEMPLATES} templates`);
    }
    const neutral = await getDocument(ctx, entry._id, DRAFT, NEUTRAL_LOCALE);
    const own = await getDocument(ctx, entry._id, DRAFT, args.locale);
    const data = toApi(
      model,
      snapshot,
      mergeLocalized(
        model,
        snapshot,
        neutral?.data ?? {},
        own ? [{ locale: args.locale, data: own.data }] : [],
      ),
    );
    // Content permissions: a template holds only what the member can read (lib/contentRules.ts).
    const guard = await actorGuard(ctx, environment, userId, snapshot);
    const target = { modelId: model.id, locale: args.locale, stage: DRAFT, data };
    if (!guard.allows("read", target)) fail("NOT_FOUND", "Entry not found");
    for (const [apiId, level] of Object.entries(guard.fields(model.id))) {
      if (level === "hidden") delete data[apiId];
    }
    for (const field of model.fields) {
      if (field.type === "slug" || (field.unique && UNIQUE_CAPABLE_TYPES[field.type])) {
        delete data[field.apiId];
      }
    }
    const description = args.description?.trim();
    const templateId = await ctx.db.insert("entryTemplates", {
      projectId: entry.projectId,
      modelApiId: model.apiId,
      name,
      ...(description ? { description } : {}),
      locale: args.locale,
      data,
      createdBy: userId,
    });
    await audit(ctx, {
      projectId: entry.projectId,
      environmentId: environment._id,
      actorId: userId,
      action: "template.create",
      targetType: "entryTemplate",
      targetId: templateId,
      details: { model: model.apiId, name },
    });
    return templateId;
  },
});

export const remove = mutation({
  args: { templateId: v.id("entryTemplates") },
  returns: v.null(),
  handler: async (ctx, { templateId }) => {
    const template = await ctx.db.get(templateId);
    if (!template) fail("NOT_FOUND", "Template not found");
    const { userId } = await requirePermission(ctx, template.projectId, "content:create");
    await ctx.db.delete(templateId);
    await audit(ctx, {
      projectId: template.projectId,
      actorId: userId,
      action: "template.delete",
      targetType: "entryTemplate",
      targetId: templateId,
      details: { model: template.modelApiId, name: template.name },
    });
    return null;
  },
});

/**
 * Creates a draft entry from a template in `environmentId` (any environment of the template's
 * project), in `locale` or the default locale. Values the environment's schema doesn't take
 * are left out and noted.
 */
export const createEntryFrom = mutation({
  args: {
    templateId: v.id("entryTemplates"),
    environmentId: v.id("environments"),
    locale: v.optional(v.string()),
  },
  returns: v.object({ entryId: v.id("entries"), notes: v.array(v.string()) }),
  handler: async (ctx, args) => {
    const template = await ctx.db.get(args.templateId);
    const environment = await ctx.db.get(args.environmentId);
    if (!template || !environment || template.projectId !== environment.projectId) {
      fail("NOT_FOUND", "Template not found");
    }
    const { userId } = await requirePermission(ctx, environment.projectId, "content:create");
    const snapshot = await loadSnapshot(ctx, environment._id);
    const model = getModelByApiId(snapshot, template.modelApiId);
    const notes = new Set<string>();
    const mapped = await mapEntryData(ctx, {
      source: { snapshot, environmentId: null, model },
      target: { snapshot, environment, model },
      data: template.data,
      notes,
    });
    // Content permissions: hidden and read-only fields start at their initial values.
    const data = await writableData(ctx, { environment, userId, model, data: mapped });
    const entryId = await createEntry(ctx, {
      environment,
      userId,
      modelApiId: model.apiId,
      locale: args.locale ?? environment.defaultLocale,
      data,
    });
    return { entryId, notes: [...notes] };
  },
});
