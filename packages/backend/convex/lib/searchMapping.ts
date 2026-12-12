import {
  type ApiData,
  type FieldDef,
  type FieldType,
  MAX_SEARCH_TEXT_LENGTH,
  type ModelDef,
  parseRichText,
  resolvePreviewUrl,
  richTextToPlainText,
  type SchemaSnapshot,
  searchableLocations,
} from "@tessera-cms/core";
import { itemsOf } from "./itemPaths";
import type {
  AttributeType,
  IndexSettings,
  SearchDocument,
  SearchValue,
} from "./searchAdapters/types";

/**
 * How entries become search documents (SRCH-03, docs/SEARCH.md "Mapping"): one document per
 * entry, stage and locale, holding the synced fields only.
 *
 * - `title`: the model's title field; `slug`: its first synced slug field; `url`: the model's
 *   first preview URL template, filled in.
 * - `text`: the other synced text fields (string, text, markdown, rich text, slug, email, URL)
 *   as plain text, joined by blank lines. A component field adds the text fields of its items
 *   (blocks), at any depth, as the entry reads in the document's locale.
 * - Facets: enumerations (value apiIds), taxonomies (term paths, each with its ancestors'),
 *   booleans, references (entry ids) and colors, under the field's apiId.
 * - Numbers: integers, floats, and dates and datetimes as Unix seconds (filter and sort).
 * - Single string, slug, email and URL fields are also kept under their apiId for display.
 * A field whose apiId is one of the built-in attributes is stored as `field_<apiId>`.
 */

export type SearchFieldRole = "text" | "facet" | "number";

const ROLE_BY_TYPE: Partial<Record<FieldType, SearchFieldRole>> = {
  string: "text",
  text: "text",
  markdown: "text",
  code: "text",
  richText: "text",
  slug: "text",
  email: "text",
  url: "text",
  component: "text",
  enum: "facet",
  taxonomy: "facet",
  boolean: "facet",
  reference: "facet",
  color: "facet",
  int: "number",
  float: "number",
  date: "number",
  datetime: "number",
};

/** Text types short enough to keep as a display attribute as well. */
const DISPLAY_TYPES: Partial<Record<FieldType, true>> = {
  string: true,
  slug: true,
  email: true,
  url: true,
};

const BASE_TYPES: Record<string, AttributeType> = {
  entryId: "string",
  model: "string",
  stage: "string",
  locale: "string",
  title: "string",
  slug: "string",
  url: "string",
  text: "string",
  updatedAt: "int",
  publishedAt: "int",
};

/** Algolia records stay small on most plans: its text is capped lower. */
export const ALGOLIA_MAX_TEXT_LENGTH = 8_000;

/** What a field adds to search documents; null when it can't be synced. */
export function searchFieldRole(field: FieldDef): SearchFieldRole | null {
  const role = ROLE_BY_TYPE[field.type] ?? null;
  // Lists of numbers and dates have no common representation across the engines.
  return role === "number" && field.list ? null : role;
}

/** The attribute a field is stored under. */
export const searchAttribute = (field: FieldDef) =>
  field.apiId in BASE_TYPES || field.apiId === "id" ? `field_${field.apiId}` : field.apiId;

/** The attribute and its type, for fields kept as attributes; null for text-only fields. */
function attributeOf(field: FieldDef): { name: string; type: AttributeType } | null {
  const role = searchFieldRole(field);
  if (role === "number") {
    return { name: searchAttribute(field), type: field.type === "float" ? "float" : "int" };
  }
  if (role === "facet") {
    if (field.type === "boolean" && !field.list) {
      return { name: searchAttribute(field), type: "boolean" };
    }
    const many = field.list || field.type === "taxonomy" || field.type === "boolean";
    return { name: searchAttribute(field), type: many ? "string[]" : "string" };
  }
  if (role === "text" && DISPLAY_TYPES[field.type]) {
    return { name: searchAttribute(field), type: field.list ? "string[]" : "string" };
  }
  return null;
}

/** The fields a model syncs when nobody chose: title, slugs, searchable text and facets. */
export function defaultSearchFieldIds(model: ModelDef, snapshot: SchemaSnapshot): string[] {
  return model.fields
    .filter((field) => {
      const role = searchFieldRole(field);
      if (!role) return false;
      if (field.id === model.titleFieldId || field.type === "slug") return true;
      if (field.type === "component") {
        const inside = searchableLocations({ ...model, fields: [field] }, snapshot);
        return inside.neutral || inside.localized;
      }
      if (role === "text") return field.searchable;
      if (role === "number") return field.filterable;
      return field.type === "enum" || field.type === "taxonomy" || field.type === "boolean";
    })
    .map((field) => field.id);
}

/** The synced fields of a model, in model order; unknown or ineligible ids are skipped. */
export function syncedFields(model: ModelDef, fieldIds: readonly string[]): FieldDef[] {
  return model.fields.filter(
    (field) => fieldIds.includes(field.id) && searchFieldRole(field) !== null,
  );
}
/** The synced fields behind the built-in `title` (the title field) and `slug` (the first slug). */
function primaryFields(model: ModelDef, fields: readonly FieldDef[]) {
  return {
    titleField: fields.find((field) => field.id === model.titleFieldId),
    slugField: fields.find((field) => field.type === "slug" && !field.list),
  };
}

/**
 * The settings of an index holding these models' documents. Two models storing the same
 * attribute with different types can't share an index: they're listed in `conflicts`.
 */
export function searchIndexSettings(
  models: readonly { model: ModelDef; fields: readonly FieldDef[] }[],
  language: string | null,
): { settings: IndexSettings; conflicts: string[] } {
  const types: Record<string, AttributeType> = { ...BASE_TYPES };
  const facets = ["model", "stage", "locale", "entryId"];
  const sortable = ["updatedAt", "publishedAt"];
  const conflicts: string[] = [];
  for (const { model, fields } of models) {
    const { titleField, slugField } = primaryFields(model, fields);
    for (const field of fields) {
      const attribute = attributeOf(field);
      // The title and slug fields are the built-in `title` and `slug`.
      if (!attribute || field === titleField || field === slugField) continue;
      const known = types[attribute.name];
      if (known && known !== attribute.type) {
        conflicts.push(
          `${model.apiId}.${field.apiId} is stored as "${attribute.name}" (${attribute.type}), which another synced field stores as ${known}`,
        );
        continue;
      }
      if (known) continue;
      types[attribute.name] = attribute.type;
      const role = searchFieldRole(field);
      if (role === "facet") facets.push(attribute.name);
      if (role === "number") sortable.push(attribute.name);
    }
  }
  return {
    settings: { searchable: ["title", "slug", "text"], facets, sortable, types, language },
    conflicts,
  };
}

const PLACEHOLDERS = ["project", "environment", "stage", "locale", "model"] as const;
type IndexVariables = Record<(typeof PLACEHOLDERS)[number], string>;

/** Why an index name pattern can't be used, or null when it can. */
export function checkIndexPattern(pattern: string): string | null {
  if (!pattern.trim()) return "Enter an index name";
  for (const match of pattern.matchAll(/\{([^{}]*)\}/g)) {
    const name = match[1] ?? "";
    if (!PLACEHOLDERS.some((placeholder) => placeholder === name)) {
      return `{${name}} isn't a placeholder: use ${PLACEHOLDERS.map((p) => `{${p}}`).join(", ")}`;
    }
  }
  if (!/^[A-Za-z0-9_-]+$/.test(pattern.replace(/\{[a-z]+\}/g, ""))) {
    return "Index names may hold letters, digits, - and _ besides the placeholders";
  }
  return null;
}

/** An index name: the pattern with lowercased values, other characters made `_`. */
export function searchIndexName(pattern: string, variables: IndexVariables): string {
  return pattern
    .replace(/\{([a-z]+)\}/g, (_, name: keyof IndexVariables) =>
      (variables[name] ?? "").toLowerCase().replace(/[^a-z0-9_-]/g, "_"),
    )
    .slice(0, 100);
}

/** The language of an index that holds one locale (ISO 639-1); null otherwise. */
export function indexLanguage(pattern: string, locale: string): string | null {
  if (!pattern.includes("{locale}")) return null;
  const primary = locale.split("-")[0]?.toLowerCase() ?? "";
  return /^[a-z]{2}$/.test(primary) ? primary : null;
}

/** The id of an entry's document in a stage and locale; locale codes never hold `_`. */
export const searchDocumentId = (entryId: string, stage: string, locale: string) =>
  `${entryId}_${stage}_${locale}`;

const TOKEN_MARK = "tessera-preview-token";

/**
 * The public URL of an entry from a preview URL template: filled in like a preview, with the
 * `{token}` placeholder left out (a query parameter holding only it is dropped).
 */
export function searchUrl(template: string, values: Record<string, unknown>): string | null {
  const filled = resolvePreviewUrl(template, { ...values, token: TOKEN_MARK });
  try {
    const url = new URL(filled);
    for (const [name, value] of [...url.searchParams]) {
      if (value === TOKEN_MARK) url.searchParams.delete(name);
    }
    return url.toString().replaceAll(TOKEN_MARK, "");
  } catch {
    return null;
  }
}

const seconds = (ms: number) => Math.floor(ms / 1000);

/** A date (`YYYY-MM-DD`, at UTC midnight) or datetime as Unix seconds; null when unparsable. */
function timeOf(type: FieldType, value: unknown): number | null {
  if (typeof value !== "string") return null;
  const ms = Date.parse(type === "date" ? `${value}T00:00:00Z` : value);
  return Number.isFinite(ms) ? seconds(ms) : null;
}

/**
 * A value's text: strings, rich text's text, and for a component field the text fields of its
 * items at any depth (the locale's values, as the entry is read in it).
 */
function textOf(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  field: FieldDef,
  value: unknown,
): string {
  if (field.type === "component") {
    return itemsOf({ ...model, fields: [field] }, snapshot, { [field.apiId]: value }, "api")
      .flatMap((item) =>
        item.component.fields
          .filter(
            (inner) =>
              inner.type !== "component" &&
              inner.visibility !== "hidden" &&
              searchFieldRole(inner) === "text",
          )
          .map((inner) => textOf(item.component, snapshot, inner, item.data[inner.apiId])),
      )
      .filter((text) => text !== "")
      .join("\n\n");
  }
  const items = Array.isArray(value) ? value : [value];
  return items
    .map((item) => {
      if (typeof item === "string") return item;
      if (field.type !== "richText") return "";
      const parsed = parseRichText(item);
      return "document" in parsed ? richTextToPlainText(parsed.document) : "";
    })
    .filter((text) => text.trim() !== "")
    .join("\n\n");
}

/** Term paths with each ancestor's path: filtering on a parent finds its descendants. */
function termPathsOf(value: unknown, paths: ReadonlyMap<string, string>): string[] {
  const ids = Array.isArray(value) ? value : [value];
  const found = new Set<string>();
  for (const id of ids) {
    const path = typeof id === "string" ? paths.get(id) : undefined;
    if (!path) continue;
    const parts = path.split("/");
    for (let depth = 1; depth <= parts.length; depth++) found.add(parts.slice(0, depth).join("/"));
  }
  return [...found];
}

function facetValue(field: FieldDef, value: unknown, paths: ReadonlyMap<string, string>) {
  if (field.type === "taxonomy") return termPathsOf(value, paths);
  if (field.type === "boolean") {
    if (field.list) return Array.isArray(value) ? value.map(String) : [];
    return typeof value === "boolean" ? value : null;
  }
  if (field.list) {
    return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
  }
  return typeof value === "string" ? value : null;
}

/** One entry in one stage and locale, as an engine indexes it. */
export function buildSearchDocument(args: {
  entryId: string;
  model: ModelDef;
  fields: readonly FieldDef[];
  /** For text inside component fields: the components. */
  snapshot: SchemaSnapshot;
  stage: string;
  locale: string;
  /** The entry's data in the locale (fallbacks applied), by apiId, hidden fields removed. */
  data: ApiData;
  updatedAt: number;
  publishedAt: number | null;
  url: string | null;
  /** Taxonomy term ids → `root/child/term` apiId paths. */
  termPaths: ReadonlyMap<string, string>;
  maxTextLength?: number;
}): SearchDocument {
  const { model, fields, data } = args;
  const { titleField, slugField } = primaryFields(model, fields);
  const title = titleField ? data[titleField.apiId] : undefined;
  const slug = slugField ? data[slugField.apiId] : undefined;
  const document: SearchDocument = {
    id: searchDocumentId(args.entryId, args.stage, args.locale),
    entryId: args.entryId,
    model: model.apiId,
    stage: args.stage,
    locale: args.locale,
    title: typeof title === "string" ? title : null,
    slug: typeof slug === "string" ? slug : null,
    url: args.url,
    text: "",
    updatedAt: seconds(args.updatedAt),
    publishedAt: args.publishedAt === null ? null : seconds(args.publishedAt),
  };
  const texts: string[] = [];
  for (const field of fields) {
    const value = data[field.apiId];
    const role = searchFieldRole(field);
    const attribute = attributeOf(field);
    let stored: SearchValue | undefined;
    if (role === "text") {
      if (field !== titleField && field !== slugField) {
        texts.push(textOf(model, args.snapshot, field, value));
      }
      if (attribute && field !== titleField && field !== slugField) {
        stored = field.list
          ? Array.isArray(value)
            ? value.filter((item) => typeof item === "string")
            : []
          : typeof value === "string"
            ? value
            : null;
      }
    } else if (role === "number") {
      stored =
        field.type === "date" || field.type === "datetime"
          ? timeOf(field.type, value)
          : typeof value === "number"
            ? value
            : null;
    } else if (role === "facet") {
      stored = facetValue(field, value, args.termPaths);
    }
    if (attribute && stored !== undefined) document[attribute.name] = stored;
  }
  document.text = texts
    .filter((text) => text !== "")
    .join("\n\n")
    .slice(0, args.maxTextLength ?? MAX_SEARCH_TEXT_LENGTH);
  return document;
}
