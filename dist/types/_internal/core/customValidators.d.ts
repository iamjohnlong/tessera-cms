import { type ApiData } from "./entryData.js";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes.js";
/**
 * Custom validators (FS-07, docs/CUSTOM-VALIDATORS.md): which values of an entry they check,
 * and what their verdicts mean. The backend runs them in its sandbox (lib/sandbox.ts).
 */
/** A value a field's custom validators check. */
export interface CustomValidationTarget {
    /** The value's path in the entry, as validation errors name it (`blocks[2].title`). */
    path: string;
    field: FieldDef;
    /** The whole value of the field: a list field's validators get the list. */
    value: unknown;
}
/** Whether `model`, or a component it can hold, has a field with custom validators. */
export declare function usesCustomValidators(model: ModelDef, snapshot: SchemaSnapshot): boolean;
/**
 * The values of `data` (API data of `model`, keyed by apiId) that have custom validators to
 * pass, inside components too. Missing values (absent, null, "", []) are left to `required`, and
 * fields a `showWhen` hides aren't checked, as with the built-in validations.
 */
export declare function customValidationTargets(model: ModelDef, snapshot: SchemaSnapshot, data: ApiData, prefix?: string): CustomValidationTarget[];
/**
 * What a validator's verdict on the value at `path` says is wrong: `true` (or nothing) passes;
 * a string is the message; `false` fails with a generic one; a list of `{ path, message }`
 * names problems inside the value (`path` relative to it: `"[0]"`, `"title"`, or `""` for the
 * value itself). Anything else is the validator's own mistake, reported as `{ invalid }`.
 */
export declare function verdictIssues(verdict: unknown, path: string, validatorName: string): {
    path: string;
    message: string;
}[] | {
    invalid: string;
};
