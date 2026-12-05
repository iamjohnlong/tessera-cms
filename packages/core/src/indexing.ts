import type { StoredData } from "./entryData";
import { INDEXABLE_TYPES } from "./fieldTypes";
import type { FieldDef, ModelDef } from "./schemaTypes";
import { MAX_INDEXED_STRING_LENGTH } from "./validateEntry";

export type IndexValue = string | number | boolean | null;

export const MAX_SEARCH_TEXT_LENGTH = 32_768;

/**
 * The `fieldIndex` values for one field of one document. A list gives one value per element;
 * an absent value or empty list gives `[null]`, so `field: null` filters work. Strings longer
 * than 1024 chars are not indexed. Dates and date-times are ISO strings, which sort correctly.
 */
export function indexValues(field: FieldDef, storedValue: unknown): IndexValue[] {
  if (!field.filterable || !INDEXABLE_TYPES[field.type]) return [];
  const items = field.list && Array.isArray(storedValue) ? storedValue : [storedValue];
  const values: IndexValue[] = [];
  for (const item of items) {
    if (typeof item === "string") {
      if (item.length <= MAX_INDEXED_STRING_LENGTH) values.push(item);
    } else if (typeof item === "number" || typeof item === "boolean") {
      values.push(item);
    }
  }
  const isAbsent =
    storedValue === undefined ||
    storedValue === null ||
    (Array.isArray(storedValue) && storedValue.length === 0);
  return isAbsent ? [null] : values;
}

/** Text of the searchable fields present in `storedData`, joined by newlines and capped. */
export function buildSearchText(model: ModelDef, storedData: StoredData): string {
  const parts: string[] = [];
  for (const field of model.fields) {
    if (!field.searchable || !(field.id in storedData)) continue;
    const value = storedData[field.id];
    const items = Array.isArray(value) ? value : [value];
    for (const item of items) {
      if (field.type === "richText") collectRichText(item, parts);
      else if (typeof item === "string" && item.length > 0) parts.push(item);
    }
  }
  return parts.join("\n").slice(0, MAX_SEARCH_TEXT_LENGTH);
}

/** Appends the text nodes of a ProseMirror JSON node, one paragraph-level block per part. */
function collectRichText(node: unknown, parts: string[]): void {
  if (typeof node !== "object" || node === null) return;
  const { text, content } = node as { text?: unknown; content?: unknown };
  if (typeof text === "string") parts.push(text);
  if (Array.isArray(content)) for (const child of content) collectRichText(child, parts);
}
