import { colorInput } from "./colors";
import { isInverseField } from "./inverse";
import { mapRichTextComponents } from "./richText";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";

/** Entry data as stored: keyed by stable field id. Enum values are value ids. */
export type StoredData = Record<string, unknown>;
/** Entry data at the API boundary: keyed by field apiId. Enum values are value apiIds. */
export type ApiData = Record<string, unknown>;

/**
 * A component value (an "item"). Stored: `component` is the component model id and `data` is
 * StoredData. At the API: `component` is the component apiId and `data` is ApiData. `id` is the
 * item's stable id (`cmp_…`), unique within the entry: optional on input, always stored
 * (docs/LOCALIZATION.md). Nested Convex keys can't start with `_`, so neither form uses
 * `__typename`.
 */
export interface ComponentValue {
  id?: string;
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
  // Taxonomy fields: a term that isn't in the field's taxonomy, leaf set or subtree (taxonomy.ts).
  | "taxonomyTerm"
  // Component items: two items of one entry with the same id (docs/LOCALIZATION.md).
  | "duplicateId"
  // JSON fields: the value breaks the field's JSON Schema (jsonSchema.ts).
  | "jsonSchema"
  // Asset fields: the file breaks the field's size or dimension rules (assetRules.ts).
  | "assetRule"
  // Two-way references: the entry already has the one entry its single inverse field takes.
  | "cardinality"
  // Custom validators (FS-07): the value failed one, or the validator itself failed.
  | "custom";

/**
 * Converts API data to stored data. Unknown keys are dropped; validate before converting.
 * Inverse fields (inverse.ts) store nothing, so their values are dropped too.
 */
export function toStored(model: ModelDef, snapshot: SchemaSnapshot, apiData: ApiData): StoredData {
  const stored: StoredData = {};
  for (const field of model.fields) {
    if (!(field.apiId in apiData) || isInverseField(field)) continue;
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
    if (!(field.id in storedData) || isInverseField(field)) continue;
    const value = storedData[field.id];
    if (value === undefined) continue;
    api[field.apiId] = mapValue(field, value, (item) => apiItem(field, snapshot, item));
  }
  return api;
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
    return {
      ...(item.id === undefined ? {} : { id: item.id }),
      component: component.id,
      data: toStored(component, snapshot, item.data),
    };
  }
  // Rich text: embedded component items convert like a component field's (richText.ts).
  if (field.type === "richText") {
    return mapRichTextComponents(item, (embedded) => {
      const component = snapshot.models.find(
        (model) => model.kind === "component" && model.apiId === embedded.component,
      );
      return component
        ? {
            ...embedded,
            component: component.id,
            data: toStored(component, snapshot, embedded.data),
          }
        : embedded;
    });
  }
  // Colors (colors.ts): a color object as the APIs read it is written as its hex.
  if (field.type === "color") return colorInput(item);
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
    return {
      ...(item.id === undefined ? {} : { id: item.id }),
      component: component.apiId,
      data: toApi(component, snapshot, item.data),
    };
  }
  if (field.type === "richText") {
    return mapRichTextComponents(item, (embedded) => {
      const component = snapshot.models.find((model) => model.id === embedded.component);
      return component
        ? {
            ...embedded,
            component: component.apiId,
            data: toApi(component, snapshot, embedded.data),
          }
        : embedded;
    });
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
