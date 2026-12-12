import {
  isDeepEqual,
  isSharedComponentField,
  type ModelDef,
  normalizeStage,
  type SchemaSnapshot,
  withItemIds,
} from "@tessera-cms/core";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { NEUTRAL_LOCALE, rewriteStage, stageDocuments } from "./lib/entryStore";
import { loadSnapshot } from "./lib/snapshot";

/**
 * The component item id backfill (docs/LOCALIZATION.md, "Upgrading"): gives every component item
 * of stored entry data an id: each stage's documents, published versions, draft history and
 * trashed documents. Localized inner values stored in the shared structure, from before
 * component fields could be localized, move to the default locale's document. Items with an id
 * keep it, so running it again changes nothing.
 *
 *   npx convex run itemIds:start
 */

const ENTRY_BATCH = 25;

/** Starts a backfill run for every environment; returns how many. */
export const start = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const environments = await ctx.db.query("environments").take(1000);
    for (const environment of environments) {
      await ctx.scheduler.runAfter(0, internal.itemIds.run, {
        environmentId: environment._id,
        cursor: null,
      });
    }
    return environments.length;
  },
});

/** One batch of entries of an environment; schedules the next until every entry is done. */
export const run = internalMutation({
  args: { environmentId: v.id("environments"), cursor: v.union(v.string(), v.null()) },
  returns: v.null(),
  handler: async (ctx, { environmentId, cursor }) => {
    const environment = await ctx.db.get(environmentId);
    if (!environment) return null;
    const snapshot = await loadSnapshot(ctx, environmentId);
    const page = await ctx.db
      .query("entries")
      .withIndex("by_env_model", (q) => q.eq("environmentId", environmentId))
      .paginate({ numItems: ENTRY_BATCH, cursor });
    for (const entry of page.page) {
      const model = snapshot.models.find((candidate) => candidate.id === entry.modelId);
      if (!model?.fields.some((field) => field.type === "component")) continue;
      const withIds = <T extends { _id: unknown; data: Record<string, unknown> }>(row: T) => ({
        ...row,
        data: withItemIds(model, snapshot, row.data),
      });

      const docs = await ctx.db
        .query("entryDocuments")
        .withIndex("by_entry_stage_locale", (q) => q.eq("entryId", entry._id))
        .collect();
      const updated = [];
      for (const doc of docs) {
        const next = withIds(doc);
        if (!isDeepEqual(next.data, doc.data)) await ctx.db.patch(doc._id, { data: next.data });
        updated.push(next);
      }
      if (holdsLegacyValues(model, snapshot)) {
        for (const stage of new Set(updated.map((doc) => doc.stage))) {
          const stageDocs = updated.filter((doc) => doc.stage === stage);
          if (!stageDocs.some((doc) => doc.locale === NEUTRAL_LOCALE)) continue;
          const next = normalizeStage({
            model,
            snapshot,
            docs: stageDocuments(stageDocs),
            defaultLocale: environment.defaultLocale,
          });
          await rewriteStage(ctx, { model, snapshot, docs: stageDocs, next });
        }
      }

      const [versions, history, trashed] = await Promise.all([
        ctx.db
          .query("entryVersions")
          .withIndex("by_entry_revision", (q) => q.eq("entryId", entry._id))
          .collect(),
        ctx.db
          .query("draftHistory")
          .withIndex("by_entry", (q) => q.eq("entryId", entry._id))
          .collect(),
        ctx.db
          .query("trashedDocuments")
          .withIndex("by_entry", (q) => q.eq("entryId", entry._id))
          .collect(),
      ]);
      for (const row of [...versions, ...history, ...trashed]) {
        const next = withIds(row);
        if (!isDeepEqual(next.data, row.data)) await ctx.db.patch(row._id, { data: next.data });
      }
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.itemIds.run, {
        environmentId,
        cursor: page.continueCursor,
      });
    }
    return null;
  },
});

/**
 * Whether the model's shared components have localized inner fields, whose values may still be
 * in the structure.
 */
function holdsLegacyValues(model: ModelDef, snapshot: SchemaSnapshot): boolean {
  const seen = new Set<string>();
  const visit = (owner: ModelDef): boolean =>
    owner.fields.some((field) => {
      if (!isSharedComponentField(field)) return false;
      return (field.config?.allowedComponentIds ?? []).some((id) => {
        const component = snapshot.models.find((candidate) => candidate.id === id);
        if (!component || seen.has(id)) return false;
        seen.add(id);
        return component.fields.some((inner) => inner.localized) || visit(component);
      });
    });
  return visit(model);
}
