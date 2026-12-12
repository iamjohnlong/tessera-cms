import { type StoredData } from "./entryData.js";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes.js";
export type IndexValue = string | number | boolean | null;
export declare const MAX_SEARCH_TEXT_LENGTH = 32768;
/**
 * The `fieldIndex` values for one field of one document. A list gives one value per element;
 * an absent value or empty list gives `[null]`, so `field: null` filters work. Strings longer
 * than 1024 chars are not indexed. Dates and date-times are ISO strings, which sort correctly.
 */
export declare function indexValues(field: FieldDef, storedValue: unknown): IndexValue[];
/**
 * Text of the searchable fields present in `storedData`, inside component items too, joined by
 * newlines and capped. A locale document's data is read through `localeDocumentValues`.
 */
export declare function buildSearchText(model: ModelDef, snapshot: SchemaSnapshot, storedData: StoredData): string;
