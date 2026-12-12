import { type ApiData, isDeepEqual, type SchemaSnapshot, toApi } from "@tessera-cms/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { mergeLocales, NEUTRAL_LOCALE } from "./entryStore";
import { describeHierarchy, type HierarchyInfo } from "./hierarchy";

/** One entry as read in a stage and locale: what the Studio queries and the content APIs return. */
export interface EntryView {
  id: Id<"entries">;
  modelApiId: string;
  stage: string;
  locale: string;
  createdAt: number;
  updatedAt: number;
  publishedAt: number | null;
  /**
   * Whether the draft holds content PUBLISHED doesn't: a draft document saved since the last
   * publish whose data differs from (or is missing in) PUBLISHED. False when not published.
   */
  changed: boolean;
  /** Locales with a document in this stage. */
  localizations: string[];
  /** Stages the entry exists in. */
  documentInStages: string[];
  data: ApiData;
  /** Hierarchical models (lib/hierarchy.ts): parent, ancestors and path. */
  hierarchy?: HierarchyInfo;
}

/** The requested locale followed by its configured fallbacks, in order. */
export function localeChain(environment: Doc<"environments">, locale: string): string[] {
  const fallbacks = environment.locales.find((candidate) => candidate.code === locale)?.fallbacks;
  return [locale, ...(fallbacks ?? [])];
}

/**
 * The entry in `stage`, its localized fields taken from the first locale in `chain` that has
 * them. Null when the entry doesn't exist in that stage or its model is gone.
 */
export async function describeEntry(
  ctx: QueryCtx | MutationCtx,
  args: {
    entry: Doc<"entries">;
    snapshot: SchemaSnapshot;
    stage: string;
    chain: readonly string[];
  },
): Promise<EntryView | null> {
  const { entry, snapshot, stage, chain } = args;
  const model = snapshot.models.find((candidate) => candidate.id === entry.modelId);
  if (!model) return null;
  const docs = await ctx.db
    .query("entryDocuments")
    .withIndex("by_entry_stage_locale", (q) => q.eq("entryId", entry._id))
    .collect();
  const stageDocs = docs.filter((doc) => doc.stage === stage);
  const neutral = stageDocs.find((doc) => doc.locale === NEUTRAL_LOCALE);
  if (!neutral) return null;
  return {
    id: entry._id,
    modelApiId: model.apiId,
    stage,
    locale: chain[0] ?? NEUTRAL_LOCALE,
    createdAt: entry._creationTime,
    updatedAt: neutral.updatedAt,
    // When the entry was last published, in every stage (as Hygraph reports it), so a draft
    // can tell whether it has changed since.
    publishedAt:
      docs.find((doc) => doc.stage === "PUBLISHED" && doc.locale === NEUTRAL_LOCALE)?.publishedAt ??
      null,
    changed: draftChanged(docs),
    localizations: stageDocs.map((doc) => doc.locale).filter((code) => code !== NEUTRAL_LOCALE),
    documentInStages: docs.filter((doc) => doc.locale === NEUTRAL_LOCALE).map((doc) => doc.stage),
    data: toApi(model, snapshot, mergeLocales(model, snapshot, stageDocs, chain)),
    ...(model.hierarchical
      ? { hierarchy: await describeHierarchy(ctx, entry, model, stage, chain) }
      : {}),
  };
}

/**
 * Whether an entry's draft holds content PUBLISHED doesn't (`EntryView.changed`), from all its
 * documents: by content, not only times, so restoring the published version reads as published.
 */
export function draftChanged(docs: readonly Doc<"entryDocuments">[]): boolean {
  const published = docs.filter((doc) => doc.stage === "PUBLISHED");
  const publishedAt = published.find((doc) => doc.locale === NEUTRAL_LOCALE)?.publishedAt;
  if (publishedAt === undefined) return false;
  // Stored values without cleared ones: a restore writes null for fields the version lacked.
  const values = (data: Record<string, unknown> | undefined) =>
    Object.fromEntries(Object.entries(data ?? {}).filter(([, value]) => value !== null));
  return docs.some(
    (doc) =>
      doc.stage === "DRAFT" &&
      doc.updatedAt > publishedAt &&
      !isDeepEqual(
        values(doc.data),
        values(published.find((live) => live.locale === doc.locale)?.data),
      ),
  );
}
