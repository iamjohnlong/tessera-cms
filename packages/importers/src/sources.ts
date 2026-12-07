import { contentfulSchema } from "./contentful";
import { isRecord } from "./guards";
import { hygraphSchema } from "./hygraph";
import type { SchemaMapping } from "./importer";
import { inferSchemaFromJson } from "./infer";
import { payloadSchema } from "./payload";
import { sanitySchema } from "./sanity";
import { strapiSchema } from "./strapi";
import { wordpressSchema } from "./wordpress";

/** The systems Tessera imports from, and what each one's export is. */
export const IMPORT_SOURCES = {
  contentful: "the JSON of `contentful space export`",
  sanity: "a dataset export's data.ndjson",
  wordpress: "a WXR file (Tools → Export)",
  strapi: "the content-type builder's /api/content-type-builder/content-types response",
  payload: "the config's collections and globals as JSON",
  hygraph: "the result of the introspection query",
  json: "any JSON sample of the content",
} as const;

export type ImportSource = keyof typeof IMPORT_SOURCES;

export const isImportSource = (value: string): value is ImportSource => value in IMPORT_SOURCES;

function parseJson(text: string, source: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`The ${source} export isn't valid JSON`);
  }
}

/**
 * The schema an export maps to, without its content: what the Copilot proposes when someone
 * pastes an export. `text` is the export as it was pasted.
 */
export function schemaFromExport(source: ImportSource, text: string): SchemaMapping {
  switch (source) {
    case "contentful":
      return contentfulSchema(parseJson(text, "Contentful"));
    case "sanity":
      return sanitySchema(text);
    case "wordpress":
      return wordpressSchema(text);
    case "strapi": {
      const parsed = parseJson(text, "Strapi");
      return isRecord(parsed) && "contentTypes" in parsed
        ? strapiSchema(parsed.contentTypes, parsed.components)
        : strapiSchema(parsed);
    }
    case "payload":
      return payloadSchema(parseJson(text, "Payload"));
    case "hygraph":
      return hygraphSchema(parseJson(text, "Hygraph"));
    case "json":
      return inferSchemaFromJson(parseJson(text, "JSON"));
  }
}
