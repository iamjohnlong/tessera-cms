import { type ApiData, type EntryIssue, type EntryIssueCode, isComponentValue } from "./entryData";
import { parseRichText } from "./richText";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";

export type ValidationMode = "draft" | "publish";

export type ValidationResult = { ok: true } | { ok: false; errors: EntryIssue[] };

/** Strings longer than this can't be indexed, so unique fields reject them. */
export const MAX_INDEXED_STRING_LENGTH = 1024;

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates API data (keyed by apiId) against a model. Draft mode checks the types and
 * validations of the fields present; publish mode also enforces `required`.
 */
export function validateEntryData(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  apiData: ApiData,
  options: { mode: ValidationMode },
): ValidationResult {
  const errors: EntryIssue[] = [];
  validateObject(model, snapshot, apiData, "", options.mode, errors);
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
): void {
  const push = (path: string, code: EntryIssueCode, message: string) =>
    errors.push({ path, code, message });
  const known = new Set(model.fields.map((field) => field.apiId));

  for (const key of Object.keys(data)) {
    if (!known.has(key)) {
      push(`${prefix}${key}`, "unknownField", `"${model.apiId}" has no field "${key}"`);
    }
  }

  for (const field of model.fields) {
    const path = `${prefix}${field.apiId}`;
    const value = data[field.apiId];
    if (mode === "publish" && field.required && isMissingValue(value)) {
      push(path, "required", `${field.displayName} is required`);
      continue;
    }
    if (value === undefined || value === null) continue;

    if (!field.list) {
      validateItem(field, snapshot, value, path, mode, errors);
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
      validateItem(field, snapshot, item, `${path}[${index}]`, mode, errors);
    });
  }
}

function validateItem(
  field: FieldDef,
  snapshot: SchemaSnapshot,
  value: unknown,
  path: string,
  mode: ValidationMode,
  errors: EntryIssue[],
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
    case "slug":
    case "email":
    case "url":
    case "color":
    case "date":
    case "datetime": {
      if (typeof value !== "string") return push("type", `${name} must be text`);
      const formatError = stringFormatError(field.type, value);
      if (formatError) return push("type", `${name} ${formatError}`);
      const length = [...value].length;
      if (validations.minLength !== undefined && length < validations.minLength) {
        push("minLength", `${name} must be at least ${validations.minLength} characters`);
      }
      if (validations.maxLength !== undefined && length > validations.maxLength) {
        push("maxLength", `${name} must be at most ${validations.maxLength} characters`);
      } else if (field.unique && value.length > MAX_INDEXED_STRING_LENGTH) {
        push("maxLength", `${name} must be at most ${MAX_INDEXED_STRING_LENGTH} characters`);
      }
      if (validations.pattern) {
        const { regex, flags, message } = validations.pattern;
        if (!new RegExp(regex, flags).test(value)) {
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
    case "json":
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
    case "richText": {
      const embeds = (field.config?.allowedModelIds?.length ?? 0) > 0;
      const parsed = parseRichText(value, { embeds });
      if ("problem" in parsed) push("type", `${name} ${parsed.problem}`);
      return;
    }
    case "component": {
      if (!isComponentValue(value)) {
        return push("type", `${name} must be {component, data}`);
      }
      const allowed = field.config?.allowedComponentIds ?? [];
      const component = snapshot.models.find(
        (model) =>
          model.kind === "component" &&
          model.apiId === value.component &&
          allowed.includes(model.id),
      );
      if (!component) {
        return push("componentType", `${name} doesn't allow component "${value.component}"`);
      }
      validateObject(component, snapshot, value.data, `${path}.`, mode, errors);
      return;
    }
  }
}

function stringFormatError(type: FieldDef["type"], value: string): string | undefined {
  switch (type) {
    case "slug":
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
