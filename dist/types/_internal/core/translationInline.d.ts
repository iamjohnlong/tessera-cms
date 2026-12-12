import type { RichTextNode } from "./richText.js";
/**
 * Translation segments (L10N-08, docs/TRANSLATION-FILES.md): a text value split into the pieces
 * a translator works on, with rich text formatting and embeds as inline codes, so a vendor's
 * tool can move them but not break the document's structure.
 *
 * - A plain text value (string, text, markdown) is one segment of text.
 * - Rich text is one segment per text block (paragraph, heading); code blocks stay untranslated.
 *   Inside a block, marks (bold, italic, links…) are paired codes around their text, and inline
 *   nodes (line breaks, inline component embeds) and inline code are standalone codes: they
 *   can't be edited and must stay in the translation exactly once.
 * - Code ids are unique within the value (a translation unit): `1`, `2`, …; segment ids are
 *   `s1`, `s2`, … counting every text block in document order, so a block's id only changes
 *   when the structure before it does.
 */
/** One piece of a segment: text, the start or end of a paired code, or a standalone code. */
export type InlineToken = {
    text: string;
} | {
    open: string;
} | {
    close: string;
} | {
    ph: string;
};
/** What an inline code stands for. */
export interface InlineCode {
    id: string;
    /** `pc`: formatting around text (a mark); `ph`: a standalone inline node or code text. */
    kind: "pc" | "ph";
    /** The ProseMirror mark (pc) or inline node (ph). */
    data: unknown;
    /** For people and translation tools: "bold", "link", "line break", "embed", "code". */
    label: string;
}
export interface Segment {
    id: string;
    source: InlineToken[];
}
/** A value split into segments, with its inline codes. */
export interface SegmentedValue {
    segments: Segment[];
    codes: InlineCode[];
}
/** JSON with object keys in order, so equal values give equal strings. */
export declare function stableJson(value: unknown): string;
/** A short fingerprint of a value (64-bit FNV-1a of its stable JSON, hex): source change detection. */
export declare function contentHash(value: unknown): string;
/** Splits a field value into segments: rich text by text block, other text as one segment. */
export declare function segmentValue(type: string, value: unknown): SegmentedValue;
/** Why a translation can't be used, or the inline content it makes. */
export type Rebuilt<T> = {
    ok: true;
    value: T;
} | {
    ok: false;
    problem: string;
};
/**
 * A translated segment as rich text inline content, with the codes of its source: formatting
 * may move, be dropped or be repeated; standalone codes (line breaks, embeds, code) must each
 * appear exactly once; codes the source segment doesn't have are refused.
 */
export declare function rebuildInline(target: readonly InlineToken[], source: readonly InlineToken[], codes: readonly InlineCode[]): Rebuilt<RichTextNode[]>;
/**
 * A text value with its segments translated: rich text keeps its structure and gets each
 * block's translated inline content; plain text is the translated text (a string on one line).
 * Every segment needs a translation.
 */
export declare function translateValue(type: string, value: unknown, segmented: SegmentedValue, targets: ReadonlyMap<string, readonly InlineToken[]>): Rebuilt<unknown>;
/** Whether tokens hold any text beyond whitespace. */
export declare const hasText: (tokens: readonly InlineToken[] | null | undefined) => boolean;
/** The plain text of tokens, codes left out. */
export declare const tokensText: (tokens: readonly InlineToken[]) => string;
/**
 * Tokens as text with placeholders, as CSV files and the translation memory hold them:
 * `{1}`…`{/1}` around formatted text, `{2/}` for a standalone code, `{{`/`}}` for literal braces.
 */
export declare function toPlaceholders(tokens: readonly InlineToken[]): string;
/** Text with placeholders (`toPlaceholders`) as tokens; unmatched braces are literal text. */
export declare function fromPlaceholders(text: string): InlineToken[];
/**
 * A segment's tokens with codes numbered 1, 2, … in the order they appear, as the translation
 * memory keys segments (so equal text with equal formatting matches in any unit), and the code
 * ids in that order, to map a remembered translation back.
 */
export declare function memoryForm(tokens: readonly InlineToken[]): {
    text: string;
    ids: string[];
};
/** A remembered translation (memory form) as tokens with the segment's own code ids. */
export declare function fromMemoryForm(text: string, ids: readonly string[]): InlineToken[] | null;
