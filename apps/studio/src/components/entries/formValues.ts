import type { FieldDef, FieldType, ModelDef, SchemaSnapshot } from "@tessera/core";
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
  | "json";

const WIDGETS: Record<FieldType, Widget> = {
  string: "text",
  slug: "text",
  email: "text",
  url: "text",
  color: "text",
  text: "textarea",
  markdown: "textarea",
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
 * A component value in the form: `key` tells blocks apart while they're reordered (it isn't
 * saved), `component` is the component's apiId and `data` holds its fields' form values.
 */
export interface BlockValue {
  key: string;
  component: string;
  data: FormValues;
}

export const isBlockValue = (value: unknown): value is BlockValue =>
  typeof value === "object" &&
  value !== null &&
  "key" in value &&
  "component" in value &&
  typeof value.component === "string" &&
  "data" in value &&
  typeof value.data === "object" &&
  value.data !== null;

export const blockValuesOf = (value: unknown): BlockValue[] =>
  Array.isArray(value) ? value.filter(isBlockValue) : isBlockValue(value) ? [value] : [];

export const componentByApiId = (snapshot: SchemaSnapshot, apiId: string) =>
  snapshot.models.find((model) => model.kind === "component" && model.apiId === apiId);

/** A block of `component` holding `data` (API data), as a form value. */
export function newBlock(
  snapshot: SchemaSnapshot,
  component: ModelDef,
  data: FormValues,
): BlockValue {
  return {
    key: crypto.randomUUID(),
    component: component.apiId,
    data: toFormValues(component, snapshot, data),
  };
}

/** The data a new block starts with: each field's initial value. */
export const initialData = (component: ModelDef): FormValues =>
  Object.fromEntries(
    component.fields
      .filter((field) => field.initialValue !== undefined)
      .map((field) => [field.apiId, field.initialValue]),
  );

function toFormValue(field: FieldDef, snapshot: SchemaSnapshot, value: unknown): unknown {
  switch (widgetOf(field)) {
    case "json":
      return value === null ? "" : JSON.stringify(value, null, 2);
    case "text":
    case "textarea":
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
          return component ? [newBlock(snapshot, component, data)] : [];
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
    // Remote fields are fetched, never stored.
    if (field.type === "remote") continue;
    const widget = widgetOf(field);
    if (widget === "json" && typeof value === "string") {
      if (!value.trim()) {
        data[field.apiId] = null;
        continue;
      }
      try {
        data[field.apiId] = JSON.parse(value);
      } catch {
        errors[path] = "Not valid JSON";
      }
    } else if ((widget === "text" || widget === "textarea") && value === "") {
      data[field.apiId] = null;
    } else if (widget === "component") {
      const blocks = blockValuesOf(value).map((block, index) => {
        const component = componentByApiId(snapshot, block.component);
        if (!component) return { component: block.component, data: {} };
        const result = toData(
          component,
          snapshot,
          block.data,
          field.list ? `${path}[${index}].` : `${path}.`,
        );
        if ("errors" in result) Object.assign(errors, result.errors);
        return { component: block.component, data: "data" in result ? result.data : {} };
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
