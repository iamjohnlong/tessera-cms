import { type ApiData, type EntryIssue } from "./entryData.js";
import type { ModelDef, SchemaSnapshot } from "./schemaTypes.js";
export type ValidationMode = "draft" | "publish";
export type ValidationResult = {
    ok: true;
} | {
    ok: false;
    errors: EntryIssue[];
};
/** Strings longer than this can't be indexed, so unique fields reject them. */
export declare const MAX_INDEXED_STRING_LENGTH = 1024;
/**
 * Validates API data (keyed by apiId) against a model. Draft mode checks the types and
 * validations of the fields present; publish mode also enforces `required` and conditional
 * `requiredWhen`. Fields their `showWhen` hides keep their values but aren't validated.
 * Component item ids, where given, must be well-formed and unique within the data.
 */
export declare function validateEntryData(model: ModelDef, snapshot: SchemaSnapshot, apiData: ApiData, options: {
    mode: ValidationMode;
}): ValidationResult;
/** Missing for `required`: absent, null, empty string or empty list. */
export declare function isMissingValue(value: unknown): boolean;
