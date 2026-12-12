import { type InlineCode, type InlineToken } from "./translationInline.js";
/**
 * Translation files for vendors (L10N-08, docs/TRANSLATION-FILES.md): XLIFF 2.0, XLIFF 1.2 and
 * CSV, written from and read back into translation units. A unit is one text value of an entry
 * in the source locale (a localized field, or a localized text inside a component item), split
 * into segments (translationInline.ts). Each unit carries the hash of its source value, so an
 * import can tell that the source changed since the export.
 */
export declare const TRANSLATION_FORMATS: readonly ["xliff2", "xliff12", "csv"];
export type TranslationFormat = (typeof TRANSLATION_FORMATS)[number];
/** The namespace of Tessera's own attributes in XLIFF files. */
export declare const TESSERA_XLIFF_NS = "urn:tessera:translation:1";
/** One unit to write. */
export interface TranslationFileUnit {
    entryId: string;
    /** `fieldId`, or `fieldId.itemId.innerFieldId` for a text inside a component item. */
    id: string;
    /** The source value's `contentHash`. */
    hash: string;
    /** The entry's model apiId. */
    model: string;
    /** For people: "Blocks › Hero #2 › Heading". */
    location: string;
    /** The field type, and its maximum length when it has one. */
    type: string;
    maxLength?: number | undefined;
    codes: InlineCode[];
    segments: {
        id: string;
        source: InlineToken[];
        /** A translation to start from (an exact translation memory match), or none. */
        target: InlineToken[] | null;
    }[];
}
export interface TranslationFile {
    sourceLocale: string;
    targetLocale: string;
    units: TranslationFileUnit[];
    /** Per entry id, its title, as context for translators. */
    titles?: Record<string, string>;
}
/** One unit read back from a file. */
export interface ParsedUnit {
    entryId: string;
    id: string;
    /** Null when the file lost it: the unit counts as outdated. */
    hash: string | null;
    segments: {
        id: string;
        source: InlineToken[] | null;
        target: InlineToken[] | null;
    }[];
}
export interface ParsedTranslationFile {
    format: TranslationFormat;
    sourceLocale: string;
    targetLocale: string;
    units: ParsedUnit[];
}
/** A file that can't be read, with why. */
export declare class TranslationFileError extends Error {
}
/** An XML element: local name, attributes as written (`tsr:hash`), children. */
export interface XmlElement {
    name: string;
    attrs: Record<string, string>;
    children: (string | XmlElement)[];
}
/**
 * Parses an XML document into its root element. Enough XML for translation files: elements,
 * attributes, text, character references, CDATA, comments and processing instructions. DTDs
 * are refused (no entity expansion).
 */
export declare function parseXml(xml: string): XmlElement;
/** An attribute by local name, whatever its prefix. */
export declare function attrOf(element: XmlElement, name: string): string | undefined;
/**
 * Inline content as tokens: XLIFF 2.0 (`pc`, `ph`, `sc`/`ec`, `mrk`, `cp`), XLIFF 1.2 (`g`,
 * `x`, `bx`/`ex`, `bpt`/`ept`, `ph`, `mrk`) and the XML sent to machine translation (`pc`, `ph`).
 */
export declare function tokensOfXml(children: readonly (string | XmlElement)[]): InlineToken[];
/**
 * Tokens as XML for machine translation (DeepL `tag_handling=xml`, Google `format=html`):
 * formatting as `<pc id>` around text, standalone codes as `<ph id/>`.
 */
export declare function tokensToMachineXml(tokens: readonly InlineToken[]): string;
/** A machine translation's XML (`tokensToMachineXml`) as tokens. */
export declare function machineXmlToTokens(xml: string): InlineToken[];
/** An XLIFF 2.0 document: a `<file>` per entry, a `<unit>` per text, a `<segment>` per block. */
export declare function writeXliff2(file: TranslationFile): string;
/**
 * An XLIFF 1.2 document: a `<file>` per entry, a `<group>` per text and a `<trans-unit>` per
 * block, with ids `entryId/unitId/segmentId`.
 */
export declare function writeXliff12(file: TranslationFile): string;
/**
 * A CSV file (UTF-8 with a byte order mark, for spreadsheets): a row per segment, codes as
 * `{1}`…`{/1}` and `{2/}` placeholders. Translators fill the target column.
 */
export declare function writeTranslationCsv(file: TranslationFile): string;
/** Writes a translation file in `format`. */
export declare function writeTranslationFile(format: TranslationFormat, file: TranslationFile): string;
/** Parses RFC 4180 CSV (quoted cells, doubled quotes, CRLF or LF) into rows of cells. */
export declare function parseCsv(text: string): string[][];
/** Reads an XLIFF 2.x, XLIFF 1.2 or CSV translation file; throws TranslationFileError. */
export declare function parseTranslationFile(content: string): ParsedTranslationFile;
