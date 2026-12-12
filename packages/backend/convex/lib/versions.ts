import {
  type LocaleLayer,
  type ModelDef,
  mergeLocalized,
  type SchemaSnapshot,
  type StoredData,
  splitLocalized,
  withItemIds,
} from "@tessera-cms/core";
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { NEUTRAL_LOCALE } from "./entryStore";
import { fail } from "./errors";

/**
 * One version of an entry, as compare and restore name it: the current draft, a published
 * revision of a stage, or a draft history snapshot.
 */
export const versionRefV = v.union(
  v.object({ kind: v.literal("draft") }),
  v.object({ kind: v.literal("revision"), revision: v.number(), stage: v.string() }),
  v.object({ kind: v.literal("snapshot"), snapshotId: v.id("draftHistory") }),
);

export type VersionRef = typeof versionRefV.type;

/** How far back a revision looks for the locale documents it didn't publish itself. */
const MAX_VERSION_ROWS = 1000;

/**
 * What a version held in `locale`, as stored data: the neutral fields plus that locale's own
 * localized fields (no fallbacks), read through `mergeLocalized`. A revision that published only
 * other locales takes the locale's content from the latest earlier revision of the stage, which
 * was still live then. Null when there's no such version. A snapshot of another locale gives
 * only neutral fields (and the shared structure without localized inner values).
 */
export async function loadVersionData(
  ctx: QueryCtx | MutationCtx,
  args: {
    entry: Doc<"entries">;
    model: ModelDef;
    snapshot: SchemaSnapshot;
    locale: string;
    ref: VersionRef;
  },
): Promise<StoredData | null> {
  const { entry, model, snapshot, locale, ref } = args;
  const own = (data: StoredData | undefined): LocaleLayer[] => (data ? [{ locale, data }] : []);
  if (ref.kind === "draft") {
    const docs = await ctx.db
      .query("entryDocuments")
      .withIndex("by_entry_stage_locale", (q) => q.eq("entryId", entry._id).eq("stage", "DRAFT"))
      .collect();
    const neutral = docs.find((doc) => doc.locale === NEUTRAL_LOCALE);
    if (!neutral) return null;
    return mergeLocalized(
      model,
      snapshot,
      neutral.data,
      own(docs.find((doc) => doc.locale === locale)?.data),
    );
  }
  if (ref.kind === "snapshot") {
    const row = await ctx.db.get(ref.snapshotId);
    if (!row || row.entryId !== entry._id) fail("NOT_FOUND", "That draft snapshot doesn't exist");
    if (row.locale === locale) return row.data;
    // Snapshots saved before items had ids get ids here; restoring writes them.
    return splitLocalized(model, snapshot, withItemIds(model, snapshot, row.data)).neutral;
  }
  const rows = await ctx.db
    .query("entryVersions")
    .withIndex("by_entry_revision", (q) => q.eq("entryId", entry._id).lte("revision", ref.revision))
    .order("desc")
    .take(MAX_VERSION_ROWS);
  const stageRows = rows.filter((row) => row.stage === ref.stage);
  const neutral = stageRows.find(
    (row) => row.revision === ref.revision && row.locale === NEUTRAL_LOCALE,
  );
  if (!neutral) return null;
  return mergeLocalized(
    model,
    snapshot,
    neutral.data,
    own(stageRows.find((row) => row.locale === locale)?.data),
  );
}
