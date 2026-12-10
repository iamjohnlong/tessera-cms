import { colorInput } from "./colors";
import { fieldConditionStates } from "./conditions";
import { type ApiData, type EntryIssue, type EntryIssueCode, isComponentValue } from "./entryData";
import { jsonSchemaIssues } from "./jsonSchema";
import { ITEM_ID_PATTERN } from "./localizedData";
import { isExternalReferenceValue } from "./remote";
import { parseRichText, richTextComponents, richTextEmbedKinds } from "./richText";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";

export type ValidationMode = "draft" | "publish";

export type ValidationResult = { ok: true } | { ok: false; errors: EntryIssue[] };

/** Strings longer than this can't be indexed, so unique fields reject them. */
export const MAX_INDEXED_STRING_LENGTH = 1024;

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Slug templates (FT-04) may make paths: slugs joined by `/`. */
const SLUG_PATH_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates API data (keyed by apiId) against a model. Draft mode checks the types and
 * validations of the fields present; publish mode also enforces `required` and conditional
 * `requiredWhen`. Fields their `showWhen` hides keep their values but aren't validated.
 * Component item ids, where given, must be well-formed and unique within the data.
 */
export function validateEntryData(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  apiData: ApiData,
  options: { mode: ValidationMode },
): ValidationResult {
  const errors: EntryIssue[] = [];
  validateObject(model, snapshot, apiData, "", options.mode, errors, new Set());
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

/** Missing for `required`: absent, null, empty string or empty list. */
export function isMissingValue(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
}

function validateObject(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  data: ApiData,
  prefix: string,
  mode: ValidationMode,
  errors: EntryIssue[],
  /** Item ids seen so far in the entry. */
  ids: Set<string>,
): void {
  const push = (path: string, code: EntryIssueCode, message: string) =>
    errors.push({ path, code, message });
  const known = new Set(model.fields.map((field) => field.apiId));

  for (const key of Object.keys(data)) {
    if (!known.has(key)) {
      push(`${prefix}${key}`, "unknownField", `"${model.apiId}" has no field "${key}"`);
    }
  }

  // Conditional fields (conditions.ts): `requiredWhen` adds required; fields `showWhen` hides keep
  // their values unvalidated, except that they must still have the field's shape (types, enum
  // values, components), so stored data stays readable.
  const states = fieldConditionStates(model, data);
  const start = errors.length;
  const hidden: string[] = [];
  for (const field of model.fields) {
    const path = `${prefix}${field.apiId}`;
    const value = data[field.apiId];
    const state = states[field.apiId];
    if (state && !state.visible) hidden.push(path);
    if (mode === "publish" && (state?.required ?? field.required) && isMissingValue(value)) {
      push(path, "required", `${field.displayName} is required`);
      continue;
    }
    if (value === undefined || value === null) continue;

    if (!field.list) {
      validateItem(field, snapshot, value, path, mode, errors, ids);
      continue;
    }
    if (!Array.isArray(value)) {
      push(path, "type", `${field.displayName} must be a list`);
      continue;
    }
    const { minItems, maxItems } = field.validations ?? {};
    if (minItems !== undefined && value.length < minItems) {
      push(path, "minItems", `${field.displayName} needs at least ${minItems} items`);
    }
    if (maxItems !== undefined && value.length > maxItems) {
      push(path, "maxItems", `${field.displayName} allows at most ${maxItems} items`);
    }
    value.forEach((item, index) => {
      validateItem(field, snapshot, item, `${path}[${index}]`, mode, errors, ids);
    });
  }
  if (hidden.length === 0) return;
  const kept = errors.filter(
    (error, index) =>
      index < start ||
      SHAPE_CODES[error.code] ||
      !hidden.some(
        (path) =>
          error.path === path ||
          error.path.startsWith(`${path}.`) ||
          error.path.startsWith(`${path}[`),
      ),
  );
  errors.splice(0, errors.length, ...kept);
}

/** Errors about a value's shape, which even a hidden conditional field's value must pass. */
const SHAPE_CODES: Partial<Record<EntryIssueCode, true>> = {
  type: true,
  enumValue: true,
  componentType: true,
  unknownField: true,
  duplicateId: true,
};

function validateItem(
  field: FieldDef,
  snapshot: SchemaSnapshot,
  value: unknown,
  path: string,
  mode: ValidationMode,
  errors: EntryIssue[],
  ids: Set<string>,
) {
  const push = (code: EntryIssueCode, message: string): void => {
    errors.push({ path, code, message });
  };
  const name = field.displayName;
  const validations = field.validations ?? {};

  switch (field.type) {
    case "string":
    case "text":
    case "markdown":
    case "code":
    case "slug":
    case "email":
    case "url":
    case "color":
    case "date":
    case "datetime": {
      // Colors: a color object as the APIs read it counts as its hex (colors.ts).
      const text = field.type === "color" ? colorInput(value) : value;
      if (typeof text !== "string") return push("type", `${name} must be text`);
      const formatError = stringFormatError(field, text);
      if (formatError) return push("type", `${name} ${formatError}`);
      const length = [...text].length;
      if (validations.minLength !== undefined && length < validations.minLength) {
        push("minLength", `${name} must be at least ${validations.minLength} characters`);
      }
      if (validations.maxLength !== undefined && length > validations.maxLength) {
        push("maxLength", `${name} must be at most ${validations.maxLength} characters`);
      } else if (field.unique && text.length > MAX_INDEXED_STRING_LENGTH) {
        push("maxLength", `${name} must be at most ${MAX_INDEXED_STRING_LENGTH} characters`);
      }
      if (validations.pattern) {
        const { regex, flags, message } = validations.pattern;
        if (!new RegExp(regex, flags).test(text)) {
          push("pattern", message ?? `${name} doesn't match the required pattern`);
        }
      }
      return;
    }
    case "int":
    case "float": {
      const valid =
        typeof value === "number" &&
        Number.isFinite(value) &&
        (field.type === "float" || Number.isInteger(value));
      if (!valid) {
        return push("type", `${name} must be ${field.type === "int" ? "an integer" : "a number"}`);
      }
      if (validations.min !== undefined && value < validations.min) {
        push("min", `${name} must be at least ${validations.min}`);
      }
      if (validations.max !== undefined && value > validations.max) {
        push("max", `${name} must be at most ${validations.max}`);
      }
      return;
    }
    case "boolean":
      if (typeof value !== "boolean") push("type", `${name} must be true or false`);
      return;
    // JSON fields: any value, or one matching the field's JSON Schema (jsonSchema.ts).
    case "json":
      if (field.config?.jsonSchema !== undefined) {
        errors.push(...jsonSchemaIssues(field.config.jsonSchema, value, path, name));
      }
      return;
    case "location": {
      const valid =
        typeof value === "object" &&
        value !== null &&
        "lat" in value &&
        "lng" in value &&
        typeof value.lat === "number" &&
        typeof value.lng === "number" &&
        Math.abs(value.lat) <= 90 &&
        Math.abs(value.lng) <= 180;
      if (!valid) push("type", `${name} must be {lat: -90..90, lng: -180..180}`);
      return;
    }
    case "enum": {
      const enumeration = snapshot.enumerations.find((e) => e.id === field.config?.enumerationId);
      if (typeof value !== "string" || !enumeration?.values.some((v) => v.apiId === value)) {
        push(
          "enumValue",
          `${name} must be one of: ${enumeration?.values.map((v) => v.apiId).join(", ")}`,
        );
      }
      return;
    }
    case "reference":
      if (typeof value !== "string" || value.length === 0)
        push("type", `${name} must be an entry id`);
      return;
    case "asset":
      if (typeof value !== "string" || value.length === 0)
        push("type", `${name} must be an asset id`);
      return;
    // Taxonomies: a term id; which terms are allowed is checked against the terms (taxonomy.ts).
    case "taxonomy":
      if (typeof value !== "string" || value.length === 0)
        push("type", `${name} must be a taxonomy term id`);
      return;
    // Remote content (docs/REMOTE-CONTENT.md): a remote field is fetched, never stored; an
    // external reference is checked for its shape only (the source isn't called on save).
    case "remote":
      push("type", `${name} is fetched from its remote source and can't be set`);
      return;
    case "externalReference":
      if (
        !isExternalReferenceValue(value) ||
        value.source !== field.config?.remoteSourceId ||
        value.type !== field.config?.remoteType
      ) {
        push(
          "type",
          `${name} must be {source: "${field.config?.remoteSourceId}", type: "${field.config?.remoteType}", id, label?}`,
        );
      }
      return;
    case "richText": {
      const parsed = parseRichText(value, richTextEmbedKinds(field));
      if ("problem" in parsed) return push("type", `${name} ${parsed.problem}`);
      // Embedded component items (docs/RICH-TEXT.md): checked like a component field's items,
      // at `<path>.components[<n>]`, n counting the document's component embeds in order.
      richTextComponents(parsed.document).forEach((item, index) => {
        validateComponentItem(
          field,
          snapshot,
          item,
          `${path}.components[${index}]`,
          mode,
          errors,
          ids,
        );
      });
      return;
    }
    case "component": {
      if (!isComponentValue(value)) {
        return push("type", `${name} must be {id?, component, data}`);
      }
      validateComponentItem(field, snapshot, value, path, mode, errors, ids);
      return;
    }
  }
}

/** A component item's id, its component (one the field allows) and its data. */
function validateComponentItem(
  field: FieldDef,
  snapshot: SchemaSnapshot,
  value: { id?: unknown; component: string; data: Record<string, unknown> },
  path: string,
  mode: ValidationMode,
  errors: EntryIssue[],
  ids: Set<string>,
): void {
  const push = (code: EntryIssueCode, message: string): void => {
    errors.push({ path, code, message });
  };
  const name = field.displayName;
  const id: unknown = value.id;
  if (id !== undefined) {
    if (typeof id !== "string" || !ITEM_ID_PATTERN.test(id)) {
      push("type", `${name} item ids must be 1-64 letters, digits, "_" or "-"`);
    } else if (ids.has(id)) {
      push("duplicateId", `${name} item id "${id}" is used twice in the entry`);
    } else {
      ids.add(id);
    }
  }
  const allowed = field.config?.allowedComponentIds ?? [];
  const component = snapshot.models.find(
    (model) =>
      model.kind === "component" && model.apiId === value.component && allowed.includes(model.id),
  );
  if (!component) {
    push("componentType", `${name} doesn't allow component "${value.component}"`);
    return;
  }
  validateObject(component, snapshot, value.data, `${path}.`, mode, errors, ids);
}

function stringFormatError(field: FieldDef, value: string): string | undefined {
  switch (field.type) {
    case "slug":
      if (field.config?.slugTemplate !== undefined) {
        return SLUG_PATH_PATTERN.test(value)
          ? undefined
          : "must be lowercase words joined by single dashes, with / between path segments";
      }
      return SLUG_PATTERN.test(value)
        ? undefined
        : "must be lowercase words joined by single dashes";
    case "email":
      return EMAIL_PATTERN.test(value) ? undefined : "must be an email address";
    case "url":
      try {
        const { protocol } = new URL(value);
        return protocol === "http:" || protocol === "https:" ? undefined : "must be an http(s) URL";
      } catch {
        return "must be an http(s) URL";
      }
    case "color":
      return COLOR_PATTERN.test(value) ? undefined : "must be a hex color like #1e293b";
    case "date":
      return DATE_PATTERN.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
        ? undefined
        : "must be a date like 2026-12-05";
    case "datetime":
      return value.endsWith("Z") && Number.isFinite(Date.parse(value))
        ? undefined
        : "must be an ISO-8601 UTC date-time ending in Z";
    default:
      return undefined;
  }
}
