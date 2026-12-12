import { isMissingValue, toStored } from "@tessera-cms/core";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { fieldLivesIn, replaceDocumentData } from "./lib/entryStore";
import { loadSnapshot } from "./lib/snapshot";

/**
 * Migration values (FS-05, core migrationValue.ts): after a changeset that made a field required
 * with a `migrationValue` applies, this fills the field in the model's entries that have no
 * value, in every stage and in every locale document the field lives in. One batch of entries
 * per run, rescheduled until done; a value someone set in between is kept, so re-runs are safe.
 * Versions keep what was published.
 */

/** Entries per run: each run touches every document of an entry. */
const ENTRY_BATCH = 50;

export const fill = internalMutation({
  args: {
    environmentId: v.id("environments"),
    modelId: v.string(),
    fieldId: v.string(),
    /** API data, as the op carried it. */
    value: v.any(),
    cursor: v.union(v.string(), v.null()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const snapshot = await loadSnapshot(ctx, args.environmentId);
    const model = snapshot.models.find((candidate) => candidate.id === args.modelId);
    const field = model?.fields.find((candidate) => candidate.id === args.fieldId);
    // The field is gone, or another change took its requirement back: nothing to fill.
    if (!model || !field?.required) return null;
    const stored = toStored(model, snapshot, { [field.apiId]: args.value })[field.id];
    if (stored === undefined) return null;
    const page = await ctx.db
      .query("entries")
      .withIndex("by_env_model", (q) =>
        q.eq("environmentId", args.environmentId).eq("modelId", args.modelId),
      )
      .paginate({ numItems: ENTRY_BATCH, cursor: args.cursor });
    for (const entry of page.page) {
      const docs = await ctx.db
        .query("entryDocuments")
        .withIndex("by_entry_stage_locale", (q) => q.eq("entryId", entry._id))
        .collect();
      for (const doc of docs) {
        if (!fieldLivesIn(field, doc.locale) || !isMissingValue(doc.data[field.id])) continue;
        await replaceDocumentData(ctx, doc, { ...doc.data, [field.id]: stored }, model, snapshot);
      }
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.fieldMigrations.fill, {
        ...args,
        cursor: page.continueCursor,
      });
    }
    return null;
  },
});
