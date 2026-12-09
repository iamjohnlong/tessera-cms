import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";

/** Entry data as stored: keyed by stable field id. Enum values are value ids. */
export type StoredData = Record<string, unknown>;
/** Entry data at the API boundary: keyed by field apiId. Enum values are value apiIds. */
export type ApiData = Record<string, unknown>;

/**
 * A component value. Stored: `component` is the component model id and `data` is StoredData.
 * At the API: `component` is the component apiId and `data` is ApiData.
 * Nested Convex keys can't start with `_`, so neither form uses `__typename`.
 */
export interface ComponentValue {
  component: string;
  data: Record<string, unknown>;
}

export interface EntryIssue {
  /** apiId path, e.g. `blocks[2].title`. */
  path: string;
  code: EntryIssueCode;
  message: string;
}

export type EntryIssueCode =
  | "required"
  | "type"
  | "minLength"
  | "maxLength"
  | "pattern"
  | "min"
  | "max"
  | "minItems"
  | "maxItems"
  | "enumValue"
  | "unknownField"
  | "componentType"
  // Brand kit: a banned term, when the kit blocks publishing on them (brandLint.ts).
  | "bannedTerm"
  // Taxonomy fields: a term that isn't in the field's taxonomy, leaf set or subtree (taxonomy.ts).
  | "taxonomyTerm";

/** Converts API data to stored data. Unknown keys are dropped; validate before converting. */
export function toStored(model: ModelDef, snapshot: SchemaSnapshot, apiData: ApiData): StoredData {
  const stored: StoredData = {};
  for (const field of model.fields) {
    if (!(field.apiId in apiData)) continue;
    const value = apiData[field.apiId];
    if (value === undefined) continue;
    stored[field.id] = mapValue(field, value, (item) => storedItem(field, snapshot, item));
  }
  return stored;
}

/** Converts stored data to API data. Values of fields no longer in the model are dropped. */
export function toApi(model: ModelDef, snapshot: SchemaSnapshot, storedData: StoredData): ApiData {
  const api: ApiData = {};
  for (const field of model.fields) {
    if (!(field.id in storedData)) continue;
    const value = storedData[field.id];
    if (value === undefined) continue;
    api[field.apiId] = mapValue(field, value, (item) => apiItem(field, snapshot, item));
  }
  return api;
}

/** Splits stored data into locale-neutral and localized field values. */
export function splitByLocalization(
  model: ModelDef,
  storedData: StoredData,
): { neutral: StoredData; localized: StoredData } {
  const localizedIds = new Set(model.fields.filter((f) => f.localized).map((f) => f.id));
  const neutral: StoredData = {};
  const localized: StoredData = {};
  for (const [fieldId, value] of Object.entries(storedData)) {
    if (localizedIds.has(fieldId)) localized[fieldId] = value;
    else neutral[fieldId] = value;
  }
  return { neutral, localized };
}

/**
 * Lowercase URL slug: NFKD-normalized, combining marks stripped, every run of characters
 * outside [a-z0-9] collapsed to `-`, and leading/trailing `-` trimmed.
 */
export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function mapValue(field: FieldDef, value: unknown, mapItem: (item: unknown) => unknown): unknown {
  if (value === null) return null;
  if (field.list && Array.isArray(value)) return value.map(mapItem);
  return mapItem(value);
}

function storedItem(field: FieldDef, snapshot: SchemaSnapshot, item: unknown): unknown {
  if (field.type === "enum" && typeof item === "string") {
    const enumeration = snapshot.enumerations.find((e) => e.id === field.config?.enumerationId);
    return enumeration?.values.find((value) => value.apiId === item)?.id ?? item;
  }
  if (field.type === "component" && isComponentValue(item)) {
    const component = snapshot.models.find(
      (model) => model.kind === "component" && model.apiId === item.component,
    );
    if (!component) return item;
    return { component: component.id, data: toStored(component, snapshot, item.data) };
  }
  return item;
}

function apiItem(field: FieldDef, snapshot: SchemaSnapshot, item: unknown): unknown {
  if (field.type === "enum" && typeof item === "string") {
    const enumeration = snapshot.enumerations.find((e) => e.id === field.config?.enumerationId);
    return enumeration?.values.find((value) => value.id === item)?.apiId ?? item;
  }
  if (field.type === "component" && isComponentValue(item)) {
    const component = snapshot.models.find((model) => model.id === item.component);
    if (!component) return item;
    return { component: component.apiId, data: toApi(component, snapshot, item.data) };
  }
  return item;
}

export function isComponentValue(value: unknown): value is ComponentValue {
  return (
    typeof value === "object" &&
    value !== null &&
    "component" in value &&
    typeof value.component === "string" &&
    "data" in value &&
    typeof value.data === "object" &&
    value.data !== null
  );
}
