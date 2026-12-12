import type { FieldDef, ModelDef, SchemaSnapshot } from "@tessera-cms/core";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type QueryCtx } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { clearAssetUsage, insertAssetUsage } from "./lib/assetUsage";
import { contentGuard } from "./lib/contentRules";
import { documentValues, fieldLivesIn, mergeLocales } from "./lib/entryStore";
import { localeChain } from "./lib/entryView";
import { fail } from "./lib/errors";
import { query } from "./lib/functions";
import { loadSnapshot } from "./lib/snapshot";

/**
 * "Where used" for assets (AST-04, docs/ASSETS.md): the entries whose asset fields (inside
 * components too) hold an asset, in which fields, stages and locales; plus entries that embed
 * one of those entries in rich text, where the asset shows as part of the embed.
 */

/** Usage rows read per asset. */
const MAX_ROWS = 1000;
/** Entries listed per asset. */
const MAX_ENTRIES = 50;
/** Entries whose rich text embeds are looked up. */
const MAX_EMBED_SOURCES = 20;

const entryRefV = v.object({
  entryId: v.id("entries"),
  modelApiId: v.string(),
  modelName: v.string(),
  title: v.union(v.string(), v.null()),
});

/** A field id path as display names: `Blocks › Image`. */
function pathLabel(model: ModelDef, snapshot: SchemaSnapshot, path: readonly string[]): string {
  const names: string[] = [];
  let fields: readonly FieldDef[] = model.fields;
  for (const fieldId of path) {
    const field =
      fields.find((candidate) => candidate.id === fieldId) ??
      snapshot.models
        .filter((candidate) => candidate.kind === "component")
        .flatMap((component) => component.fields)
        .find((candidate) => candidate.id === fieldId);
    names.push(field?.displayName ?? fieldId);
    fields = snapshot.models
      .filter((candidate) => field?.config?.allowedComponentIds?.includes(candidate.id))
      .flatMap((component) => component.fields);
  }
  return names.join(" › ");
}

/** An entry's title in the default locale from its DRAFT (else any) documents, or null. */
async function titleOf(
  ctx: QueryCtx,
  entryId: Id<"entries">,
  model: ModelDef,
  snapshot: SchemaSnapshot,
  environment: Doc<"environments">,
) {
  if (!model.titleFieldId) return null;
  const docs = await ctx.db
    .query("entryDocuments")
    .withIndex("by_entry_stage_locale", (q) => q.eq("entryId", entryId))
    .collect();
  const stage = docs.some((doc) => doc.stage === "DRAFT") ? "DRAFT" : docs[0]?.stage;
  const merged = mergeLocales(
    model,
    snapshot,
    docs.filter((doc) => doc.stage === stage),
    localeChain(environment, environment.defaultLocale),
  );
  const title = merged[model.titleFieldId];
  return typeof title === "string" && title.trim() ? title : null;
}

export const usage = query({
  args: { assetId: v.id("assets") },
  returns: v.object({
    entries: v.array(
      v.object({
        ...entryRefV.fields,
        stages: v.array(v.string()),
        /** Locale codes of the documents using it; "*" for non-localized fields. */
        locales: v.array(v.string()),
        fields: v.array(v.string()),
      }),
    ),
    embeddedIn: v.array(v.object({ ...entryRefV.fields, via: entryRefV, field: v.string() })),
    /** Entries using it that the caller may not read, or beyond the listed ones. */
    hidden: v.number(),
  }),
  handler: async (ctx, { assetId }) => {
    const asset = await ctx.db.get(assetId);
    if (!asset) fail("NOT_FOUND", "Asset not found");
    const { userId } = await requirePermission(ctx, asset.projectId, "content:read");
    const environment = await ctx.db.get(asset.environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    const snapshot = await loadSnapshot(ctx, environment._id);
    const guard = await contentGuard(ctx, {
      environment,
      principal: { kind: "user", userId },
      snapshot,
    });
    const rows = await ctx.db
      .query("assetUsages")
      .withIndex("by_asset", (q) => q.eq("assetId", asset._id))
      .take(MAX_ROWS);
    const byEntry = new Map<Id<"entries">, Doc<"assetUsages">[]>();
    for (const row of rows) byEntry.set(row.entryId, [...(byEntry.get(row.entryId) ?? []), row]);

    let hidden = 0;
    const entries = [];
    const refs = new Map<Id<"entries">, Infer<typeof entryRefV>>();
    for (const [entryId, entryRows] of byEntry) {
      const model = snapshot.models.find((candidate) => candidate.id === entryRows[0]?.modelId);
      const stages = [...new Set(entryRows.map((row) => row.stage))];
      if (
        !model ||
        entries.length >= MAX_ENTRIES ||
        !stages.some((stage) => guard.allows("read", { modelId: model.id, stage }))
      ) {
        hidden += 1;
        continue;
      }
      const ref = {
        entryId,
        modelApiId: model.apiId,
        modelName: model.displayName,
        title: await titleOf(ctx, entryId, model, snapshot, environment),
      };
      refs.set(entryId, ref);
      entries.push({
        ...ref,
        stages,
        locales: [...new Set(entryRows.map((row) => row.locale))].sort(),
        fields: [...new Set(entryRows.map((row) => pathLabel(model, snapshot, row.path)))],
      });
    }

    // Rich text embeds of the entries above: the asset appears where they're embedded.
    const embeddedIn = [];
    const seen = new Set<string>();
    for (const via of [...refs.values()].slice(0, MAX_EMBED_SOURCES)) {
      const references = await ctx.db
        .query("entryReferences")
        .withIndex("by_to", (q) => q.eq("toEntryId", via.entryId))
        .take(100);
      for (const reference of references) {
        const model = snapshot.models.find((candidate) => candidate.id === reference.fromModelId);
        const field = model?.fields.find((candidate) => candidate.id === reference.fieldId);
        const key = `${reference.fromEntryId}:${via.entryId}:${reference.fieldId}`;
        if (!model || field?.type !== "richText" || seen.has(key)) continue;
        seen.add(key);
        if (!guard.allows("read", { modelId: model.id, stage: reference.stage })) {
          hidden += 1;
          continue;
        }
        embeddedIn.push({
          entryId: reference.fromEntryId,
          modelApiId: model.apiId,
          modelName: model.displayName,
          title: await titleOf(ctx, reference.fromEntryId, model, snapshot, environment),
          via,
          field: field.displayName,
        });
      }
    }
    return { entries, embeddedIn, hidden };
  },
});

/**
 * Rebuilds the usage rows of every entry document, 200 per run, rescheduling itself: for
 * documents written before usage tracking existed. Idempotent; run it once after upgrading:
 * `npx convex run assetUsages:backfill`.
 */
export const backfill = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  returns: v.null(),
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db
      .query("entryDocuments")
      .paginate({ cursor: cursor ?? null, numItems: 200 });
    const snapshots = new Map<string, SchemaSnapshot>();
    for (const doc of page.page) {
      let snapshot = snapshots.get(doc.environmentId);
      if (!snapshot) {
        snapshot = await loadSnapshot(ctx, doc.environmentId);
        snapshots.set(doc.environmentId, snapshot);
      }
      const model = snapshot.models.find((candidate) => candidate.id === doc.modelId);
      if (!model) continue;
      await clearAssetUsage(ctx, doc);
      // A locale document's overlays are read against its stage's structure (lib/entryStore.ts).
      const data = await documentValues(ctx, doc, model, snapshot);
      await insertAssetUsage(ctx, { ...doc, data }, model, (field) =>
        fieldLivesIn(field, doc.locale),
      );
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.assetUsages.backfill, {
        cursor: page.continueCursor,
      });
    }
    return null;
  },
});
