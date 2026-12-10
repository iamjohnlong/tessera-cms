import { applyOpsUnchecked } from "./applyOps";
import type {
  EnumerationPatch,
  FieldPatch,
  GroupPatch,
  ModelPatch,
  SchemaOp,
  TaxonomyPatch,
} from "./ops";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";

const ENUMERATION_PATCH_KEYS = ["apiId", "displayName", "values"] as const;
const MODEL_PATCH_KEYS = [
  "apiId",
  "kind",
  "pluralApiId",
  "displayName",
  "description",
  "titleFieldId",
  "hierarchical",
  "variants",
] as const;
const FIELD_PATCH_KEYS = [
  "apiId",
  "displayName",
  "description",
  "placeholder",
  "aiInstructions",
  "deprecated",
  "deprecationReason",
  "list",
  "required",
  "unique",
  "localized",
  "visibility",
  "filterable",
  "searchable",
  "initialValue",
  "validations",
  "config",
  "groupId",
  "variant",
] as const;
const GROUP_PATCH_KEYS = ["apiId", "displayName", "kind", "description", "collapsed"] as const;
const TAXONOMY_PATCH_KEYS = ["apiId", "displayName", "description"] as const;

/**
 * Ops that turn `from` into `to`. Models, fields and enumerations are matched by id, so an
 * apiId change is a rename, not a delete + add. Invariant: `applyOps(from, diffSchemas(from, to))`
 * equals `to`, field order included (model and enumeration order is not significant).
 */
export function diffSchemas(from: SchemaSnapshot, to: SchemaSnapshot): SchemaOp[] {
  const ops: SchemaOp[] = [];
  // Each op is diffed against the state the previous ops produce, because some ops have side
  // effects (deleting a field clears the title field and slug sources that pointed at it).
  let state = structuredClone(from);
  const emit = (op: SchemaOp) => {
    ops.push(op);
    state = applyOpsUnchecked(state, [op]).next;
  };

  for (const target of to.enumerations) {
    const current = state.enumerations.find((enumeration) => enumeration.id === target.id);
    if (!current) {
      emit({ op: "createEnumeration", enumeration: target });
      continue;
    }
    const patch = patchOf(current, target, ENUMERATION_PATCH_KEYS);
    if (patch) {
      emit({ op: "updateEnumeration", enumerationId: target.id, patch: patch as EnumerationPatch });
    }
  }

  // Taxonomies before models, so new taxonomy fields find theirs; deletions come last.
  for (const target of to.taxonomies ?? []) {
    const current = state.taxonomies?.find((taxonomy) => taxonomy.id === target.id);
    if (!current) {
      emit({ op: "createTaxonomy", taxonomy: target });
      continue;
    }
    const patch = patchOf(current, target, TAXONOMY_PATCH_KEYS);
    if (patch) emit({ op: "updateTaxonomy", taxonomyId: target.id, patch: patch as TaxonomyPatch });
  }

  const existingModelIds = new Set(from.models.map((model) => model.id));
  for (const target of to.models) {
    if (!existingModelIds.has(target.id)) emit({ op: "createModel", model: target });
  }

  for (const target of to.models) {
    if (!existingModelIds.has(target.id)) continue;
    const current = () => state.models.find((model) => model.id === target.id) as ModelDef;
    const targetFields = new Map(target.fields.map((field) => [field.id, field]));
    const modelId = target.id;

    // Groups first, so fields can move into new groups; deleting a group ungroups its fields.
    for (const group of target.groups ?? []) {
      const existing = current().groups?.find((candidate) => candidate.id === group.id);
      if (!existing) {
        emit({ op: "createGroup", modelId, group });
        continue;
      }
      const patch = patchOf(existing, group, GROUP_PATCH_KEYS);
      if (patch)
        emit({ op: "updateGroup", modelId, groupId: group.id, patch: patch as GroupPatch });
    }
    for (const group of current().groups ?? []) {
      if (!target.groups?.some((candidate) => candidate.id === group.id)) {
        emit({ op: "deleteGroup", modelId, groupId: group.id });
      }
    }
    const groupIds = (target.groups ?? []).map((group) => group.id);
    if (
      !isDeepEqual(
        (current().groups ?? []).map((group) => group.id),
        groupIds,
      )
    ) {
      emit({ op: "reorderGroups", modelId, groupIds });
    }

    // A field's type can't be patched, nor which field it's the inverse of: replace it.
    for (const field of current().fields) {
      const targetField = targetFields.get(field.id);
      if (
        targetField &&
        (targetField.type !== field.type ||
          !isDeepEqual(targetField.config?.inverseOf, field.config?.inverseOf))
      ) {
        emit({ op: "deleteField", modelId, fieldId: field.id });
        emit({ op: "addField", modelId, field: targetField });
      }
    }
    for (const field of target.fields) {
      if (!current().fields.some((candidate) => candidate.id === field.id)) {
        emit({ op: "addField", modelId, field });
      }
    }
    for (const field of current().fields) {
      if (!targetFields.has(field.id)) emit({ op: "deleteField", modelId, fieldId: field.id });
    }
    for (const targetField of target.fields) {
      const field = current().fields.find((candidate) => candidate.id === targetField.id);
      const patch =
        field &&
        patchOf(withoutNullInitial(field), withoutNullInitial(targetField), FIELD_PATCH_KEYS);
      if (patch) {
        emit({ op: "updateField", modelId, fieldId: targetField.id, patch: patch as FieldPatch });
      }
    }
    const fieldIds = target.fields.map((field) => field.id);
    if (
      !isDeepEqual(
        current().fields.map((field) => field.id),
        fieldIds,
      )
    ) {
      emit({ op: "reorderFields", modelId, fieldIds });
    }
    const patch = patchOf(current(), target, MODEL_PATCH_KEYS);
    if (patch) emit({ op: "updateModel", modelId, patch: patch as ModelPatch });
  }

  const targetModelIds = new Set(to.models.map((model) => model.id));
  for (const model of from.models) {
    if (!targetModelIds.has(model.id)) emit({ op: "deleteModel", modelId: model.id });
  }
  const targetEnumerationIds = new Set(to.enumerations.map((enumeration) => enumeration.id));
  for (const enumeration of from.enumerations) {
    if (!targetEnumerationIds.has(enumeration.id)) {
      emit({ op: "deleteEnumeration", enumerationId: enumeration.id });
    }
  }
  const targetTaxonomyIds = new Set((to.taxonomies ?? []).map((taxonomy) => taxonomy.id));
  for (const taxonomy of from.taxonomies ?? []) {
    if (!targetTaxonomyIds.has(taxonomy.id)) {
      emit({ op: "deleteTaxonomy", taxonomyId: taxonomy.id });
    }
  }
  return ops;
}

/** An `initialValue` of `null` means no initial value, so fields compare without it. */
function withoutNullInitial(field: FieldDef): FieldDef {
  if (field.initialValue !== null) return field;
  const { initialValue: _none, ...rest } = field;
  return rest;
}

/** The changed keys of `to` relative to `from`; a key missing from `to` becomes `null`. */
function patchOf<T extends object>(
  from: T,
  to: T,
  keys: readonly (keyof T & string)[],
): Record<string, unknown> | undefined {
  const patch: Record<string, unknown> = {};
  for (const key of keys) {
    if (!isDeepEqual(from[key], to[key])) patch[key] = to[key] === undefined ? null : to[key];
  }
  return Object.keys(patch).length > 0 ? patch : undefined;
}

/** Structural equality for plain JSON-like values; properties set to `undefined` count as absent. */
export function isDeepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => isDeepEqual(item, b[index]));
  }
  const aRecord = a as Record<string, unknown>;
  const bRecord = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(aRecord), ...Object.keys(bRecord)]);
  for (const key of keys) {
    if (!isDeepEqual(aRecord[key], bRecord[key])) return false;
  }
  return true;
}
