import {
  diffSchemas,
  type EnumerationDef,
  type FieldDef,
  type ModelDef,
  newId,
  type SchemaOp,
  type SchemaSnapshot,
} from "@tessera-cms/core";

export interface SchemaMerge {
  /** The live schema with everything the incoming one adds. */
  desired: SchemaSnapshot;
  /** The ops that turn the live schema into `desired`; they only ever add. */
  ops: SchemaOp[];
  /** Why the incoming schema can't be merged: same apiId, different type or kind. */
  conflicts: string[];
}

/**
 * Merges an incoming schema (a bundle's, or one mapped from another CMS) into the live one,
 * matching models, fields, enumerations and values by apiId, since content is keyed by apiId.
 * What's missing is added (keeping the incoming ids when they're free); what's there stays as it
 * is. An element whose apiId matches but whose type, list-ness or kind differs is a conflict.
 */
export function mergeSchemas(live: SchemaSnapshot, incoming: SchemaSnapshot): SchemaMerge {
  const desired = structuredClone(live);
  const conflicts: string[] = [];
  const usedIds = new Set<string>([
    ...live.models.flatMap((model) => [model.id, ...model.fields.map((field) => field.id)]),
    ...live.enumerations.flatMap((enumeration) => [
      enumeration.id,
      ...enumeration.values.map((value) => value.id),
    ]),
    ...(live.taxonomies ?? []).map((taxonomy) => taxonomy.id),
  ]);
  const freshId = (id: string, prefix: "mdl" | "fld" | "enm" | "val" | "tax") => {
    const result = usedIds.has(id) ? newId(prefix) : id;
    usedIds.add(result);
    return result;
  };

  // Incoming id → id in the merged schema.
  const enumerationIds = new Map<string, string>();
  for (const enumeration of incoming.enumerations) {
    if (live.models.some((model) => model.apiId === enumeration.apiId)) {
      conflicts.push(`"${enumeration.apiId}" is a model here, but an enumeration in the import`);
      continue;
    }
    const existing = desired.enumerations.find(
      (candidate) => candidate.apiId === enumeration.apiId,
    );
    if (!existing) {
      const added: EnumerationDef = {
        ...structuredClone(enumeration),
        id: freshId(enumeration.id, "enm"),
        values: enumeration.values.map((value) => ({ ...value, id: freshId(value.id, "val") })),
      };
      desired.enumerations.push(added);
      enumerationIds.set(enumeration.id, added.id);
      continue;
    }
    enumerationIds.set(enumeration.id, existing.id);
    for (const value of enumeration.values) {
      if (existing.values.some((candidate) => candidate.apiId === value.apiId)) continue;
      existing.values.push({ ...value, id: freshId(value.id, "val") });
    }
  }

  // Taxonomies match by apiId; their terms are data, imported after the schema.
  const taxonomyIds = new Map<string, string>();
  for (const taxonomy of incoming.taxonomies ?? []) {
    const existing = desired.taxonomies?.find((candidate) => candidate.apiId === taxonomy.apiId);
    if (existing) {
      taxonomyIds.set(taxonomy.id, existing.id);
      continue;
    }
    const added = { ...structuredClone(taxonomy), id: freshId(taxonomy.id, "tax") };
    desired.taxonomies = [...(desired.taxonomies ?? []), added];
    taxonomyIds.set(taxonomy.id, added.id);
  }

  const modelIds = new Map<string, string>();
  const matched = new Map<ModelDef, ModelDef>();
  for (const model of incoming.models) {
    if (live.enumerations.some((enumeration) => enumeration.apiId === model.apiId)) {
      conflicts.push(`"${model.apiId}" is an enumeration here, but a model in the import`);
      continue;
    }
    const existing = desired.models.find((candidate) => candidate.apiId === model.apiId);
    if (existing && existing.kind !== model.kind) {
      conflicts.push(
        `"${model.apiId}" is a ${existing.kind} here, but a ${model.kind} in the import`,
      );
      continue;
    }
    modelIds.set(model.id, existing ? existing.id : freshId(model.id, "mdl"));
    if (existing) matched.set(model, existing);
  }

  const mapConfig = (field: FieldDef, fieldIds: Map<string, string>): FieldDef => {
    if (!field.config) return field;
    const { allowedModelIds, allowedComponentIds, enumerationId, slugSourceFieldId, taxonomyId } =
      field.config;
    const mapModels = (ids: string[] | undefined) =>
      ids?.flatMap((id) => {
        const mapped = modelIds.get(id);
        return mapped ? [mapped] : [];
      });
    const config = {
      ...field.config,
      ...(allowedModelIds ? { allowedModelIds: mapModels(allowedModelIds) } : {}),
      ...(allowedComponentIds ? { allowedComponentIds: mapModels(allowedComponentIds) } : {}),
      ...(enumerationId
        ? { enumerationId: enumerationIds.get(enumerationId) ?? enumerationId }
        : {}),
      ...(slugSourceFieldId
        ? { slugSourceFieldId: fieldIds.get(slugSourceFieldId) ?? slugSourceFieldId }
        : {}),
      // A subtree (`rootTermId`) keeps its term id: imported terms keep theirs when free.
      ...(taxonomyId ? { taxonomyId: taxonomyIds.get(taxonomyId) ?? taxonomyId } : {}),
    };
    return { ...field, config };
  };

  // Two-way references: incoming `model.field` → the field's id here, and the inverse fields
  // added, whose owning field may sit in a model merged later.
  const fieldIdsByModel = new Map<string, string>();
  const addedInverses: { model: ModelDef; field: FieldDef }[] = [];
  for (const model of incoming.models) {
    const id = modelIds.get(model.id);
    if (!id) continue;
    const existing = matched.get(model);
    const target: ModelDef = existing ?? {
      ...structuredClone(model),
      id,
      fields: [],
      titleFieldId: undefined,
    };
    const fieldIds = new Map<string, string>();
    const added: FieldDef[] = [];
    for (const field of model.fields) {
      const current = target.fields.find((candidate) => candidate.apiId === field.apiId);
      if (current) {
        fieldIds.set(field.id, current.id);
        if (current.type !== field.type || current.list !== field.list) {
          conflicts.push(
            `${model.apiId}.${field.apiId} is a ${current.list ? "list of " : ""}${current.type} here, but a ${field.list ? "list of " : ""}${field.type} in the import`,
          );
        }
        continue;
      }
      const newField = { ...structuredClone(field), id: freshId(field.id, "fld") };
      fieldIds.set(field.id, newField.id);
      added.push(newField);
    }
    const mapped = added.map((field) => mapConfig(field, fieldIds));
    target.fields.push(...mapped);
    for (const [incomingId, fieldId] of fieldIds) {
      fieldIdsByModel.set(`${model.id}.${incomingId}`, fieldId);
    }
    for (const field of mapped) {
      if (field.config?.inverseOf) addedInverses.push({ model: target, field });
    }
    if (!existing) {
      const titleFieldId = model.titleFieldId ? fieldIds.get(model.titleFieldId) : undefined;
      if (titleFieldId) target.titleFieldId = titleFieldId;
      else delete target.titleFieldId;
      desired.models.push(target);
    }
  }
  // An inverse field names its owning field by the ids here; without one it isn't added.
  for (const { model, field } of addedInverses) {
    const inverseOf = field.config?.inverseOf;
    if (!field.config || !inverseOf) continue;
    const modelId = modelIds.get(inverseOf.modelId);
    const fieldId = fieldIdsByModel.get(`${inverseOf.modelId}.${inverseOf.fieldId}`);
    if (modelId && fieldId) field.config.inverseOf = { modelId, fieldId };
    else model.fields = model.fields.filter((candidate) => candidate !== field);
  }
  return { desired, ops: conflicts.length > 0 ? [] : diffSchemas(live, desired), conflicts };
}
