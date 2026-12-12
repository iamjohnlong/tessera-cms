import {
  type FieldDef,
  type FieldType,
  isInverseField,
  type ModelDef,
  newId,
  type SchemaSnapshot,
} from "@tessera-cms/core";
import { t } from "~/i18n";
import type { FormErrors } from "~/lib/form";

/** How a field is edited. Structured types without an editor of their own use raw JSON. */
export type Widget =
  | "text"
  | "textarea"
  | "number"
  | "switch"
  | "date"
  | "datetime"
  | "enum"
  | "reference"
  | "asset"
  | "richText"
  | "component"
  | "taxonomy"
  | "remote"
  | "externalReference"
  | "json"
  // Code fields (FT-19): the code editor (CodeField.tsx).
  | "code";

const WIDGETS: Record<FieldType, Widget> = {
  string: "text",
  slug: "text",
  email: "text",
  url: "text",
  color: "text",
  text: "textarea",
  markdown: "textarea",
  code: "code",
  int: "number",
  float: "number",
  boolean: "switch",
  date: "date",
  datetime: "datetime",
  enum: "enum",
  richText: "richText",
  json: "json",
  location: "json",
  reference: "reference",
  asset: "asset",
  component: "component",
  // Taxonomies: a term picker; values are term ids (components/taxonomies/TaxonomyField.tsx).
  taxonomy: "taxonomy",
  // Remote content (docs/REMOTE-CONTENT.md): a read-only card of the fetched data (never sent),
  // and a picker of records found by the source's search (components/remote/RemoteEntryFields.tsx).
  remote: "remote",
  externalReference: "externalReference",
};

/** These widgets edit lists themselves; other lists are edited as JSON. */
const LIST_WIDGETS: Partial<Record<FieldType, true>> = {
  enum: true,
  reference: true,
  asset: true,
  component: true,
  taxonomy: true,
  remote: true,
  externalReference: true,
};

export const widgetOf = (field: FieldDef): Widget =>
  field.list && !LIST_WIDGETS[field.type] ? "json" : WIDGETS[field.type];

export type FormValues = Record<string, unknown>;

/**
 * A component value in the form: `id` is the item's id, kept through every edit and saved (a
 * locale's translations of the item's inner fields hang on it, docs/LOCALIZATION.md);
 * `component` is the component's apiId and `data` holds its fields' form values.
 */
export interface BlockValue {
  id: string;
  component: string;
  data: FormValues;
}

export const isBlockValue = (value: unknown): value is BlockValue =>
  typeof value === "object" &&
  value !== null &&
  "id" in value &&
  typeof value.id === "string" &&
  "component" in value &&
  typeof value.component === "string" &&
  "data" in value &&
  typeof value.data === "object" &&
  value.data !== null;

export const blockValuesOf = (value: unknown): BlockValue[] =>
  Array.isArray(value) ? value.filter(isBlockValue) : isBlockValue(value) ? [value] : [];

export const componentByApiId = (snapshot: SchemaSnapshot, apiId: string) =>
  snapshot.models.find((model) => model.kind === "component" && model.apiId === apiId);

/**
 * A block of `component` holding `data` (API data), as a form value: the item `id` it has, or a
 * new one. Items nested in `data` keep the ids they have; use `renewBlock` for a copy.
 */
export function newBlock(
  snapshot: SchemaSnapshot,
  component: ModelDef,
  data: FormValues,
  id?: string,
): BlockValue {
  return {
    id: id ?? newId("cmp"),
    component: component.apiId,
    data: toFormValues(component, snapshot, data),
  };
}

/**
 * A copy of `block` under new item ids, its nested blocks' too: what duplicating a block and
 * inserting a preset add (ids are unique within an entry's value in one locale). Copies into
 * another locale keep their ids.
 */
export function renewBlock(block: BlockValue): BlockValue {
  const renew = (value: unknown): unknown =>
    Array.isArray(value) && value.every(isBlockValue)
      ? value.map(renewBlock)
      : isBlockValue(value)
        ? renewBlock(value)
        : value;
  return {
    ...block,
    id: newId("cmp"),
    data: Object.fromEntries(Object.entries(block.data).map(([key, value]) => [key, renew(value)])),
  };
}

/** The data a new block starts with: each field's initial value. */
export const initialData = (component: ModelDef): FormValues =>
  Object.fromEntries(
    component.fields
      .filter((field) => field.initialValue !== undefined)
      .map((field) => [field.apiId, field.initialValue]),
  );

/** One field's API value as its form value. */
export function toFormValue(field: FieldDef, snapshot: SchemaSnapshot, value: unknown): unknown {
  switch (widgetOf(field)) {
    case "json":
      return value === null ? "" : JSON.stringify(value, null, 2);
    case "text":
    case "textarea":
    case "code":
      return value ?? "";
    case "switch":
      return value ?? false;
    case "enum":
    case "reference":
    case "asset":
    case "taxonomy":
    case "externalReference":
      return value ?? (field.list ? [] : null);
    case "component": {
      const items = (Array.isArray(value) ? value : value === null ? [] : [value]).flatMap(
        (item: unknown) => {
          if (typeof item !== "object" || item === null || !("component" in item)) return [];
          const component =
            typeof item.component === "string"
              ? componentByApiId(snapshot, item.component)
              : undefined;
          const data =
            "data" in item && typeof item.data === "object" && item.data !== null
              ? Object.fromEntries(Object.entries(item.data))
              : {};
          const id = "id" in item && typeof item.id === "string" ? item.id : undefined;
          return component ? [newBlock(snapshot, component, data, id)] : [];
        },
      );
      return field.list ? items : (items[0] ?? null);
    }
    default:
      return value;
  }
}

/** API data → form values: JSON widgets hold their text, empty strings stand in for null. */
export function toFormValues(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  data: FormValues,
): FormValues {
  const values: FormValues = {};
  for (const field of model.fields) {
    // Two-way references: an inverse field isn't part of the entry's values; it has its own
    // editor, which saves the owning entries (InverseReferenceField).
    if (isInverseField(field)) continue;
    values[field.apiId] = toFormValue(field, snapshot, data[field.apiId] ?? null);
  }
  return values;
}

/**
 * Form values → API data, recursing into blocks. JSON that doesn't parse is reported under the
 * field's path (`blocks[2].meta`), the way the API reports validation errors.
 */
export function toData(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  values: FormValues,
  prefix = "",
): { data: FormValues } | { errors: FormErrors } {
  const data: FormValues = {};
  const errors: FormErrors = {};
  for (const field of model.fields) {
    const path = `${prefix}${field.apiId}`;
    const value = values[field.apiId];
    // Remote fields are fetched, never stored; nor are inverse fields (two-way references).
    if (field.type === "remote" || isInverseField(field)) continue;
    const widget = widgetOf(field);
    if (widget === "json" && typeof value === "string") {
      if (!value.trim()) {
        data[field.apiId] = null;
        continue;
      }
      try {
        data[field.apiId] = JSON.parse(value);
      } catch {
        errors[path] = t("formValues.notValidJson");
      }
    } else if ((widget === "text" || widget === "textarea" || widget === "code") && value === "") {
      data[field.apiId] = null;
    } else if (widget === "component") {
      const blocks = blockValuesOf(value).map((block, index) => {
        const component = componentByApiId(snapshot, block.component);
        if (!component) return { id: block.id, component: block.component, data: {} };
        const result = toData(
          component,
          snapshot,
          block.data,
          field.list ? `${path}[${index}].` : `${path}.`,
        );
        if ("errors" in result) Object.assign(errors, result.errors);
        return {
          id: block.id,
          component: block.component,
          data: "data" in result ? result.data : {},
        };
      });
      data[field.apiId] = field.list ? blocks : (blocks[0] ?? null);
    } else {
      data[field.apiId] = value;
    }
  }
  return Object.keys(errors).length > 0 ? { errors } : { data };
}

/** What a block shows when collapsed: its title field, else its first non-empty text field. */
export function blockSummary(component: ModelDef, data: FormValues): string {
  const titled = component.fields.find((field) => field.id === component.titleFieldId);
  const candidates = titled ? [titled, ...component.fields] : component.fields;
  for (const field of candidates) {
    const value = data[field.apiId];
    if (
      (widgetOf(field) === "text" || widgetOf(field) === "textarea") &&
      typeof value === "string" &&
      value.trim()
    ) {
      return value.trim().slice(0, 120);
    }
  }
  return "";
}
