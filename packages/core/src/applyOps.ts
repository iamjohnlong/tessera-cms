import { MIME_PATTERN } from "./assets";
import { checkFieldConditions, pruneConditions, renameConditionValues } from "./conditions";
import { fieldSettingProblems } from "./fieldSettings";
import {
  GEO_INDEXABLE_TYPES,
  INDEXABLE_TYPES,
  NON_LOCALIZABLE_TYPES,
  SEARCHABLE_TYPES,
  UNIQUE_CAPABLE_TYPES,
} from "./fieldTypes";
import { HIERARCHY_FIELD_API_IDS } from "./hierarchy";
import { API_ID_PATTERN, RESERVED_FIELD_API_IDS, RESERVED_MODEL_API_IDS } from "./ids";
import { inverseFieldProblems } from "./inverse";
import { migrationValueIssues } from "./migrationValue";
import type { SchemaOp } from "./ops";
import { remoteFieldProblems } from "./remote";
import type {
  EnumerationDef,
  FieldDef,
  FieldGroupDef,
  ModelDef,
  SchemaSnapshot,
  TaxonomyDef,
} from "./schemaTypes";
import { VARIANT_CAPABLE_TYPES, VARIANT_FIELD_API_IDS } from "./variants";

export const MAX_FIELDS_PER_MODEL = 500;
export const MAX_FILTERABLE_FIELDS_PER_MODEL = 64;

export interface SchemaIssue {
  /** Index of the op that caused the issue; -1 when no single op is to blame. */
  opIndex: number;
  path: string;
  message: string;
}

export class SchemaError extends Error {
  readonly issues: SchemaIssue[];

  constructor(issues: SchemaIssue[]) {
    super(issues.map((issue) => `${issue.path}: ${issue.message}`).join("; "));
    this.name = "SchemaError";
    this.issues = issues;
  }
}

interface Deletion {
  opIndex: number;
  apiId: string;
}

export interface AppliedOps {
  next: SchemaSnapshot;
  /** Op-level issues (unknown ids, duplicate ids); invariants are not checked. */
  issues: SchemaIssue[];
  /** Last op that touched each model or enumeration, used to attribute invariant issues. */
  touchedBy: Map<string, number>;
  deletedModels: Map<string, Deletion>;
  deletedEnumerations: Map<string, Deletion>;
  deletedTaxonomies: Map<string, Deletion>;
}

/**
 * Applies schema ops to a snapshot and checks every schema invariant on the result.
 * Pure: returns a new snapshot, or throws a SchemaError listing all issues found.
 */
export function applyOps(snapshot: SchemaSnapshot, ops: readonly SchemaOp[]): SchemaSnapshot {
  const applied = applyOpsUnchecked(snapshot, ops);
  const issues = [
    ...applied.issues,
    ...checkInvariants(
      applied.next,
      applied.touchedBy,
      applied.deletedModels,
      applied.deletedEnumerations,
      applied.deletedTaxonomies,
    ),
    // Migration values (FS-05): fit the field they fill (migrationValue.ts).
    ...migrationValueIssues(applied.next, ops),
  ];
  if (issues.length > 0) throw new SchemaError(issues);
  return applied.next;
}

/** Applies ops without checking schema invariants. Intermediate states may be invalid. */
export function applyOpsUnchecked(snapshot: SchemaSnapshot, ops: readonly SchemaOp[]): AppliedOps {
  const next = structuredClone(snapshot);
  const issues: SchemaIssue[] = [];
  const touchedBy = new Map<string, number>();
  const deletedModels = new Map<string, Deletion>();
  const deletedEnumerations = new Map<string, Deletion>();
  const deletedTaxonomies = new Map<string, Deletion>();

  const applyOp = (op: SchemaOp, opIndex: number) => {
    const fail = (path: string, message: string): void => {
      issues.push({ opIndex, path, message });
    };

    switch (op.op) {
      case "createModel": {
        if (next.models.some((model) => model.id === op.model.id)) {
          fail(`models.${op.model.apiId}`, `Model id "${op.model.id}" already exists`);
          return;
        }
        next.models.push(structuredClone(op.model));
        touchedBy.set(op.model.id, opIndex);
        return;
      }
      case "updateModel": {
        const model = next.models.find((candidate) => candidate.id === op.modelId);
        if (!model) return fail(`models.${op.modelId}`, `Model "${op.modelId}" not found`);
        assignPatch(model, op.patch);
        touchedBy.set(model.id, opIndex);
        return;
      }
      case "deleteModel": {
        const index = next.models.findIndex((candidate) => candidate.id === op.modelId);
        const model = next.models[index];
        if (!model) return fail(`models.${op.modelId}`, `Model "${op.modelId}" not found`);
        next.models.splice(index, 1);
        deletedModels.set(model.id, { opIndex, apiId: model.apiId });
        // Two-way references: the inverses of the model's fields go with it (inverse.ts).
        dropInverses(next, touchedBy, opIndex, (inverseOf) => inverseOf.modelId === model.id);
        return;
      }
      case "addField": {
        const model = next.models.find((candidate) => candidate.id === op.modelId);
        if (!model) return fail(`models.${op.modelId}`, `Model "${op.modelId}" not found`);
        if (model.fields.some((field) => field.id === op.field.id)) {
          return fail(
            `models.${model.apiId}.fields.${op.field.apiId}`,
            `Field id "${op.field.id}" already exists`,
          );
        }
        const position = Math.min(
          Math.max(op.position ?? model.fields.length, 0),
          model.fields.length,
        );
        model.fields.splice(position, 0, structuredClone(op.field));
        touchedBy.set(model.id, opIndex);
        return;
      }
      case "updateField": {
        const model = next.models.find((candidate) => candidate.id === op.modelId);
        if (!model) return fail(`models.${op.modelId}`, `Model "${op.modelId}" not found`);
        const field = model.fields.find((candidate) => candidate.id === op.fieldId);
        if (!field) {
          return fail(
            `models.${model.apiId}.fields.${op.fieldId}`,
            `Field "${op.fieldId}" not found`,
          );
        }
        // Two-way references: which field a field is the inverse of is fixed (inverse.ts).
        const inverseBefore = JSON.stringify(field.config?.inverseOf ?? null);
        assignPatch(field, op.patch);
        if (JSON.stringify(field.config?.inverseOf ?? null) !== inverseBefore) {
          fail(
            `models.${model.apiId}.fields.${field.apiId}`,
            "A field can't become, or stop being, the inverse of another field: delete it and add a new one",
          );
        }
        // A model the field no longer references loses its inverse of the field.
        const allowed = field.config?.allowedModelIds ?? [];
        dropInverses(
          next,
          touchedBy,
          opIndex,
          (inverseOf, holder) =>
            inverseOf.modelId === model.id &&
            inverseOf.fieldId === field.id &&
            !allowed.includes(holder.id),
        );
        touchedBy.set(model.id, opIndex);
        return;
      }
      case "deleteField": {
        const model = next.models.find((candidate) => candidate.id === op.modelId);
        if (!model) return fail(`models.${op.modelId}`, `Model "${op.modelId}" not found`);
        const index = model.fields.findIndex((candidate) => candidate.id === op.fieldId);
        if (index === -1) {
          return fail(
            `models.${model.apiId}.fields.${op.fieldId}`,
            `Field "${op.fieldId}" not found`,
          );
        }
        model.fields.splice(index, 1);
        // Dependants of the deleted field fall back to their defaults.
        if (model.titleFieldId === op.fieldId) delete model.titleFieldId;
        for (const field of model.fields) {
          if (field.config?.slugSourceFieldId === op.fieldId) delete field.config.slugSourceFieldId;
        }
        // Conditional fields: rules on the deleted field go (conditions.ts).
        pruneConditions(model, op.fieldId);
        touchedBy.set(model.id, opIndex);
        // Two-way references: deleting the owning field deletes its inverses (inverse.ts).
        dropInverses(
          next,
          touchedBy,
          opIndex,
          (inverseOf) => inverseOf.modelId === model.id && inverseOf.fieldId === op.fieldId,
        );
        return;
      }
      case "reorderFields": {
        const model = next.models.find((candidate) => candidate.id === op.modelId);
        if (!model) return fail(`models.${op.modelId}`, `Model "${op.modelId}" not found`);
        const byId = new Map(model.fields.map((field) => [field.id, field]));
        const listed = new Set(op.fieldIds);
        if (
          listed.size !== op.fieldIds.length ||
          listed.size !== byId.size ||
          op.fieldIds.some((id) => !byId.has(id))
        ) {
          return fail(
            `models.${model.apiId}.fields`,
            `reorderFields must list exactly the current field ids of "${model.apiId}"`,
          );
        }
        model.fields = op.fieldIds.map((id) => byId.get(id) as FieldDef);
        touchedBy.set(model.id, opIndex);
        return;
      }
      case "createGroup": {
        const model = next.models.find((candidate) => candidate.id === op.modelId);
        if (!model) return fail(`models.${op.modelId}`, `Model "${op.modelId}" not found`);
        const groups = model.groups ?? [];
        if (groups.some((group) => group.id === op.group.id)) {
          return fail(
            `models.${model.apiId}.groups.${op.group.apiId}`,
            `Group id "${op.group.id}" already exists`,
          );
        }
        const position = Math.min(Math.max(op.position ?? groups.length, 0), groups.length);
        groups.splice(position, 0, structuredClone(op.group));
        model.groups = groups;
        touchedBy.set(model.id, opIndex);
        return;
      }
      case "updateGroup": {
        const model = next.models.find((candidate) => candidate.id === op.modelId);
        if (!model) return fail(`models.${op.modelId}`, `Model "${op.modelId}" not found`);
        const group = model.groups?.find((candidate) => candidate.id === op.groupId);
        if (!group) {
          return fail(
            `models.${model.apiId}.groups.${op.groupId}`,
            `Group "${op.groupId}" not found`,
          );
        }
        assignPatch(group, op.patch);
        touchedBy.set(model.id, opIndex);
        return;
      }
      case "deleteGroup": {
        const model = next.models.find((candidate) => candidate.id === op.modelId);
        if (!model) return fail(`models.${op.modelId}`, `Model "${op.modelId}" not found`);
        const groups = model.groups ?? [];
        const index = groups.findIndex((candidate) => candidate.id === op.groupId);
        if (index === -1) {
          return fail(
            `models.${model.apiId}.groups.${op.groupId}`,
            `Group "${op.groupId}" not found`,
          );
        }
        groups.splice(index, 1);
        if (groups.length === 0) delete model.groups;
        for (const field of model.fields) {
          if (field.groupId === op.groupId) delete field.groupId;
        }
        touchedBy.set(model.id, opIndex);
        return;
      }
      case "reorderGroups": {
        const model = next.models.find((candidate) => candidate.id === op.modelId);
        if (!model) return fail(`models.${op.modelId}`, `Model "${op.modelId}" not found`);
        const byId = new Map((model.groups ?? []).map((group) => [group.id, group]));
        const listed = new Set(op.groupIds);
        if (
          listed.size !== op.groupIds.length ||
          listed.size !== byId.size ||
          op.groupIds.some((id) => !byId.has(id))
        ) {
          return fail(
            `models.${model.apiId}.groups`,
            `reorderGroups must list exactly the current group ids of "${model.apiId}"`,
          );
        }
        if (byId.size > 0) model.groups = op.groupIds.map((id) => byId.get(id) as FieldGroupDef);
        touchedBy.set(model.id, opIndex);
        return;
      }
      case "createEnumeration": {
        if (next.enumerations.some((enumeration) => enumeration.id === op.enumeration.id)) {
          return fail(
            `enumerations.${op.enumeration.apiId}`,
            `Enumeration id "${op.enumeration.id}" already exists`,
          );
        }
        next.enumerations.push(structuredClone(op.enumeration));
        touchedBy.set(op.enumeration.id, opIndex);
        return;
      }
      case "updateEnumeration": {
        const enumeration = next.enumerations.find(
          (candidate) => candidate.id === op.enumerationId,
        );
        if (!enumeration) {
          return fail(
            `enumerations.${op.enumerationId}`,
            `Enumeration "${op.enumerationId}" not found`,
          );
        }
        // Conditional fields: conditions follow renamed values (same value id, new apiId).
        const renamed = new Map(
          (op.patch.values ?? []).flatMap((value): [string, string][] => {
            const before = enumeration.values.find((old) => old.id === value.id);
            return before && before.apiId !== value.apiId ? [[before.apiId, value.apiId]] : [];
          }),
        );
        assignPatch(enumeration, op.patch);
        renameConditionValues(next, enumeration.id, renamed);
        touchedBy.set(enumeration.id, opIndex);
        return;
      }
      case "deleteEnumeration": {
        const index = next.enumerations.findIndex((candidate) => candidate.id === op.enumerationId);
        const enumeration = next.enumerations[index];
        if (!enumeration) {
          return fail(
            `enumerations.${op.enumerationId}`,
            `Enumeration "${op.enumerationId}" not found`,
          );
        }
        next.enumerations.splice(index, 1);
        deletedEnumerations.set(enumeration.id, { opIndex, apiId: enumeration.apiId });
        return;
      }
      case "createTaxonomy": {
        const taxonomies = next.taxonomies ?? [];
        if (taxonomies.some((taxonomy) => taxonomy.id === op.taxonomy.id)) {
          return fail(
            `taxonomies.${op.taxonomy.apiId}`,
            `Taxonomy id "${op.taxonomy.id}" already exists`,
          );
        }
        taxonomies.push(structuredClone(op.taxonomy));
        next.taxonomies = taxonomies;
        touchedBy.set(op.taxonomy.id, opIndex);
        return;
      }
      case "updateTaxonomy": {
        const taxonomy = next.taxonomies?.find((candidate) => candidate.id === op.taxonomyId);
        if (!taxonomy) {
          return fail(`taxonomies.${op.taxonomyId}`, `Taxonomy "${op.taxonomyId}" not found`);
        }
        assignPatch(taxonomy, op.patch);
        touchedBy.set(taxonomy.id, opIndex);
        return;
      }
      case "deleteTaxonomy": {
        const taxonomies = next.taxonomies ?? [];
        const index = taxonomies.findIndex((candidate) => candidate.id === op.taxonomyId);
        const taxonomy = taxonomies[index];
        if (!taxonomy) {
          return fail(`taxonomies.${op.taxonomyId}`, `Taxonomy "${op.taxonomyId}" not found`);
        }
        taxonomies.splice(index, 1);
        if (taxonomies.length === 0) delete next.taxonomies;
        deletedTaxonomies.set(taxonomy.id, { opIndex, apiId: taxonomy.apiId });
        return;
      }
    }
  };
  for (const [opIndex, op] of ops.entries()) applyOp(op, opIndex);
  return { next, issues, touchedBy, deletedModels, deletedEnumerations, deletedTaxonomies };
}

/**
 * Two-way references (inverse.ts): removes the inverse fields `gone` picks, each given what it's
 * the inverse of and the model that holds it. They store nothing, so no content goes with them.
 */
function dropInverses(
  next: SchemaSnapshot,
  touchedBy: Map<string, number>,
  opIndex: number,
  gone: (inverseOf: { modelId: string; fieldId: string }, holder: ModelDef) => boolean,
): void {
  for (const holder of next.models) {
    const kept = holder.fields.filter((field) => {
      const inverseOf = field.type === "reference" ? field.config?.inverseOf : undefined;
      return !inverseOf || !gone(inverseOf, holder);
    });
    if (kept.length === holder.fields.length) continue;
    holder.fields = kept;
    touchedBy.set(holder.id, opIndex);
  }
}

/** Validates a whole snapshot. Issues carry opIndex -1 unless attributed to an op. */
export function checkInvariants(
  snapshot: SchemaSnapshot,
  touchedBy: ReadonlyMap<string, number> = new Map(),
  deletedModels: ReadonlyMap<string, Deletion> = new Map(),
  deletedEnumerations: ReadonlyMap<string, Deletion> = new Map(),
  deletedTaxonomies: ReadonlyMap<string, Deletion> = new Map(),
): SchemaIssue[] {
  const issues: SchemaIssue[] = [];
  const modelsById = new Map(snapshot.models.map((model) => [model.id, model]));
  const enumerationsById = new Map(snapshot.enumerations.map((e) => [e.id, e]));
  const taxonomiesById = new Map((snapshot.taxonomies ?? []).map((t) => [t.id, t]));
  issues.push(...checkTaxonomies(snapshot.taxonomies ?? [], touchedBy));
  const typeNames = new Map<string, string>();

  const claimTypeName = (name: string, owner: string, opIndex: number, path: string) => {
    if (!API_ID_PATTERN.test(name)) {
      issues.push({ opIndex, path, message: invalidApiId(name) });
      return;
    }
    if (RESERVED_MODEL_API_IDS.includes(name)) {
      issues.push({ opIndex, path, message: `"${name}" is a reserved type name` });
      return;
    }
    const previous = typeNames.get(name);
    if (previous !== undefined && previous !== owner) {
      issues.push({ opIndex, path, message: `Duplicate type name "${name}"` });
      return;
    }
    typeNames.set(name, owner);
  };

  for (const enumeration of snapshot.enumerations) {
    const opIndex = touchedBy.get(enumeration.id) ?? -1;
    const path = `enumerations.${enumeration.apiId}`;
    claimTypeName(enumeration.apiId, enumeration.id, opIndex, path);
    if (!enumeration.displayName.trim()) {
      issues.push({
        opIndex,
        path,
        message: `Enumeration "${enumeration.apiId}" needs a display name`,
      });
    }
    issues.push(...checkEnumeration(enumeration, opIndex, path));
  }

  for (const model of snapshot.models) {
    const opIndex = touchedBy.get(model.id) ?? -1;
    const path = `models.${model.apiId}`;
    claimTypeName(model.apiId, model.id, opIndex, path);
    if (!model.displayName.trim()) {
      issues.push({ opIndex, path, message: `"${model.apiId}" needs a display name` });
    }
    if (model.pluralApiId === model.apiId) {
      issues.push({
        opIndex,
        path,
        message: `pluralApiId must differ from apiId "${model.apiId}"`,
      });
    } else {
      claimTypeName(model.pluralApiId, model.id, opIndex, `${path}.pluralApiId`);
    }
    issues.push(
      ...checkModel(
        model,
        modelsById,
        enumerationsById,
        deletedModels,
        deletedEnumerations,
        opIndex,
        { byId: taxonomiesById, deleted: deletedTaxonomies },
      ),
    );
    // Field settings: slug templates, JSON Schemas, code languages, asset rules, deprecation.
    for (const field of model.fields) {
      for (const message of fieldSettingProblems(model, snapshot, field)) {
        issues.push({ opIndex, path: `${path}.fields.${field.apiId}`, message });
      }
    }
  }

  issues.push(...checkComponentCycles(snapshot, touchedBy));
  return issues;
}

function checkEnumeration(enumeration: EnumerationDef, opIndex: number, path: string) {
  const issues: SchemaIssue[] = [];
  if (enumeration.values.length === 0) {
    issues.push({
      opIndex,
      path,
      message: `Enumeration "${enumeration.apiId}" needs at least one value`,
    });
  }
  const ids = new Set<string>();
  const apiIds = new Set<string>();
  for (const value of enumeration.values) {
    const valuePath = `${path}.values.${value.apiId}`;
    if (!API_ID_PATTERN.test(value.apiId)) {
      issues.push({ opIndex, path: valuePath, message: invalidApiId(value.apiId) });
    }
    if (!value.displayName.trim()) {
      issues.push({
        opIndex,
        path: valuePath,
        message: `Value "${value.apiId}" needs a display name`,
      });
    }
    if (ids.has(value.id)) {
      issues.push({ opIndex, path: valuePath, message: `Duplicate value id "${value.id}"` });
    }
    if (apiIds.has(value.apiId)) {
      issues.push({ opIndex, path: valuePath, message: `Duplicate value apiId "${value.apiId}"` });
    }
    ids.add(value.id);
    apiIds.add(value.apiId);
  }
  return issues;
}

function checkModel(
  model: ModelDef,
  modelsById: ReadonlyMap<string, ModelDef>,
  enumerationsById: ReadonlyMap<string, EnumerationDef>,
  deletedModels: ReadonlyMap<string, Deletion>,
  deletedEnumerations: ReadonlyMap<string, Deletion>,
  opIndex: number,
  taxonomies: { byId: ReadonlyMap<string, TaxonomyDef>; deleted: ReadonlyMap<string, Deletion> },
): SchemaIssue[] {
  const issues: SchemaIssue[] = [];
  const modelPath = `models.${model.apiId}`;
  const push = (path: string, message: string, at = opIndex) =>
    issues.push({ opIndex: at, path, message });

  if (model.fields.length > MAX_FIELDS_PER_MODEL) {
    push(modelPath, `A model can have at most ${MAX_FIELDS_PER_MODEL} fields`);
  }
  const filterableCount = model.fields.filter((field) => field.filterable).length;
  if (filterableCount > MAX_FILTERABLE_FIELDS_PER_MODEL) {
    push(
      modelPath,
      `A model can have at most ${MAX_FILTERABLE_FIELDS_PER_MODEL} filterable fields (has ${filterableCount})`,
    );
  }

  const fieldIds = new Set<string>();
  const fieldApiIds = new Set<string>();
  const fieldsById = new Map(model.fields.map((field) => [field.id, field]));

  const groupIds = new Set<string>();
  const groupApiIds = new Set<string>();
  for (const group of model.groups ?? []) {
    const path = `${modelPath}.groups.${group.apiId}`;
    if (!API_ID_PATTERN.test(group.apiId)) push(path, invalidApiId(group.apiId));
    if (groupApiIds.has(group.apiId)) push(path, `Duplicate group apiId "${group.apiId}"`);
    if (groupIds.has(group.id)) push(path, `Duplicate group id "${group.id}"`);
    groupApiIds.add(group.apiId);
    groupIds.add(group.id);
  }

  for (const field of model.fields) {
    const path = `${modelPath}.fields.${field.apiId}`;
    if (!API_ID_PATTERN.test(field.apiId)) push(path, invalidApiId(field.apiId));
    else if (RESERVED_FIELD_API_IDS.includes(field.apiId)) {
      push(path, `"${field.apiId}" is a reserved field name`);
    }
    if (fieldApiIds.has(field.apiId)) push(path, `Duplicate field apiId "${field.apiId}"`);
    if (fieldIds.has(field.id)) push(path, `Duplicate field id "${field.id}"`);
    if (!field.displayName.trim()) push(path, `Field "${field.apiId}" needs a display name`);
    const pattern = field.validations?.pattern;
    if (pattern) {
      try {
        new RegExp(pattern.regex, pattern.flags);
      } catch (error) {
        // Engines already start the message with "Invalid regular expression: ".
        const detail = (error as Error).message.replace(/^Invalid regular expression: /, "");
        push(path, `The pattern of "${field.apiId}" isn't a valid regular expression: ${detail}`);
      }
    }
    fieldApiIds.add(field.apiId);
    fieldIds.add(field.id);
    if (field.groupId !== undefined && !groupIds.has(field.groupId)) {
      push(path, `Group "${field.groupId}" doesn't exist in "${model.apiId}"`);
    }

    if (field.filterable && !INDEXABLE_TYPES[field.type] && !GEO_INDEXABLE_TYPES[field.type]) {
      push(path, `Fields of type ${field.type} can't be filterable`);
    }
    if (field.unique) {
      if (!UNIQUE_CAPABLE_TYPES[field.type])
        push(path, `Fields of type ${field.type} can't be unique`);
      if (field.list) push(path, "A list field can't be unique");
      if (!field.filterable) push(path, "A unique field must also be filterable");
    }
    if (field.searchable && !SEARCHABLE_TYPES[field.type]) {
      push(path, `Fields of type ${field.type} can't be searchable`);
    }
    if (field.localized && NON_LOCALIZABLE_TYPES[field.type]) {
      push(path, `Fields of type ${field.type} can't be localized`);
    }

    const config = field.config ?? {};
    // Reference fields point at entries; rich text fields may embed entries of allowed models.
    if (field.type === "reference" || field.type === "richText") {
      const allowed = config.allowedModelIds ?? [];
      if (allowed.length === 0 && field.type === "reference") {
        push(path, "A reference field needs at least one allowed model");
      }
      for (const targetId of allowed) {
        const target = modelsById.get(targetId);
        const deleted = deletedModels.get(targetId);
        if (deleted) {
          push(
            path,
            `Can't delete model "${deleted.apiId}": field "${model.apiId}.${field.apiId}" still references it`,
            deleted.opIndex,
          );
        } else if (!target) push(path, `Allowed model "${targetId}" doesn't exist`);
        else if (target.kind === "component") {
          push(
            path,
            field.type === "reference"
              ? `A reference can't target component "${target.apiId}"; use a component field`
              : `Rich text can't embed component "${target.apiId}"; embed entries of models`,
          );
        }
      }
    }
    // Component fields hold items of allowed components; rich text fields may embed them.
    if (field.type === "component" || field.type === "richText") {
      const allowed = config.allowedComponentIds ?? [];
      if (allowed.length === 0 && field.type === "component")
        push(path, "A component field needs at least one allowed component");
      for (const targetId of allowed) {
        const target = modelsById.get(targetId);
        const deleted = deletedModels.get(targetId);
        if (deleted) {
          push(
            path,
            `Can't delete component "${deleted.apiId}": field "${model.apiId}.${field.apiId}" still uses it`,
            deleted.opIndex,
          );
        } else if (!target) push(path, `Allowed component "${targetId}" doesn't exist`);
        else if (target.kind !== "component") {
          push(
            path,
            field.type === "component"
              ? `"${target.apiId}" is a ${target.kind}, not a component; use a reference field`
              : `Rich text can't embed "${target.apiId}" as a component: it's a ${target.kind}`,
          );
        }
      }
    }
    if (field.type === "enum") {
      const enumerationId = config.enumerationId;
      const deleted = enumerationId ? deletedEnumerations.get(enumerationId) : undefined;
      if (!enumerationId) push(path, "An enum field needs an enumeration");
      else if (deleted) {
        push(
          path,
          `Can't delete enumeration "${deleted.apiId}": field "${model.apiId}.${field.apiId}" still uses it`,
          deleted.opIndex,
        );
      } else if (!enumerationsById.has(enumerationId)) {
        push(path, `Enumeration "${enumerationId}" doesn't exist`);
      }
    }
    if (field.type === "slug" && config.slugSourceFieldId !== undefined) {
      const source = fieldsById.get(config.slugSourceFieldId);
      if (source?.type !== "string") {
        push(path, "The slug source must be a string field of the same model");
      }
    }
    // Two-way references: an inverse field fits its owning field (inverse.ts).
    for (const problem of inverseFieldProblems(model, field, modelsById, deletedModels)) {
      push(path, problem);
    }
    // Remote content (docs/REMOTE-CONTENT.md): the remote config's shape (remote.ts).
    for (const problem of remoteFieldProblems(model, field)) push(path, problem);
    if (config.allowAssetEmbeds !== undefined && field.type !== "richText") {
      push(path, "Only rich text fields can embed assets");
    }
    if (config.allowedMimeTypes !== undefined) {
      if (field.type !== "asset" && !(field.type === "richText" && config.allowAssetEmbeds)) {
        push(
          path,
          "Only asset fields and rich text fields embedding assets have allowed file types",
        );
      }
      for (const pattern of config.allowedMimeTypes) {
        if (!MIME_PATTERN.test(pattern)) {
          push(path, `"${pattern}" isn't a MIME type like image/png or image/*`);
        }
      }
    }
    if (field.type === "taxonomy") {
      const taxonomyId = config.taxonomyId;
      const deleted = taxonomyId ? taxonomies.deleted.get(taxonomyId) : undefined;
      // Their terms are indexed for `_descendants_of` and for term usage checks.
      if (!field.filterable) push(path, "A taxonomy field must be filterable");
      if (!taxonomyId) push(path, "A taxonomy field needs a taxonomy");
      else if (deleted) {
        push(
          path,
          `Can't delete taxonomy "${deleted.apiId}": field "${model.apiId}.${field.apiId}" still uses it`,
          deleted.opIndex,
        );
      } else if (!taxonomies.byId.has(taxonomyId)) {
        push(path, `Taxonomy "${taxonomyId}" doesn't exist`);
      }
    } else if (
      config.taxonomyId !== undefined ||
      config.leafOnly !== undefined ||
      config.rootTermId !== undefined
    ) {
      push(path, "Only taxonomy fields have a taxonomy, leaf-only or subtree setting");
    }
    // Visual editing: only text fields are stega-encoded, so only they can opt out.
    if (config.stega !== undefined && !["string", "text", "markdown"].includes(field.type)) {
      push(path, "Only string, text and markdown fields have a stega setting");
    }
    if (model.hierarchical && HIERARCHY_FIELD_API_IDS.includes(field.apiId)) {
      push(path, `"${field.apiId}" is reserved in hierarchical models`);
    }
    // Variants (docs/VARIANTS.md): self-contained values of a model with variants, never unique.
    if (model.variants && VARIANT_FIELD_API_IDS.includes(field.apiId)) {
      push(path, `"${field.apiId}" is reserved in models with variants`);
    }
    if (field.variant) {
      if (!model.variants) {
        push(path, `Turn on variants for "${model.apiId}" before marking fields as variant fields`);
      }
      if (!VARIANT_CAPABLE_TYPES[field.type]) {
        push(path, `Fields of type ${field.type} can't vary by variant`);
      }
      if (field.unique) push(path, "A unique field can't vary by variant");
    }
  }

  if (model.hierarchical && model.kind !== "model") {
    push(modelPath, `A ${model.kind} can't be hierarchical; only models with many entries can`);
  }
  if (model.variants && model.kind === "component") {
    push(modelPath, "A component can't have variants; the models that use it can");
  }
  // Conditional fields: rules name existing fields with fitting operators, without loops.
  for (const issue of checkFieldConditions(model, enumerationsById, modelPath)) {
    push(issue.path, issue.message);
  }
  if (model.titleFieldId !== undefined) {
    const title = fieldsById.get(model.titleFieldId);
    if (title?.type !== "string" || title.list) {
      push(modelPath, "The title field must be a single (non-list) string field of the same model");
    }
  }
  return issues;
}

/**
 * A component may not contain itself, directly or through other components, in component
 * fields or as rich text embeds.
 */
function checkComponentCycles(
  snapshot: SchemaSnapshot,
  touchedBy: ReadonlyMap<string, number>,
): SchemaIssue[] {
  const components = new Map(
    snapshot.models.filter((model) => model.kind === "component").map((model) => [model.id, model]),
  );
  // Component id → ids of the components its component and rich text fields allow.
  const childrenOf = new Map(
    [...components.values()].map((model) => [
      model.id,
      model.fields
        .filter((field) => field.type === "component" || field.type === "richText")
        .flatMap((field) => field.config?.allowedComponentIds ?? [])
        .filter((id) => components.has(id)),
    ]),
  );

  const issues: SchemaIssue[] = [];
  const reported = new Set<string>();
  for (const start of components.values()) {
    // Depth-first search for a path back to `start`.
    const stack: { id: string; path: string[] }[] = [{ id: start.id, path: [start.apiId] }];
    const visited = new Set<string>();
    while (stack.length > 0) {
      const { id, path } = stack.pop() as { id: string; path: string[] };
      for (const childId of childrenOf.get(id) ?? []) {
        const child = components.get(childId) as ModelDef;
        if (childId === start.id) {
          if (!reported.has(start.id)) {
            reported.add(start.id);
            issues.push({
              opIndex: touchedBy.get(start.id) ?? -1,
              path: `models.${start.apiId}`,
              message: `Component "${start.apiId}" contains itself (${[...path, child.apiId].join(" → ")})`,
            });
          }
        } else if (!visited.has(childId)) {
          visited.add(childId);
          stack.push({ id: childId, path: [...path, child.apiId] });
        }
      }
    }
  }
  return issues;
}

function checkTaxonomies(
  taxonomies: readonly TaxonomyDef[],
  touchedBy: ReadonlyMap<string, number>,
): SchemaIssue[] {
  const issues: SchemaIssue[] = [];
  const ids = new Set<string>();
  const apiIds = new Set<string>();
  for (const taxonomy of taxonomies) {
    const opIndex = touchedBy.get(taxonomy.id) ?? -1;
    const path = `taxonomies.${taxonomy.apiId}`;
    if (!API_ID_PATTERN.test(taxonomy.apiId)) {
      issues.push({ opIndex, path, message: invalidApiId(taxonomy.apiId) });
    }
    if (apiIds.has(taxonomy.apiId)) {
      issues.push({ opIndex, path, message: `Duplicate taxonomy apiId "${taxonomy.apiId}"` });
    }
    if (ids.has(taxonomy.id)) {
      issues.push({ opIndex, path, message: `Duplicate taxonomy id "${taxonomy.id}"` });
    }
    ids.add(taxonomy.id);
    apiIds.add(taxonomy.apiId);
  }
  return issues;
}

/**
 * True when applying `op` to `before` can lose content: deletions, removed enum values, a
 * changed model kind, moving values between locales, or collapsing a list into a single value.
 * Deleting an owning reference field deletes its inverse fields with it; deleting an inverse
 * field leaves a one-way reference (inverse.ts).
 */
export function isDestructiveOp(op: SchemaOp, before: SchemaSnapshot): boolean {
  switch (op.op) {
    case "deleteModel":
    case "deleteField":
    case "deleteEnumeration":
    case "deleteTaxonomy":
      return true;
    case "updateEnumeration": {
      if (!op.patch.values) return false;
      const enumeration = before.enumerations.find((e) => e.id === op.enumerationId);
      const kept = new Set(op.patch.values.map((value) => value.id));
      return enumeration?.values.some((value) => !kept.has(value.id)) ?? false;
    }
    case "updateModel": {
      const model = before.models.find((candidate) => candidate.id === op.modelId);
      if (!model) return false;
      const changesKind = op.patch.kind !== undefined && op.patch.kind !== model.kind;
      // Turning a hierarchy off drops every entry's parent.
      const dropsHierarchy =
        model.hierarchical === true &&
        op.patch.hierarchical !== undefined &&
        op.patch.hierarchical !== true;
      // Turning variants off deletes every entry's variants.
      const dropsVariants =
        model.variants === true && op.patch.variants !== undefined && op.patch.variants !== true;
      return changesKind || dropsHierarchy || dropsVariants;
    }
    case "updateField": {
      const field = before.models
        .find((model) => model.id === op.modelId)
        ?.fields.find((candidate) => candidate.id === op.fieldId);
      if (!field) return false;
      const togglesLocalized =
        op.patch.localized !== undefined && op.patch.localized !== field.localized;
      const collapsesList = op.patch.list === false && field.list;
      // A field that stops being a variant field loses its variant values.
      const dropsVariantValues =
        field.variant === true && op.patch.variant !== undefined && op.patch.variant !== true;
      // Two-way references: a model the field stops referencing loses its inverse field.
      const allowed =
        op.patch.config === undefined ? null : (op.patch.config?.allowedModelIds ?? []);
      const dropsInverse =
        allowed !== null &&
        before.models.some(
          (holder) =>
            !allowed.includes(holder.id) &&
            holder.fields.some(
              (other) =>
                other.config?.inverseOf?.modelId === op.modelId &&
                other.config.inverseOf.fieldId === op.fieldId,
            ),
        );
      return togglesLocalized || collapsesList || dropsVariantValues || dropsInverse;
    }
    default:
      return false;
  }
}

/** Patch semantics: `undefined` keeps a property, `null` removes it, anything else sets it. */
function assignPatch(target: object, patch: object): void {
  const record = target as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete record[key];
    else if (value !== undefined) record[key] = value;
  }
}

function invalidApiId(apiId: string): string {
  return `Invalid apiId "${apiId}": it must start with a letter and contain only letters, digits and underscores (max 64)`;
}
