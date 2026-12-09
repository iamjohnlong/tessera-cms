import type { FieldDef, ModelDef } from "@tessera/core";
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

/** The asset ids in a field's value with the field-id path to each, inside components too. */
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
  if (field.type === "asset") {
    for (const item of items) {
      const assetId = typeof item === "string" ? ctx.db.normalizeId("assets", item) : null;
      const known = found.some(
        (hit) => hit.assetId === assetId && hit.path.join("/") === path.join("/"),
      );
      if (assetId && !known) found.push({ assetId, path });
    }
    return;
  }
  if (field.type !== "component" || depth >= MAX_COMPONENT_DEPTH) return;
  for (const item of items) {
    if (typeof item !== "object" || item === null || !("component" in item) || !("data" in item))
      continue;
    const { component, data } = item;
    if (typeof component !== "string" || typeof data !== "object" || data === null) continue;
    const model = await load(component);
    if (!model) continue;
    const stored = Object.fromEntries(Object.entries(data));
    for (const nested of model.fields) {
      await collectAssets(
        ctx,
        nested,
        stored[nested.id],
        [...path, nested.id],
        load,
        depth + 1,
        found,
      );
    }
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
    if (!fieldIsHere(field) || (field.type !== "asset" && field.type !== "component")) continue;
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
