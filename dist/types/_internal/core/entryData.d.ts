import type { ModelDef, SchemaSnapshot } from "./schemaTypes.js";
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
export type EntryIssueCode = "required" | "type" | "minLength" | "maxLength" | "pattern" | "min" | "max" | "minItems" | "maxItems" | "enumValue" | "unknownField" | "componentType" | "taxonomyTerm" | "duplicateId" | "jsonSchema" | "assetRule" | "cardinality" | "custom";
/**
 * Converts API data to stored data. Unknown keys are dropped; validate before converting.
 * Inverse fields (inverse.ts) store nothing, so their values are dropped too.
 */
export declare function toStored(model: ModelDef, snapshot: SchemaSnapshot, apiData: ApiData): StoredData;
/** Converts stored data to API data. Values of fields no longer in the model are dropped. */
export declare function toApi(model: ModelDef, snapshot: SchemaSnapshot, storedData: StoredData): ApiData;
/**
 * Lowercase URL slug: NFKD-normalized, combining marks stripped, every run of characters
 * outside [a-z0-9] collapsed to `-`, and leading/trailing `-` trimmed.
 */
export declare function slugify(text: string): string;
export declare function isComponentValue(value: unknown): value is ComponentValue;
