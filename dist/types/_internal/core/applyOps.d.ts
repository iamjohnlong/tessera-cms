import type { SchemaOp } from "./ops.js";
import type { SchemaSnapshot } from "./schemaTypes.js";
export declare const MAX_FIELDS_PER_MODEL = 500;
export declare const MAX_FILTERABLE_FIELDS_PER_MODEL = 64;
export interface SchemaIssue {
    /** Index of the op that caused the issue; -1 when no single op is to blame. */
    opIndex: number;
    path: string;
    message: string;
}
export declare class SchemaError extends Error {
    readonly issues: SchemaIssue[];
    constructor(issues: SchemaIssue[]);
}
interface Deletion {
    opIndex: number;
    apiId: string;
}
export interface AppliedOps {
    next: SchemaSnapshot;
    /** Op-level issues (unknown ids, duplicate ids); invariants are not checked. */
    issues: SchemaIssue[];
    /** Last op that touched each model or enumeration, used to attribute invariant issues. */
    touchedBy: Map<string, number>;
    deletedModels: Map<string, Deletion>;
    deletedEnumerations: Map<string, Deletion>;
    deletedTaxonomies: Map<string, Deletion>;
}
/**
 * Applies schema ops to a snapshot and checks every schema invariant on the result.
 * Pure: returns a new snapshot, or throws a SchemaError listing all issues found.
 */
export declare function applyOps(snapshot: SchemaSnapshot, ops: readonly SchemaOp[]): SchemaSnapshot;
/** Applies ops without checking schema invariants. Intermediate states may be invalid. */
export declare function applyOpsUnchecked(snapshot: SchemaSnapshot, ops: readonly SchemaOp[]): AppliedOps;
/** Validates a whole snapshot. Issues carry opIndex -1 unless attributed to an op. */
export declare function checkInvariants(snapshot: SchemaSnapshot, touchedBy?: ReadonlyMap<string, number>, deletedModels?: ReadonlyMap<string, Deletion>, deletedEnumerations?: ReadonlyMap<string, Deletion>, deletedTaxonomies?: ReadonlyMap<string, Deletion>): SchemaIssue[];
/**
 * True when applying `op` to `before` can lose content: deletions, removed enum values, a
 * changed model kind, moving values between locales, or collapsing a list into a single value.
 * Deleting an owning reference field deletes its inverse fields with it; deleting an inverse
 * field leaves a one-way reference (inverse.ts).
 */
export declare function isDestructiveOp(op: SchemaOp, before: SchemaSnapshot): boolean;
export {};
