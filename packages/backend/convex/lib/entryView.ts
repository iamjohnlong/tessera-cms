import { type ApiData, type SchemaSnapshot, toApi } from "@tessera/core";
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
    localizations: stageDocs.map((doc) => doc.locale).filter((code) => code !== NEUTRAL_LOCALE),
    documentInStages: docs.filter((doc) => doc.locale === NEUTRAL_LOCALE).map((doc) => doc.stage),
    data: toApi(model, snapshot, mergeLocales(model, snapshot, stageDocs, chain)),
    ...(model.hierarchical
      ? { hierarchy: await describeHierarchy(ctx, entry, model, stage, chain) }
      : {}),
  };
}
