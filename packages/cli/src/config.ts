import {
  type EnumerationDef,
  type FieldConfig,
  type FieldDef,
  type FieldGroupKind,
  type FieldType,
  humanizeApiId,
  type ModelDef,
  type ModelKind,
  newId,
  pluralize,
  type SchemaSnapshot,
  type Validations,
  type Visibility,
} from "@tessera/core";

/**
 * Schema as code: `tessera.config.ts` exports `defineConfig({ models, enumerations })`.
 *
 * Everything is named by apiId. Ids are optional: `tessera pull` writes them so renames stay
 * renames; an element without one is matched to the live schema by apiId, and gets a new id when
 * it's new. Flags default to off, visibility to readWrite, display names to the humanized apiId
 * and plural apiIds to the English plural.
 */

export interface FieldInput {
  id?: string;
  apiId: string;
  displayName?: string;
  description?: string;
  type: FieldType;
  list?: boolean;
  required?: boolean;
  unique?: boolean;
  localized?: boolean;
  visibility?: Visibility;
  filterable?: boolean;
  searchable?: boolean;
  initialValue?: unknown;
  validations?: Validations;
  /** Reference fields: the models an entry may point to, by apiId. */
  models?: string[];
  /** Component fields: the components a value may be, by apiId. */
  components?: string[];
  /** Enum fields: the enumeration, by apiId. */
  enumeration?: string;
  /** Slug fields: the field the slug is made from, by apiId. */
  slugSource?: string;
  /** Asset fields: MIME types an asset may have, like `image/*`. */
  mimeTypes?: string[];
  /** The model's field group (tab or section) this field sits in, by apiId. */
  group?: string;
}

/**
 * A field group: editor layout only, the content APIs don't see it. Fields without a group
 * render first, or in a leading "Content" tab when the model has tabs.
 */
export interface GroupInput {
  id?: string;
  apiId: string;
  displayName?: string;
  kind: FieldGroupKind;
  description?: string;
  /** Sections only: start collapsed in the editor. */
  collapsed?: boolean;
}

export interface ModelInput {
  id?: string;
  apiId: string;
  pluralApiId?: string;
  displayName?: string;
  description?: string;
  /** "model" when left out. */
  kind?: ModelKind;
  /** The field entries are titled by, by apiId. */
  titleField?: string;
  /** Field groups in display order; fields name theirs with `group`. */
  groups?: GroupInput[];
  fields: FieldInput[];
}

export interface EnumerationValueInput {
  id?: string;
  apiId: string;
  displayName?: string;
}

export interface EnumerationInput {
  id?: string;
  apiId: string;
  displayName?: string;
  /** Values by apiId, or with an id and display name. */
  values: (string | EnumerationValueInput)[];
}

export interface TesseraConfig {
  models: ModelInput[];
  enumerations?: EnumerationInput[];
}

export const defineConfig = (config: TesseraConfig): TesseraConfig => config;
export const defineModel = (model: ModelInput): ModelInput => model;
export const defineField = (field: FieldInput): FieldInput => field;
export const defineGroup = (group: GroupInput): GroupInput => group;
export const defineEnumeration = (enumeration: EnumerationInput): EnumerationInput => enumeration;

/** A config that names something the schema doesn't have, with where it's named. */
export class ConfigError extends Error {
  constructor(
    readonly path: string,
    message: string,
  ) {
    super(`${path}: ${message}`);
  }
}

/** Fails when two of `items` share an apiId or an explicit id. */
function assertUnique(items: readonly { id?: string | undefined; apiId: string }[], path: string) {
  const seen = new Set<string>();
  for (const item of items) {
    for (const key of [`apiId "${item.apiId}"`, ...(item.id ? [`id "${item.id}"`] : [])]) {
      if (seen.has(key)) throw new ConfigError(path, `${key} appears more than once`);
      seen.add(key);
    }
  }
}

/** The id an element keeps: its own, the live element's with the same apiId, or a new one. */
function idFor<T extends { id: string; apiId: string }>(
  input: { id?: string | undefined; apiId: string },
  current: readonly T[],
  prefix: Parameters<typeof newId>[0],
): string {
  return input.id ?? current.find((item) => item.apiId === input.apiId)?.id ?? newId(prefix);
}

/**
 * The snapshot a config describes. `current` (the live schema) supplies the ids of elements the
 * config names without one; references by apiId become ids.
 */
export function resolveConfig(config: TesseraConfig, current: SchemaSnapshot): SchemaSnapshot {
  assertUnique(config.models, "models");
  assertUnique(config.enumerations ?? [], "enumerations");
  for (const model of config.models) {
    assertUnique(model.fields, `${model.apiId}.fields`);
    assertUnique(model.groups ?? [], `${model.apiId}.groups`);
  }
  for (const enumeration of config.enumerations ?? []) {
    assertUnique(
      enumeration.values.map((value) => (typeof value === "string" ? { apiId: value } : value)),
      `${enumeration.apiId}.values`,
    );
  }
  const enumerations: EnumerationDef[] = (config.enumerations ?? []).map((input) => {
    const id = idFor(input, current.enumerations, "enm");
    const live = current.enumerations.find((enumeration) => enumeration.id === id)?.values ?? [];
    return {
      id,
      apiId: input.apiId,
      displayName: input.displayName ?? humanizeApiId(input.apiId),
      values: input.values.map((value) => {
        const valueInput = typeof value === "string" ? { apiId: value } : value;
        return {
          id: idFor(valueInput, live, "val"),
          apiId: valueInput.apiId,
          displayName: valueInput.displayName ?? valueInput.apiId,
        };
      }),
    };
  });

  // Ids first, so fields can name any model, including ones further down.
  const withIds = config.models.map((input) => ({
    input,
    id: idFor(input, current.models, "mdl"),
  }));
  const modelId = (apiId: string, path: string) => {
    const model = withIds.find((candidate) => candidate.input.apiId === apiId);
    if (!model) throw new ConfigError(path, `no model "${apiId}" in the config`);
    return model.id;
  };
  const enumerationId = (apiId: string, path: string) => {
    const enumeration = enumerations.find((candidate) => candidate.apiId === apiId);
    if (!enumeration) throw new ConfigError(path, `no enumeration "${apiId}" in the config`);
    return enumeration.id;
  };

  const models: ModelDef[] = withIds.map(({ input, id }) => {
    const liveModel = current.models.find((model) => model.id === id);
    const live = liveModel?.fields ?? [];
    const inputs = input.fields.map((field) => ({ field, id: idFor(field, live, "fld") }));
    const groups = (input.groups ?? []).map((group) => ({
      id: idFor(group, liveModel?.groups ?? [], "grp"),
      apiId: group.apiId,
      displayName: group.displayName ?? humanizeApiId(group.apiId),
      kind: group.kind,
      ...(group.description !== undefined ? { description: group.description } : {}),
      ...(group.collapsed !== undefined ? { collapsed: group.collapsed } : {}),
    }));
    const fieldId = (apiId: string, path: string) => {
      const found = inputs.find((candidate) => candidate.field.apiId === apiId);
      if (!found) throw new ConfigError(path, `no field "${apiId}" in ${input.apiId}`);
      return found.id;
    };
    const groupId = (apiId: string, path: string) => {
      const found = groups.find((group) => group.apiId === apiId);
      if (!found) throw new ConfigError(path, `no group "${apiId}" in ${input.apiId}`);
      return found.id;
    };
    const fields: FieldDef[] = inputs.map(({ field, id: fieldIdOf }) => {
      const path = `${input.apiId}.${field.apiId}`;
      const config: FieldConfig = {
        ...(field.models ? { allowedModelIds: field.models.map((m) => modelId(m, path)) } : {}),
        ...(field.components
          ? { allowedComponentIds: field.components.map((c) => modelId(c, path)) }
          : {}),
        ...(field.enumeration ? { enumerationId: enumerationId(field.enumeration, path) } : {}),
        ...(field.slugSource ? { slugSourceFieldId: fieldId(field.slugSource, path) } : {}),
        ...(field.mimeTypes ? { allowedMimeTypes: field.mimeTypes } : {}),
      };
      return {
        id: fieldIdOf,
        apiId: field.apiId,
        displayName: field.displayName ?? humanizeApiId(field.apiId),
        ...(field.description !== undefined ? { description: field.description } : {}),
        type: field.type,
        list: field.list ?? false,
        required: field.required ?? false,
        unique: field.unique ?? false,
        localized: field.localized ?? false,
        visibility: field.visibility ?? "readWrite",
        filterable: field.filterable ?? false,
        searchable: field.searchable ?? false,
        ...(field.initialValue !== undefined ? { initialValue: field.initialValue } : {}),
        ...(field.validations ? { validations: field.validations } : {}),
        ...(Object.keys(config).length > 0 ? { config } : {}),
        ...(field.group !== undefined ? { groupId: groupId(field.group, path) } : {}),
      };
    });
    return {
      id,
      apiId: input.apiId,
      pluralApiId: input.pluralApiId ?? pluralize(input.apiId),
      displayName: input.displayName ?? humanizeApiId(input.apiId),
      ...(input.description !== undefined ? { description: input.description } : {}),
      kind: input.kind ?? "model",
      fields,
      ...(input.titleField
        ? { titleFieldId: fieldId(input.titleField, `${input.apiId}.titleField`) }
        : {}),
      ...(groups.length > 0 ? { groups } : {}),
    };
  });

  return { models, enumerations };
}
