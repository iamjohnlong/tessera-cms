import { isComponentValue, type StoredData } from "./entryData";
import { INDEXABLE_TYPES } from "./fieldTypes";
import { parseRichText, richTextComponents } from "./richText";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";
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

/**
 * Text of the searchable fields present in `storedData`, inside component items too, joined by
 * newlines and capped. A locale document's data is read through `localeDocumentValues`.
 */
export function buildSearchText(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  storedData: StoredData,
): string {
  const parts: string[] = [];
  collectSearchText(model, snapshot, storedData, parts);
  return parts.join("\n").slice(0, MAX_SEARCH_TEXT_LENGTH);
}

function collectSearchText(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  data: Record<string, unknown>,
  parts: string[],
): void {
  for (const field of model.fields) {
    if (!(field.id in data)) continue;
    const value = data[field.id];
    const items = Array.isArray(value) ? value : [value];
    if (field.type === "component") {
      for (const item of items) {
        if (!isComponentValue(item)) continue;
        const component = snapshot.models.find((candidate) => candidate.id === item.component);
        if (component) collectSearchText(component, snapshot, item.data, parts);
      }
      continue;
    }
    // Rich text: its text when searchable, and its embedded components' searchable fields.
    if (field.type === "richText") {
      for (const item of items) {
        if (field.searchable) collectRichText(item, parts);
        const parsed = parseRichText(item);
        if (!("document" in parsed)) continue;
        for (const embedded of richTextComponents(parsed.document)) {
          const component = snapshot.models.find((model) => model.id === embedded.component);
          if (component) collectSearchText(component, snapshot, embedded.data, parts);
        }
      }
      continue;
    }
    if (!field.searchable) continue;
    for (const item of items) {
      if (typeof item === "string" && item.length > 0) parts.push(item);
    }
  }
}

/** Appends the text nodes of a ProseMirror JSON node, one paragraph-level block per part. */
function collectRichText(node: unknown, parts: string[]): void {
  if (typeof node !== "object" || node === null) return;
  if ("text" in node && typeof node.text === "string") parts.push(node.text);
  if ("content" in node && Array.isArray(node.content)) {
    for (const child of node.content) collectRichText(child, parts);
  }
}
