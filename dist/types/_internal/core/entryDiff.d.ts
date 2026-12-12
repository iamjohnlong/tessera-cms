/**
 * Field-level differences between two versions of an entry (API data, keyed by apiId): only the
 * fields whose value changed, each with a readable account of the change. The Studio's version
 * compare renders these; restoring picks fields from them.
 */
import type { ApiData } from "./entryData.js";
import type { FieldType } from "./fieldTypes.js";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes.js";
/** One run of a word diff: text both sides share, or text only one side has. */
export interface TextSegment {
    op: "equal" | "insert" | "delete";
    text: string;
}
export type FieldChangeDetail = 
/** Plain text: a word diff from before to after. */
{
    kind: "text";
    segments: TextSegment[];
}
/** Rich text: a word diff of its text, plus notes on blocks, embeds and formatting. */
 | {
    kind: "richText";
    segments: TextSegment[];
    notes: string[];
}
/** Lists, references and assets: the items each side has that the other doesn't. */
 | {
    kind: "items";
    added: unknown[];
    removed: unknown[];
    reordered: boolean;
}
/** Components: what changed inside, e.g. "SEO: Meta title changed". */
 | {
    kind: "component";
    notes: string[];
}
/** Any other value: both sides, readable. */
 | {
    kind: "value";
    before: string;
    after: string;
};
export interface FieldChange {
    fieldId: string;
    apiId: string;
    displayName: string;
    type: FieldType;
    localized: boolean;
    /** "added": empty before; "removed": empty after. */
    change: "added" | "removed" | "changed";
    before: unknown;
    after: unknown;
    detail: FieldChangeDetail;
}
/** The changed fields of `model` from `before` to `after`, in the model's field order. */
export declare function diffEntryData(model: ModelDef, snapshot: SchemaSnapshot, before: ApiData, after: ApiData): FieldChange[];
/** A word diff: runs of whitespace and of other characters are the tokens. */
export declare function diffWords(before: string, after: string): TextSegment[];
/** A value as one short line of text, e.g. for the before/after of a change. */
export declare function describeValue(field: FieldDef, snapshot: SchemaSnapshot, value: unknown): string;
