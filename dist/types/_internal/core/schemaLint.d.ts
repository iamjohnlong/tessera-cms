import type { SchemaOp } from "./ops.js";
import type { SchemaSnapshot } from "./schemaTypes.js";
/**
 * Schema linting (MOD-17): advice about a schema that `applyOps` accepts but that will likely
 * cause trouble: slow filters, confusing uniqueness, dead definitions, fields editors can't fill.
 * Pure; findings can carry ops that fix them, to propose as a draft changeset.
 */
export type SchemaLintSeverity = "error" | "warning" | "info";
export declare const SCHEMA_LINT_RULES: {
    readonly "missing-title": {
        readonly severity: "warning";
        readonly title: "Model without a title field";
    };
    readonly "deep-nesting": {
        readonly severity: "warning";
        readonly title: "Deeply nested components";
    };
    readonly "filterable-candidate": {
        readonly severity: "info";
        readonly title: "Field likely filtered but not filterable";
    };
    readonly "unique-semantics": {
        readonly severity: "warning";
        readonly title: "Unique field that isn't an identifier";
    };
    readonly "localized-unique": {
        readonly severity: "warning";
        readonly title: "Localized unique field";
    };
    readonly "unused-component": {
        readonly severity: "warning";
        readonly title: "Unused component";
    };
    readonly "unused-enumeration": {
        readonly severity: "warning";
        readonly title: "Unused enumeration";
    };
    readonly "unused-taxonomy": {
        readonly severity: "warning";
        readonly title: "Unused taxonomy";
    };
    readonly "one-way-reference": {
        readonly severity: "info";
        readonly title: "Reference without a way back";
    };
    readonly "wide-model": {
        readonly severity: "warning";
        readonly title: "Very wide model";
    };
    readonly naming: {
        readonly severity: "warning";
        readonly title: "Inconsistent apiId casing";
    };
    readonly "rich-text-embeds": {
        readonly severity: "info";
        readonly title: "Rich text without embeds";
    };
    readonly "required-without-initial": {
        readonly severity: "info";
        readonly title: "Required fields without initial values";
    };
    readonly "required-not-editable": {
        readonly severity: "error";
        readonly title: "Required field editors can't fill";
    };
    readonly "condition-not-editable": {
        readonly severity: "warning";
        readonly title: "Condition on a field editors can't set";
    };
    readonly "condition-redundant": {
        readonly severity: "info";
        readonly title: "Required-when on an always required field";
    };
    readonly "localized-inner-ignored": {
        readonly severity: "info";
        readonly title: "Localized fields inside a localized component field";
    };
    readonly "localized-component-without-text": {
        readonly severity: "info";
        readonly title: "Localized component field without text";
    };
    readonly "deprecated-in-use": {
        readonly severity: "warning";
        readonly title: "Deprecated field still in use";
    };
    readonly "slug-path-in-hierarchy": {
        readonly severity: "warning";
        readonly title: "Path slug in a hierarchical model";
    };
};
export type SchemaLintRule = keyof typeof SCHEMA_LINT_RULES;
export interface SchemaLintFinding {
    rule: SchemaLintRule;
    severity: SchemaLintSeverity;
    /** What's wrong, naming the elements by apiId. */
    message: string;
    /** How to fix it by hand. */
    hint: string;
    /** Where: `Post`, `Post.slug`, `Category`. */
    target: string;
    modelId?: string;
    fieldId?: string;
    enumerationId?: string;
    taxonomyId?: string;
    /** Ops that fix it, valid against the linted schema; propose them as a draft changeset. */
    fix?: {
        title: string;
        ops: SchemaOp[];
    };
}
export interface SchemaLintOptions {
    /** Entries per model id, counted up to any cap; models without a count are treated as unknown. */
    entryCounts?: Readonly<Record<string, number>>;
}
/** Fields wider than this are hard to edit and to query. */
export declare const WIDE_MODEL_FIELDS = 60;
/** Component levels below a model before nesting is flagged. */
export declare const MAX_COMPONENT_DEPTH = 3;
/** Entries above which unindexed filter candidates are worth indexing. */
export declare const LARGE_MODEL_ENTRIES = 500;
/** Every finding for `snapshot`: errors first, then warnings, then advice. */
export declare function lintSchema(snapshot: SchemaSnapshot, options?: SchemaLintOptions): SchemaLintFinding[];
/** Counts per severity, for summaries. */
export declare function lintSummary(findings: readonly SchemaLintFinding[]): Record<SchemaLintSeverity, number>;
