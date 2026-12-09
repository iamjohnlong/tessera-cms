import type { EntryIssue } from "./entryData";
import type { FieldDef } from "./schemaTypes";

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
export const TERM_WITHIN_PREFIX = "@";

/** The term ids a taxonomy value holds (one, or a list's items). */
export function taxonomyTermIds(field: FieldDef, value: unknown): string[] {
  const items = field.list && Array.isArray(value) ? value : [value];
  return items.filter((item): item is string => typeof item === "string" && item !== "");
}

/**
 * Issues with the terms a taxonomy value names: each must be a term of the field's taxonomy,
 * a leaf when the field takes leaves only, and inside the field's subtree when it has one (the
 * subtree's root term included).
 */
export function checkTaxonomyValue(
  field: FieldDef,
  value: unknown,
  terms: TermLookup,
): EntryIssue[] {
  if (field.type !== "taxonomy" || value === undefined || value === null) return [];
  const { taxonomyId, leafOnly, rootTermId } = field.config ?? {};
  const issues: EntryIssue[] = [];
  const items = field.list && Array.isArray(value) ? value : [value];
  items.forEach((item, index) => {
    const path = field.list ? `${field.apiId}[${index}]` : field.apiId;
    const term = typeof item === "string" ? terms.get(item) : undefined;
    if (!term || term.taxonomyId !== taxonomyId) {
      issues.push({
        path,
        code: "taxonomyTerm",
        message: `${field.displayName} must be a term of its taxonomy`,
      });
    } else if (leafOnly && term.hasChildren) {
      issues.push({
        path,
        code: "taxonomyTerm",
        message: `${field.displayName} takes only terms without children ("${term.apiId}" has some)`,
      });
    } else if (rootTermId && term.id !== rootTermId && !term.ancestorIds.includes(rootTermId)) {
      issues.push({
        path,
        code: "taxonomyTerm",
        message: `${field.displayName} takes only terms inside its subtree`,
      });
    }
  });
  return issues;
}

/** The `@` index values of a taxonomy value's terms: each term and each of its ancestors. */
export function taxonomyWithinValues(termIds: readonly string[], terms: TermLookup): string[] {
  const within = new Set<string>();
  for (const id of termIds) {
    within.add(`${TERM_WITHIN_PREFIX}${id}`);
    for (const ancestor of terms.get(id)?.ancestorIds ?? []) {
      within.add(`${TERM_WITHIN_PREFIX}${ancestor}`);
    }
  }
  return [...within];
}
