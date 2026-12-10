import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";

/**
 * Two-way references (MOD-06, docs/SCHEMA.md). A reference field can have an inverse field on
 * each model it targets. The owning field stores the links; an inverse field stores nothing
 * and reads the entries whose owning field points at the entry, so the two sides never
 * disagree. Writing an inverse field writes the owning entries.
 */

/** The most owning entries one edit of an inverse field may change. */
export const MAX_INVERSE_EDIT_ENTRIES = 50;

/** One two-way reference: the owning field and its inverse on one of the models it targets. */
export interface ReferencePair {
  ownerModel: ModelDef;
  owner: FieldDef;
  inverseModel: ModelDef;
  inverse: FieldDef;
}

/** How many entries each side of a pair holds, read from the owning side. */
export type PairCardinality = "oneToOne" | "manyToOne" | "oneToMany" | "manyToMany";

export function isInverseField(field: Pick<FieldDef, "type" | "config">): boolean {
  return field.type === "reference" && field.config?.inverseOf !== undefined;
}

/** The pair `field` (of `model`) is the inverse side of; null when it isn't one, or it dangles. */
export function pairOfInverse(
  snapshot: SchemaSnapshot,
  model: ModelDef,
  field: FieldDef,
): ReferencePair | null {
  const inverseOf = field.type === "reference" ? field.config?.inverseOf : undefined;
  if (!inverseOf) return null;
  const ownerModel = snapshot.models.find((candidate) => candidate.id === inverseOf.modelId);
  const owner = ownerModel?.fields.find((candidate) => candidate.id === inverseOf.fieldId);
  if (!ownerModel || !owner || owner.type !== "reference" || owner.config?.inverseOf) return null;
  return { ownerModel, owner, inverseModel: model, inverse: field };
}

/** Every two-way reference of the schema. */
export function referencePairs(snapshot: SchemaSnapshot): ReferencePair[] {
  return snapshot.models.flatMap((model) =>
    model.fields.flatMap((field) => {
      const pair = pairOfInverse(snapshot, model, field);
      return pair ? [pair] : [];
    }),
  );
}

/** The pairs `field` (of the model `modelId`) owns: one per target model with an inverse field. */
export function pairsOfOwner(
  snapshot: SchemaSnapshot,
  modelId: string,
  fieldId: string,
): ReferencePair[] {
  return referencePairs(snapshot).filter(
    (pair) => pair.ownerModel.id === modelId && pair.owner.id === fieldId,
  );
}

/** The inverse fields of `model`, each with its owning side. */
export function inversePairsOf(snapshot: SchemaSnapshot, model: ModelDef): ReferencePair[] {
  return model.fields.flatMap((field) => {
    const pair = pairOfInverse(snapshot, model, field);
    return pair ? [pair] : [];
  });
}

export function pairCardinality(pair: ReferencePair): PairCardinality {
  if (pair.owner.list) return pair.inverse.list ? "manyToMany" : "oneToMany";
  return pair.inverse.list ? "manyToOne" : "oneToOne";
}

/** `1:1`, `n:1`, `1:n` or `n:m`, read from the owning side. */
export function cardinalityLabel(pair: ReferencePair): string {
  const labels: Record<PairCardinality, string> = {
    oneToOne: "1:1",
    manyToOne: "n:1",
    oneToMany: "1:n",
    manyToMany: "n:m",
  };
  return labels[pairCardinality(pair)];
}

/**
 * What's wrong with `field` of `model` as an inverse field: schema invariants `applyOps` checks.
 * `deletedModels` are the models the ops deleted, by id, so the message can say what to do.
 */
export function inverseFieldProblems(
  model: ModelDef,
  field: FieldDef,
  modelsById: ReadonlyMap<string, ModelDef>,
  deletedModels: ReadonlyMap<string, { apiId: string }> = new Map(),
): string[] {
  const inverseOf = field.config?.inverseOf;
  if (!inverseOf) return [];
  if (field.type !== "reference") return ["Only reference fields can be the inverse of a field"];
  const here = `${model.apiId}.${field.apiId}`;
  const problems: string[] = [];
  if (model.kind === "component") {
    problems.push("A component can't have an inverse field: only entries are referenced");
  }
  const ownerModel = modelsById.get(inverseOf.modelId);
  const deleted = deletedModels.get(inverseOf.modelId);
  if (!ownerModel) {
    problems.push(
      deleted
        ? `"${here}" is the inverse of a field of "${deleted.apiId}", which is deleted`
        : `"${here}" is the inverse of a field of a model that doesn't exist`,
    );
    return problems;
  }
  const owner = ownerModel.fields.find((candidate) => candidate.id === inverseOf.fieldId);
  if (!owner) {
    problems.push(
      `"${here}" is the inverse of a field that doesn't exist in "${ownerModel.apiId}"`,
    );
    return problems;
  }
  const there = `${ownerModel.apiId}.${owner.apiId}`;
  if (owner.type !== "reference") {
    problems.push(`"${there}" is a ${owner.type} field; only a reference field has an inverse`);
    return problems;
  }
  if (owner.config?.inverseOf) {
    problems.push(`"${there}" is itself an inverse field; name the field that stores the links`);
  }
  if (ownerModel.kind === "component") {
    problems.push(
      `"${there}" is a field of a component; references inside components can't be two-way`,
    );
  }
  if (!(owner.config?.allowedModelIds ?? []).includes(model.id)) {
    problems.push(
      `"${there}" doesn't reference "${model.apiId}", so "${here}" can't be its inverse`,
    );
  }
  const allowed = field.config?.allowedModelIds ?? [];
  if (allowed.length !== 1 || allowed[0] !== ownerModel.id) {
    problems.push(`An inverse field's allowed model is the owning model ("${ownerModel.apiId}")`);
  }
  const twin = model.fields.find(
    (other) =>
      other.id !== field.id &&
      other.config?.inverseOf?.modelId === inverseOf.modelId &&
      other.config.inverseOf.fieldId === inverseOf.fieldId,
  );
  if (twin) problems.push(`"${there}" already has an inverse in "${model.apiId}"`);
  const flags = [
    field.required ? "required" : null,
    field.unique ? "unique" : null,
    field.localized ? "localized" : null,
    field.filterable ? "filterable" : null,
    field.searchable ? "searchable" : null,
    field.variant ? "a variant field" : null,
  ].filter((flag) => flag !== null);
  if (flags.length > 0) {
    problems.push(`An inverse field stores nothing, so it can't be ${flags.join(", ")}`);
  }
  if (field.initialValue !== undefined && field.initialValue !== null) {
    problems.push("An inverse field can't have an initial value");
  }
  if (field.validations !== undefined || field.config?.requiredWhen !== undefined) {
    problems.push("An inverse field can't have validations or a required-when condition");
  }
  // Conditions read the entry's own values, which an inverse field isn't part of.
  const reader = model.fields.find((other) =>
    [other.config?.showWhen, other.config?.requiredWhen].some((condition) =>
      condition?.rules.some((rule) => rule.fieldId === field.id),
    ),
  );
  if (reader) {
    problems.push(`"${model.apiId}.${reader.apiId}" has a condition on this inverse field`);
  }
  return problems;
}
