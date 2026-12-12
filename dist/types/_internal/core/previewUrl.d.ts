import type { ModelDef } from "./schemaTypes.js";
/**
 * Preview URL templates: where a frontend shows an entry, e.g.
 * `https://example.com/blog/{slug}?locale={locale}&preview={token}`. Placeholders are the
 * built-ins below or the apiId of one of the model's single scalar fields (text, numbers, dates,
 * booleans, enumerations); values are URL-encoded.
 */
export declare const PREVIEW_PLACEHOLDERS: {
    readonly id: "The entry's id";
    readonly locale: "The locale being edited";
    readonly stage: "The stage to show (DRAFT)";
    readonly token: "A preview token that can read drafts; pass it to the API";
    readonly model: "The model's apiId";
    readonly environment: "The environment's apiId";
};
export declare const PREVIEW_TEMPLATE_MAX_LENGTH = 2048;
/** The placeholder names in a template, in order of appearance. */
export declare function templatePlaceholders(template: string): string[];
/**
 * Why a template can't be used for this model, or null when it can: every placeholder is known
 * and filling them in gives an absolute http(s) URL.
 */
export declare function checkPreviewTemplate(template: string, model: ModelDef): string | null;
/** Fills in a template; missing values become empty strings. */
export declare function resolvePreviewUrl(template: string, values: Record<string, unknown>): string;
