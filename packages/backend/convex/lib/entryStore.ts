import {
  buildSearchText,
  indexValues,
  type ModelDef,
  referencedEntryIds,
  type StoredData,
  UNIQUE_CAPABLE_TYPES,
} from "@tessera/core";
import { getConvexSize, type Value } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { clearAssetUsage, insertAssetUsage } from "./assetUsage";
import { fail } from "./errors";
import {
  afterDocumentRemoved,
  afterPathChange,
  indexedPath,
  insertHierarchyRows,
} from "./hierarchy";
import { insertTaxonomyWithinRows } from "./taxonomies";
import { deleteEntryVariants } from "./variantStore";

/** Stays under Convex's 1 MiB document limit with room for the other columns. */
export const MAX_DOCUMENT_DATA_BYTES = 900_000;

/** The locale-neutral document of an entry in a stage; it exists iff the entry is in the stage. */
export const NEUTRAL_LOCALE = "*";

/** Whether a field's value lives in documents of `locale` ("*" for non-localized fields). */
export function fieldLivesIn(field: { localized: boolean }, locale: string): boolean {
  return field.localized ? locale !== NEUTRAL_LOCALE : locale === NEUTRAL_LOCALE;
}

/**
 * Rebuilds the `fieldIndex` and `entryReferences` rows of one document from its data.
 * Every content write calls this, so filters and reverse lookups never drift from content.
 */
export async function reindexDocument(
  ctx: MutationCtx,
  doc: Doc<"entryDocuments">,
  model: ModelDef,
): Promise<void> {
  // Hierarchies: the path before, so descendants follow when it changes (lib/hierarchy.ts).
  const pathBefore = model.hierarchical ? await indexedPath(ctx, doc) : null;
  await clearDocumentRows(ctx, doc);

  for (const field of model.fields) {
    if (!fieldLivesIn(field, doc.locale)) continue;
    const value = doc.data[field.id];
    for (const indexValue of indexValues(field, value)) {
      await ctx.db.insert("fieldIndex", {
        environmentId: doc.environmentId,
        modelId: doc.modelId,
        stage: doc.stage,
        locale: doc.locale,
        fieldId: field.id,
        value: indexValue,
        entryId: doc.entryId,
      });
    }
    // Taxonomies: `@` rows for each term and its ancestors (lib/taxonomies.ts).
    await insertTaxonomyWithinRows(ctx, doc, field);
    // References and rich text embeds both become reference rows (reverse lookups, "where used").
    for (const [position, target] of referencedEntryIds(field, value).entries()) {
      const toEntryId = ctx.db.normalizeId("entries", target);
      if (!toEntryId) continue;
      await ctx.db.insert("entryReferences", {
        environmentId: doc.environmentId,
        stage: doc.stage,
        locale: doc.locale,
        fromEntryId: doc.entryId,
        fromModelId: doc.modelId,
        fieldId: field.id,
        toEntryId,
        position,
      });
    }
  }
  // Assets: where each asset is used, inside components too (lib/assetUsage.ts).
  await insertAssetUsage(ctx, doc, model, (field) => fieldLivesIn(field, doc.locale));
  if (model.hierarchical) {
    await afterPathChange(ctx, doc, pathBefore, await insertHierarchyRows(ctx, doc, model));
  }
}

/**
 * Deletes the `fieldIndex` and `entryReferences` rows derived from one document, or only the
 * rows of `fieldId` when given.
 */
export async function clearDocumentRows(
  ctx: MutationCtx,
  doc: Doc<"entryDocuments">,
  fieldId?: string,
): Promise<void> {
  const [indexRows, referenceRows] = await Promise.all([
    ctx.db
      .query("fieldIndex")
      .withIndex("by_entry", (q) =>
        q.eq("entryId", doc.entryId).eq("stage", doc.stage).eq("locale", doc.locale),
      )
      .collect(),
    ctx.db
      .query("entryReferences")
      .withIndex("by_from", (q) =>
        q.eq("fromEntryId", doc.entryId).eq("stage", doc.stage).eq("locale", doc.locale),
      )
      .collect(),
  ]);
  for (const row of [...indexRows, ...referenceRows]) {
    if (fieldId === undefined || row.fieldId === fieldId) await ctx.db.delete(row._id);
  }
  // Assets: the document's usage rows (lib/assetUsage.ts).
  await clearAssetUsage(ctx, doc, fieldId);
}

/** Deletes a document together with its index and reference rows. */
export async function deleteDocument(ctx: MutationCtx, doc: Doc<"entryDocuments">): Promise<void> {
  await clearDocumentRows(ctx, doc);
  await ctx.db.delete(doc._id);
  // Hierarchies: children lose their path in this stage (lib/hierarchy.ts).
  await afterDocumentRemoved(ctx, doc);
}

/** Replaces a document's data, refreshing its search text and index rows. */
export async function replaceDocumentData(
  ctx: MutationCtx,
  doc: Doc<"entryDocuments">,
  data: StoredData,
  model: ModelDef,
): Promise<void> {
  const searchText = buildSearchText(model, data);
  await ctx.db.patch(doc._id, { data, searchText });
  await reindexDocument(ctx, { ...doc, data, searchText }, model);
}

/**
 * Creates or replaces the document of (entry, stage, locale). Every content write goes through
 * here, so size limits, search text and index rows are always applied together.
 */
export async function writeDocument(
  ctx: MutationCtx,
  args: {
    entry: Doc<"entries">;
    stage: string;
    locale: string;
    data: StoredData;
    model: ModelDef;
    userId: string;
    now: number;
    publishedAt?: number;
  },
): Promise<void> {
  const { entry, stage, locale, data, model, userId, now, publishedAt } = args;
  const size = getConvexSize(data as Value);
  if (size > MAX_DOCUMENT_DATA_BYTES) {
    fail(
      "DOCUMENT_TOO_LARGE",
      `The ${locale} content is ${size} bytes; the limit is ${MAX_DOCUMENT_DATA_BYTES}`,
      {
        locale,
        size,
      },
    );
  }
  const fields = {
    data,
    searchText: buildSearchText(model, data),
    updatedAt: now,
    updatedBy: userId,
    ...(publishedAt === undefined ? {} : { publishedAt }),
  };
  const existing = await getDocument(ctx, entry._id, stage, locale);
  if (existing) {
    await ctx.db.patch(existing._id, fields);
    await reindexDocument(ctx, { ...existing, ...fields }, model);
    return;
  }
  const docId = await ctx.db.insert("entryDocuments", {
    projectId: entry.projectId,
    environmentId: entry.environmentId,
    modelId: entry.modelId,
    entryId: entry._id,
    stage,
    locale,
    ...fields,
  });
  const inserted = await ctx.db.get(docId);
  if (inserted) await reindexDocument(ctx, inserted, model);
}

export async function getDocument(
  ctx: QueryCtx | MutationCtx,
  entryId: Id<"entries">,
  stage: string,
  locale: string,
): Promise<Doc<"entryDocuments"> | null> {
  return await ctx.db
    .query("entryDocuments")
    .withIndex("by_entry_stage_locale", (q) =>
      q.eq("entryId", entryId).eq("stage", stage).eq("locale", locale),
    )
    .unique();
}

/**
 * Neutral data plus localized data, where each localized field takes its value from the first
 * locale in `localeChain` whose document has that field.
 */
export function mergeLocales(
  docs: readonly Doc<"entryDocuments">[],
  localeChain: readonly string[],
): StoredData {
  const merged: StoredData = { ...docs.find((doc) => doc.locale === NEUTRAL_LOCALE)?.data };
  for (const locale of localeChain) {
    const doc = docs.find((candidate) => candidate.locale === locale);
    if (!doc) continue;
    for (const [fieldId, value] of Object.entries(doc.data)) {
      if (!(fieldId in merged)) merged[fieldId] = value;
    }
  }
  return merged;
}

/**
 * Fails with UNIQUE_VIOLATION when another entry in `stage` already holds one of the unique
 * values in `data` (the data of the `locale` document).
 */
export async function assertUnique(
  ctx: QueryCtx | MutationCtx,
  args: {
    model: ModelDef;
    environmentId: Id<"environments">;
    stage: string;
    locale: string;
    data: StoredData;
    entryId: Id<"entries">;
  },
): Promise<void> {
  const { model, environmentId, stage, locale, data, entryId } = args;
  for (const field of model.fields) {
    if (!field.unique || !UNIQUE_CAPABLE_TYPES[field.type] || !fieldLivesIn(field, locale))
      continue;
    const value = data[field.id];
    if (typeof value !== "string" && typeof value !== "number") continue;
    if (value === "") continue;
    const rows = await ctx.db
      .query("fieldIndex")
      .withIndex("by_value", (q) =>
        q
          .eq("environmentId", environmentId)
          .eq("modelId", model.id)
          .eq("stage", stage)
          .eq("locale", locale)
          .eq("fieldId", field.id)
          .eq("value", value),
      )
      .take(2);
    if (rows.some((row) => row.entryId !== entryId)) {
      fail("UNIQUE_VIOLATION", `Another entry already uses this ${field.displayName}`, {
        field: field.apiId,
        value,
      });
    }
  }
}

/** Deletes an entry's documents, index rows, reference rows and versions in every stage. */
export async function deleteEntryEverywhere(
  ctx: MutationCtx,
  entryId: Id<"entries">,
): Promise<void> {
  const docs = await ctx.db
    .query("entryDocuments")
    .withIndex("by_entry_stage_locale", (q) => q.eq("entryId", entryId))
    .collect();
  for (const doc of docs) await deleteDocument(ctx, doc);
  const versions = await ctx.db
    .query("entryVersions")
    .withIndex("by_entry_revision", (q) => q.eq("entryId", entryId))
    .collect();
  for (const version of versions) await ctx.db.delete(version._id);
  // Variants: their documents and versions (lib/variantStore.ts).
  await deleteEntryVariants(ctx, entryId);
  // Everything else that hangs off the entry goes with it.
  const [history, favorites, comments, notifications, presence] = await Promise.all([
    ctx.db
      .query("draftHistory")
      .withIndex("by_entry", (q) => q.eq("entryId", entryId))
      .collect(),
    ctx.db
      .query("favorites")
      .withIndex("by_entry", (q) => q.eq("entryId", entryId))
      .collect(),
    ctx.db
      .query("comments")
      .withIndex("by_entry", (q) => q.eq("entryId", entryId))
      .collect(),
    ctx.db
      .query("notifications")
      .withIndex("by_entry", (q) => q.eq("entryId", entryId))
      .collect(),
    ctx.db
      .query("presence")
      .withIndex("by_entry", (q) => q.eq("entryId", entryId))
      .collect(),
  ]);
  for (const row of [...history, ...favorites, ...comments, ...notifications, ...presence]) {
    await ctx.db.delete(row._id);
  }
  // Review workflows: the entry's moves between steps (lib/workflowMoves.ts).
  const transitions = await ctx.db
    .query("entryTransitions")
    .withIndex("by_entry", (q) => q.eq("entryId", entryId))
    .collect();
  for (const transition of transitions) await ctx.db.delete(transition._id);
  // A trashed entry's moved-out documents and its trash row (lib/trash.ts).
  const [trashed, trashRows] = await Promise.all([
    ctx.db
      .query("trashedDocuments")
      .withIndex("by_entry", (q) => q.eq("entryId", entryId))
      .collect(),
    ctx.db
      .query("trash")
      .withIndex("by_entry", (q) => q.eq("entryId", entryId))
      .collect(),
  ]);
  for (const row of [...trashed, ...trashRows]) await ctx.db.delete(row._id);
  await ctx.db.delete(entryId);
}
