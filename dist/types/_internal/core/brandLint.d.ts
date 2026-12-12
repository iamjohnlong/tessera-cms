import { type BrandKit } from "./brandKit.js";
import type { RichTextNode } from "./richText.js";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes.js";
/**
 * The Brand Kit's linter: deterministic checks of text against an environment's brand kit, for
 * one locale. It finds banned and non-preferred terms (whole words, any capitalization unless the
 * term says otherwise), long sentences, headings not in sentence case, exclamation marks, the
 * Oxford comma (either way) and US/UK spelling. Each issue has the offsets of the text it flags
 * and, when there's an obvious fix, the replacement. Code (Markdown code, rich text code marks
 * and code blocks) is never checked.
 */
export type BrandRule = "bannedTerm" | "preferredTerm" | "sentenceLength" | "headingCase" | "exclamation" | "oxfordComma" | "spelling";
export interface BrandIssue {
    rule: BrandRule;
    /** Banned terms are errors (they can block publishing); the rest are warnings. */
    severity: "error" | "warning";
    message: string;
    /** Where the flagged text is: offsets in the string, or in textblock `block` of rich text. */
    from: number;
    to: number;
    /** Rich text: the textblock (paragraph, heading, cell…) in document order, code blocks skipped. */
    block?: number;
    /** The flagged text. */
    text: string;
    /** What to put in its place, when there's an obvious fix. */
    suggestion?: string;
}
/** What applying a fix needs: the range, the text expected there and what replaces it. */
export type BrandFix = Pick<BrandIssue, "from" | "to" | "block" | "text" | "suggestion">;
/** An issue in an entry's field. */
export interface EntryBrandIssue extends BrandIssue {
    /** The value's apiId path: `title`, `tags[1]`, `seo.metaTitle`, `blocks[2].heading`. */
    path: string;
    /** The top-level field's apiId. */
    field: string;
    /** The field's type: string, text, markdown or richText. */
    fieldType: FieldDef["type"];
}
export interface BrandLintOptions {
    /** The whole text is a heading (a rich text heading). */
    heading?: boolean;
    /** Markdown: `#` lines are headings, and code is skipped. */
    markdown?: boolean;
}
export interface BrandLinter {
    /** Whether the kit checks nothing for this locale. */
    readonly empty: boolean;
    /** Banned terms only, for the publish check. */
    readonly bannedOnly: BrandLinter;
    text(text: string, options?: BrandLintOptions): BrandIssue[];
    richText(document: unknown): BrandIssue[];
}
/** Creates the linter for `kit` as it applies to `locale`; compile once, lint often. */
export declare function createBrandLinter(kit: BrandKit, locale: string): BrandLinter;
/** The text of one textblock, as `textblocks` describes it. */
export declare function blockText(block: RichTextNode): string;
/** One text value an entry holds: a string or a rich text document, and where it is. */
export interface EntryText {
    /** The value's apiId path: `title`, `tags[1]`, `seo.metaTitle`, `blocks[2].heading`. */
    path: string;
    /** The top-level field's apiId. */
    field: string;
    fieldType: FieldDef["type"];
    /** The field's display name, with the component's for nested fields (`SEO › Meta title`). */
    label: string;
    value: unknown;
}
/**
 * The text values of an entry's text fields (string, text, Markdown, rich text, their lists,
 * and the text fields of components, recursively), in field order. `data` is keyed by apiId,
 * with components as `{ component: <apiId>, data }`, as the API and the Studio's form hold it.
 */
export declare function entryTexts(model: ModelDef, snapshot: SchemaSnapshot, data: Record<string, unknown>): EntryText[];
/** Lints an entry's text values (see `entryTexts`). */
export declare function lintEntry(model: ModelDef, snapshot: SchemaSnapshot, data: Record<string, unknown>, linter: BrandLinter): EntryBrandIssue[];
/**
 * A value's text as one string: the string itself, or rich text's textblocks one per line. What
 * "Check with AI" reviews; `findBrandText` finds its quotes again.
 */
export declare function plainBrandText(value: unknown): string;
/** Where `quote` is in a string or rich text value, as an issue's range; null when it isn't. */
export declare function findBrandText(value: unknown, quote: string): Pick<BrandIssue, "from" | "to" | "block" | "text"> | null;
/**
 * `value` (a string or a rich text document) with `issue`'s suggestion applied; null when the
 * issue has no suggestion, the text has changed since it was found, or (in rich text) the text
 * spans differently formatted pieces.
 */
export declare function applyBrandFix(value: unknown, issue: BrandFix): unknown | null;
/**
 * Applies an entry issue's suggestion: the top-level field's apiId and its new value, with only
 * the path to the fixed text copied; null when it can't be applied (see `applyBrandFix`).
 */
export declare function applyEntryBrandFix(data: Record<string, unknown>, issue: BrandFix & {
    path: string;
}): {
    apiId: string;
    value: unknown;
} | null;
