import type { FieldType } from "./fieldTypes.js";
import type { FieldDef, SchemaSnapshot } from "./schemaTypes.js";
/**
 * Find and replace in entry values: plain text or a regular expression, in text-like fields and
 * in the text fields of components (recursively). Rich text is searched per run of adjacent
 * text nodes, and replaced inside single text nodes only, so the document's structure and marks
 * stay as they are; a match that spans nodes (part bold, part not) is listed but never replaced.
 * Every match has an occurrence number (its order within the field's value) that selects it for
 * replacing, and a path to show where it is.
 */
/** The field types find and replace looks into. */
export declare const FIND_REPLACE_TYPES: readonly FieldType[];
/** Whether find and replace looks into a field: a text-like field, or a component's text fields. */
export declare function canFindIn(field: FieldDef): boolean;
/** The longest pattern accepted. */
export declare const MAX_PATTERN_LENGTH = 200;
/** Characters of context shown on each side of a match. */
export declare const MATCH_CONTEXT = 40;
/** Values longer than this are skipped, so one huge value can't stall a search. */
export declare const MAX_VALUE_LENGTH = 200000;
/** Regular expression flags a search may use; `g` is always on. */
export declare const FIND_FLAGS: readonly ["i", "m", "s", "u"];
export interface FindQuery {
    find: string;
    replace: string;
    /** Whether `find` is a regular expression; `replace` may then use `$1`, `$<name>` and `$&`. */
    regex: boolean;
    /** Any of `FIND_FLAGS`; plain text uses only `i`. */
    flags: string;
}
/** A compiled query. */
export interface Matcher {
    pattern: RegExp;
    replace: string;
    regex: boolean;
}
/** A query that can't run: the message says why. */
export declare class FindQueryError extends Error {
}
export interface FindMatch {
    /** The match's place among the value's matches, in document order. */
    occurrence: number;
    /** Where in the value, by apiId: `title`, `tags[1]`, `seo.metaTitle`, `blocks[2].heading`. */
    path: string;
    text: string;
    replacement: string;
    /** Up to MATCH_CONTEXT characters before and after the match, in the same text. */
    before: string;
    after: string;
    /** In rich text, the match spans several text nodes (e.g. part of it is bold): not replaced. */
    crossesNodes?: true;
}
/** What identifies a match when replacing: it's replaced only if it's still there unchanged. */
export type MatchRef = Pick<FindMatch, "occurrence" | "text" | "before" | "after">;
/** Compiles a query, refusing patterns that are empty, too long, invalid or risky. */
export declare function createMatcher(query: FindQuery): Matcher;
/** The matches in a field's value (at most `limit`), in document order. */
export declare function findInValue(field: FieldDef, value: unknown, matcher: Matcher, options: {
    snapshot: SchemaSnapshot;
    limit?: number;
}): FindMatch[];
/**
 * The value with the `selected` matches replaced. A selected match is replaced only if it's
 * still in the value unchanged (same occurrence, text and context) and inside one text node;
 * the others count as skipped. Rich text keeps its nodes and marks, and components their
 * shape: only text changes.
 */
export declare function replaceInValue(field: FieldDef, value: unknown, matcher: Matcher, selected: readonly MatchRef[], snapshot: SchemaSnapshot): {
    value: unknown;
    replaced: number;
    skipped: number;
};
