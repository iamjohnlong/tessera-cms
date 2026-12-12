import {
  type FieldDef,
  isComponentValue,
  type ModelDef,
  parseRichText,
  richTextAssetIds,
  richTextComponents,
} from "@tessera-cms/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { modelFromRow } from "./snapshot";

/**
 * Where assets are used (docs/ASSETS.md): one `assetUsages` row per (entry document, asset,
 * field path). `reindexDocument` in lib/entryStore.ts rebuilds a document's rows with its other
 * index rows, so every content write keeps them current; asset fields inside components (at
 * any depth) count too.
 */

const MAX_COMPONENT_DEPTH = 8;

/** Component models by id, loaded once per document. */
type ComponentLoader = (modelId: string) => Promise<ModelDef | null>;

function componentLoader(ctx: MutationCtx, environmentId: Id<"environments">): ComponentLoader {
  const cache = new Map<string, Promise<ModelDef | null>>();
  return (modelId) => {
    let model = cache.get(modelId);
    if (!model) {
      model = ctx.db
        .query("models")
        .withIndex("by_env_modelId", (q) =>
          q.eq("environmentId", environmentId).eq("modelId", modelId),
        )
        .unique()
        .then((row) => (row && row.kind === "component" ? modelFromRow(row) : null));
      cache.set(modelId, model);
    }
    return model;
  };
}

/**
 * The asset ids in a field's value with the field-id path to each, inside components too, and
 * the assets rich text embeds, directly or in its embedded component items (docs/RICH-TEXT.md).
 */
async function collectAssets(
  ctx: MutationCtx,
  field: FieldDef,
  value: unknown,
  path: string[],
  load: ComponentLoader,
  depth: number,
  found: { assetId: Id<"assets">; path: string[] }[],
): Promise<void> {
  if (value === null || value === undefined) return;
  const items = field.list && Array.isArray(value) ? value : [value];
  const add = (id: unknown) => {
    const assetId = typeof id === "string" ? ctx.db.normalizeId("assets", id) : null;
    const known = found.some(
      (hit) => hit.assetId === assetId && hit.path.join("/") === path.join("/"),
    );
    if (assetId && !known) found.push({ assetId, path });
  };
  if (field.type === "asset") {
    for (const item of items) add(item);
    return;
  }
  if (depth >= MAX_COMPONENT_DEPTH) return;
  if (field.type === "richText") {
    for (const item of items) {
      const parsed = parseRichText(item);
      if (!("document" in parsed)) continue;
      for (const id of richTextAssetIds(parsed.document)) add(id);
      for (const embedded of richTextComponents(parsed.document)) {
        await collectItemAssets(ctx, embedded, path, load, depth, found);
      }
    }
    return;
  }
  if (field.type !== "component") return;
  for (const item of items) {
    if (isComponentValue(item)) await collectItemAssets(ctx, item, path, load, depth, found);
  }
}

/** The assets of a component item's fields (stored data). */
async function collectItemAssets(
  ctx: MutationCtx,
  item: { component: string; data: Record<string, unknown> },
  path: string[],
  load: ComponentLoader,
  depth: number,
  found: { assetId: Id<"assets">; path: string[] }[],
): Promise<void> {
  const model = await load(item.component);
  if (!model) return;
  for (const nested of model.fields) {
    await collectAssets(
      ctx,
      nested,
      item.data[nested.id],
      [...path, nested.id],
      load,
      depth + 1,
      found,
    );
  }
}

/** Writes the usage rows of one document; its old rows must be gone (`clearAssetUsage`). */
export async function insertAssetUsage(
  ctx: MutationCtx,
  doc: Doc<"entryDocuments">,
  model: ModelDef,
  fieldIsHere: (field: FieldDef) => boolean,
): Promise<void> {
  const load = componentLoader(ctx, doc.environmentId);
  for (const field of model.fields) {
    const tracked =
      field.type === "asset" || field.type === "component" || field.type === "richText";
    if (!fieldIsHere(field) || !tracked) continue;
    const found: { assetId: Id<"assets">; path: string[] }[] = [];
    await collectAssets(ctx, field, doc.data[field.id], [field.id], load, 0, found);
    for (const hit of found) {
      await ctx.db.insert("assetUsages", {
        environmentId: doc.environmentId,
        assetId: hit.assetId,
        entryId: doc.entryId,
        modelId: doc.modelId,
        stage: doc.stage,
        locale: doc.locale,
        fieldId: field.id,
        path: hit.path,
      });
    }
  }
}

/** Deletes a document's usage rows, or only those of `fieldId`. */
export async function clearAssetUsage(
  ctx: MutationCtx,
  doc: Pick<Doc<"entryDocuments">, "entryId" | "stage" | "locale">,
  fieldId?: string,
): Promise<void> {
  const rows = await ctx.db
    .query("assetUsages")
    .withIndex("by_doc", (q) =>
      q.eq("entryId", doc.entryId).eq("stage", doc.stage).eq("locale", doc.locale),
    )
    .collect();
  for (const row of rows) {
    if (fieldId === undefined || row.fieldId === fieldId) await ctx.db.delete(row._id);
  }
}
