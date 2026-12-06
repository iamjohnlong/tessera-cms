import { INDEXABLE_TYPES } from "./fieldTypes";
import type { ModelDef } from "./schemaTypes";

/**
 * Preview URL templates: where a frontend shows an entry, e.g.
 * `https://example.com/blog/{slug}?locale={locale}&preview={token}`. Placeholders are the
 * built-ins below or the apiId of one of the model's single scalar fields (text, numbers, dates,
 * booleans, enumerations); values are URL-encoded.
 */
export const PREVIEW_PLACEHOLDERS = {
  id: "The entry's id",
  locale: "The locale being edited",
  stage: "The stage to show (DRAFT)",
  token: "A preview token that can read drafts; pass it to the API",
  model: "The model's apiId",
  environment: "The environment's apiId",
} as const;

export const PREVIEW_TEMPLATE_MAX_LENGTH = 2048;

const PLACEHOLDER = /\{([^{}]*)\}/g;

/** The placeholder names in a template, in order of appearance. */
export function templatePlaceholders(template: string): string[] {
  return Array.from(template.matchAll(PLACEHOLDER), (match) => match[1] ?? "");
}

/**
 * Why a template can't be used for this model, or null when it can: every placeholder is known
 * and filling them in gives an absolute http(s) URL.
 */
export function checkPreviewTemplate(template: string, model: ModelDef): string | null {
  if (!template.trim()) return "Enter a URL";
  if (template.length > PREVIEW_TEMPLATE_MAX_LENGTH) {
    return `Keep the URL under ${PREVIEW_TEMPLATE_MAX_LENGTH} characters`;
  }
  for (const name of templatePlaceholders(template)) {
    if (name in PREVIEW_PLACEHOLDERS) continue;
    const field = model.fields.find((candidate) => candidate.apiId === name);
    if (!field) return `{${name}} isn't a field of ${model.displayName} or a built-in placeholder`;
    if (field.list || !INDEXABLE_TYPES[field.type]) {
      return `{${name}} can't be used: only single text, number, date, boolean and enumeration fields fit in a URL`;
    }
  }
  let url: URL;
  try {
    url = new URL(template.replace(PLACEHOLDER, "x"));
  } catch {
    return "Enter an absolute URL, like https://example.com/{slug}";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "Use an http or https URL";
  return null;
}

/** Fills in a template; missing values become empty strings. */
export function resolvePreviewUrl(template: string, values: Record<string, unknown>): string {
  return template.replace(PLACEHOLDER, (_, name: string) => {
    const value = values[name];
    return value === undefined || value === null ? "" : encodeURIComponent(String(value));
  });
}
