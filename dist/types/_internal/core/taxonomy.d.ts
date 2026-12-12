import type { EntryIssue } from "./entryData.js";
import type { FieldDef } from "./schemaTypes.js";
/**
 * Taxonomies (MOD-07, docs/TAXONOMIES.md). A taxonomy field stores term ids (`trm_…`); terms are
 * data, so the checks here take what the caller knows about the terms a value names.
 */
/** What validation and indexing need to know about one term. */
export interface TaxonomyTermInfo {
    id: string;
    taxonomyId: string;
    apiId: string;
    /** Ancestor term ids, root first. */
    ancestorIds: string[];
    hasChildren: boolean;
}
export type TermLookup = ReadonlyMap<string, TaxonomyTermInfo>;
/**
 * `fieldIndex` values of a taxonomy field beyond the term ids: `@<id>` for each term and each of
 * its ancestors, so `_descendants_of: X` (X and everything below it) is one indexed equality.
 */
export declare const TERM_WITHIN_PREFIX = "@";
/** The term ids a taxonomy value holds (one, or a list's items). */
export declare function taxonomyTermIds(field: FieldDef, value: unknown): string[];
/**
 * Issues with the terms a taxonomy value names: each must be a term of the field's taxonomy,
 * a leaf when the field takes leaves only, and inside the field's subtree when it has one (the
 * subtree's root term included).
 */
export declare function checkTaxonomyValue(field: FieldDef, value: unknown, terms: TermLookup): EntryIssue[];
/** The `@` index values of a taxonomy value's terms: each term and each of its ancestors. */
export declare function taxonomyWithinValues(termIds: readonly string[], terms: TermLookup): string[];
