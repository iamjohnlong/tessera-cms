import {
  type EnumerationDef,
  isDeepEqual,
  type ModelDef,
  type SchemaSnapshot,
  type TaxonomyDef,
} from "@tessera-cms/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { fail } from "./errors";

export function modelFromRow(row: Doc<"models">): ModelDef {
  const {
    modelId,
    apiId,
    pluralApiId,
    displayName,
    description,
    kind,
    fields,
    titleFieldId,
    groups,
    hierarchical,
    variants,
  } = row;
  return {
    id: modelId,
    apiId,
    pluralApiId,
    displayName,
    kind,
    fields,
    ...(description === undefined ? {} : { description }),
    ...(titleFieldId === undefined ? {} : { titleFieldId }),
    ...(groups === undefined ? {} : { groups }),
    ...(hierarchical === undefined ? {} : { hierarchical }),
    ...(variants === undefined ? {} : { variants }),
  };
}

function enumerationFromRow(row: Doc<"enumerations">): EnumerationDef {
  return { id: row.enumId, apiId: row.apiId, displayName: row.displayName, values: row.values };
}

function taxonomyFromRow(row: Doc<"taxonomies">): TaxonomyDef {
  return {
    id: row.taxonomyId,
    apiId: row.apiId,
    displayName: row.displayName,
    ...(row.description === undefined ? {} : { description: row.description }),
  };
}

/** The environment's schema as the core snapshot type. */
export async function loadSnapshot(
  ctx: QueryCtx | MutationCtx,
  environmentId: Id<"environments">,
): Promise<SchemaSnapshot> {
  const [models, enumerations, taxonomies] = await Promise.all([
    ctx.db
      .query("models")
      .withIndex("by_env_modelId", (q) => q.eq("environmentId", environmentId))
      .collect(),
    ctx.db
      .query("enumerations")
      .withIndex("by_env_enumId", (q) => q.eq("environmentId", environmentId))
      .collect(),
    ctx.db
      .query("taxonomies")
      .withIndex("by_env_taxonomyId", (q) => q.eq("environmentId", environmentId))
      .collect(),
  ]);
  // Index order is by random stable id; creation order matches the order `applyOps` appends in.
  const byCreation = (a: { _creationTime: number }, b: { _creationTime: number }) =>
    a._creationTime - b._creationTime;
  return {
    models: models.sort(byCreation).map(modelFromRow),
    enumerations: enumerations.sort(byCreation).map(enumerationFromRow),
    // Absent when there are none, as `applyOps` leaves it.
    ...(taxonomies.length > 0
      ? { taxonomies: taxonomies.sort(byCreation).map(taxonomyFromRow) }
      : {}),
  };
}

export async function loadModel(
  ctx: QueryCtx | MutationCtx,
  environmentId: Id<"environments">,
  modelId: string,
): Promise<ModelDef | null> {
  const row = await ctx.db
    .query("models")
    .withIndex("by_env_modelId", (q) => q.eq("environmentId", environmentId).eq("modelId", modelId))
    .unique();
  return row ? modelFromRow(row) : null;
}

export function getModelByApiId(snapshot: SchemaSnapshot, apiId: string): ModelDef {
  const model = snapshot.models.find((candidate) => candidate.apiId === apiId);
  if (!model) fail("NOT_FOUND", `Model "${apiId}" not found`);
  return model;
}

/** Writes the rows that differ between `before` and `after`, matched by stable id. */
export async function saveSnapshot(
  ctx: MutationCtx,
  environment: Doc<"environments">,
  after: SchemaSnapshot,
): Promise<void> {
  const environmentId = environment._id;
  const scope = { projectId: environment.projectId, environmentId };

  const modelRows = await ctx.db
    .query("models")
    .withIndex("by_env_modelId", (q) => q.eq("environmentId", environmentId))
    .collect();
  const modelRowsById = new Map(modelRows.map((row) => [row.modelId, row]));
  for (const model of after.models) {
    const { id, ...rest } = model;
    const row = modelRowsById.get(id);
    if (!row) await ctx.db.insert("models", { ...scope, modelId: id, ...rest });
    else if (!isDeepEqual(modelFromRow(row), model)) {
      await ctx.db.replace(row._id, { ...scope, modelId: id, ...rest });
    }
    modelRowsById.delete(id);
  }
  for (const row of modelRowsById.values()) await ctx.db.delete(row._id);

  const enumerationRows = await ctx.db
    .query("enumerations")
    .withIndex("by_env_enumId", (q) => q.eq("environmentId", environmentId))
    .collect();
  const enumerationRowsById = new Map(enumerationRows.map((row) => [row.enumId, row]));
  for (const enumeration of after.enumerations) {
    const { id, ...rest } = enumeration;
    const row = enumerationRowsById.get(id);
    if (!row) await ctx.db.insert("enumerations", { ...scope, enumId: id, ...rest });
    else if (!isDeepEqual(enumerationFromRow(row), enumeration)) {
      await ctx.db.replace(row._id, { ...scope, enumId: id, ...rest });
    }
    enumerationRowsById.delete(id);
  }
  for (const row of enumerationRowsById.values()) await ctx.db.delete(row._id);

  // Taxonomy definitions; a deleted taxonomy's terms are purged by taxonomies.purgeTaxonomy.
  const taxonomyRows = await ctx.db
    .query("taxonomies")
    .withIndex("by_env_taxonomyId", (q) => q.eq("environmentId", environmentId))
    .collect();
  const taxonomyRowsById = new Map(taxonomyRows.map((row) => [row.taxonomyId, row]));
  for (const taxonomy of after.taxonomies ?? []) {
    const { id, ...rest } = taxonomy;
    const row = taxonomyRowsById.get(id);
    if (!row) await ctx.db.insert("taxonomies", { ...scope, taxonomyId: id, ...rest });
    else if (!isDeepEqual(taxonomyFromRow(row), taxonomy)) {
      await ctx.db.replace(row._id, { ...scope, taxonomyId: id, ...rest });
    }
    taxonomyRowsById.delete(id);
  }
  for (const row of taxonomyRowsById.values()) await ctx.db.delete(row._id);
}
