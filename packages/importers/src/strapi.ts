import type { FieldDef, FieldType, ModelDef, SchemaSnapshot } from "@tessera-cms/core";
import type { BundleAsset, BundleEntry, BundleLocale } from "./bundle";
import { arrayOf, isRecord, stringOf } from "./guards";
import {
  DEFAULT_STAGES,
  DRAFT,
  type Fetch,
  type ImportResult,
  makeBundle,
  PUBLISHED,
  type SchemaMapping,
  setValue,
} from "./importer";
import { strapiBlocksToRichText } from "./richText";
import { type FieldOptions, SchemaBuilder } from "./schemaBuilder";
import { coerceScalar, Warnings } from "./values";

/**
 * Strapi v5, through its REST API with an API token: the content-type builder's content types
 * and components become models and components, `/api/i18n/locales` the locales, and every
 * document is read in each status (draft, published) and locale. Media become assets; relations
 * point at document ids; the blocks editor's content becomes rich text.
 */

export interface StrapiOptions {
  /** The Strapi server, like `https://cms.example.com`. */
  url: string;
  /** A full-access API token. */
  token: string;
  fetch?: Fetch;
  /** Documents per request; Strapi allows up to 100 by default. */
  pageSize?: number;
}

const SCALARS: Record<string, FieldType> = {
  string: "string",
  text: "text",
  richtext: "markdown",
  blocks: "richText",
  email: "email",
  uid: "slug",
  integer: "int",
  biginteger: "int",
  decimal: "float",
  float: "float",
  date: "date",
  datetime: "datetime",
  timestamp: "datetime",
  time: "string",
  boolean: "boolean",
  json: "json",
};

interface MappedAttribute {
  field: FieldDef;
  attribute: Record<string, unknown>;
  values?: Map<string, string>;
}

interface MappedType {
  uid: string;
  model: ModelDef;
  /** The REST path: `/api/<pluralName>` or `/api/<singularName>`. */
  path: string;
  localized: boolean;
  draftAndPublish: boolean;
  attributes: Map<string, MappedAttribute>;
}

interface StrapiSchema {
  schema: SchemaSnapshot;
  types: Map<string, MappedType>;
}

/** Content types (`data` of `/api/content-type-builder/content-types`) and components. */
function mapSchema(contentTypes: unknown, components: unknown, warnings: Warnings): StrapiSchema {
  const builder = new SchemaBuilder();
  const types = new Map<string, MappedType>();
  const sources: { uid: string; schema: Record<string, unknown>; kind: "model" | "component" }[] =
    [];
  for (const item of arrayOf(isRecord(contentTypes) ? contentTypes.data : contentTypes)) {
    if (!isRecord(item) || !isRecord(item.schema) || typeof item.uid !== "string") continue;
    if (!item.uid.startsWith("api::")) continue;
    sources.push({ uid: item.uid, schema: item.schema, kind: "model" });
  }
  for (const item of arrayOf(isRecord(components) ? components.data : components)) {
    if (!isRecord(item) || !isRecord(item.schema) || typeof item.uid !== "string") continue;
    sources.push({ uid: item.uid, schema: item.schema, kind: "component" });
  }
  for (const { uid, schema, kind } of sources) {
    const singleton = schema.kind === "singleType";
    const name =
      stringOf(schema.singularName) ?? stringOf(schema.displayName) ?? uid.split(".").at(-1) ?? uid;
    const model = builder.model(
      kind === "component" ? (stringOf(schema.displayName) ?? name) : name,
      {
        kind: kind === "component" ? "component" : singleton ? "singleton" : "model",
        displayName: stringOf(schema.displayName) ?? name,
      },
    );
    const description = stringOf(schema.description);
    if (description) model.description = description;
    const options = isRecord(schema.options) ? schema.options : {};
    const plugin =
      isRecord(schema.pluginOptions) && isRecord(schema.pluginOptions.i18n)
        ? schema.pluginOptions.i18n
        : {};
    types.set(uid, {
      uid,
      model,
      path: `/api/${singleton ? name : (stringOf(schema.pluralName) ?? name)}`,
      localized: plugin.localized === true,
      draftAndPublish: options.draftAndPublish === true,
      attributes: new Map(),
    });
  }

  for (const { uid, schema } of sources) {
    const type = types.get(uid);
    if (!type) continue;
    const attributes = isRecord(schema.attributes) ? schema.attributes : {};
    for (const [name, attribute] of Object.entries(attributes)) {
      if (!isRecord(attribute)) continue;
      const kind = stringOf(attribute.type) ?? "";
      const i18n =
        isRecord(attribute.pluginOptions) && isRecord(attribute.pluginOptions.i18n)
          ? attribute.pluginOptions.i18n
          : {};
      const options: FieldOptions = {
        required: attribute.required === true,
        unique: attribute.unique === true || kind === "uid",
        localized: typeof i18n.localized === "boolean" ? i18n.localized : type.localized,
        validations: {
          ...(typeof attribute.minLength === "number" ? { minLength: attribute.minLength } : {}),
          ...(typeof attribute.maxLength === "number" ? { maxLength: attribute.maxLength } : {}),
          ...(typeof attribute.min === "number" ? { min: attribute.min } : {}),
          ...(typeof attribute.max === "number" ? { max: attribute.max } : {}),
          ...(typeof attribute.regex === "string" ? { pattern: { regex: attribute.regex } } : {}),
        },
      };
      let fieldType: FieldType | undefined = SCALARS[kind];
      let values: Map<string, string> | undefined;
      switch (kind) {
        case "password":
          continue;
        case "enumeration": {
          fieldType = "enum";
          const built = builder.enumeration(
            `${type.model.apiId}${name.charAt(0).toUpperCase()}${name.slice(1)}`,
            arrayOf(attribute.enum).map((value) => ({ value: String(value) })),
          );
          options.enumeration = built.enumeration;
          values = built.values;
          break;
        }
        case "media":
          fieldType = "asset";
          options.list = attribute.multiple === true;
          if (
            arrayOf(attribute.allowedTypes).length > 0 &&
            arrayOf(attribute.allowedTypes).every((allowed) => allowed === "images")
          ) {
            options.mimeTypes = ["image/*"];
          }
          break;
        case "relation": {
          const target = types.get(String(attribute.target));
          if (!target || target.model.kind === "component") {
            warnings.add(
              `Skipped relation ${type.model.apiId}.${name} to ${String(attribute.target)}`,
            );
            continue;
          }
          fieldType = "reference";
          options.targets = [target.model];
          options.list = /ToMany$|^manyWay$/.test(String(attribute.relation));
          break;
        }
        case "component": {
          const component = types.get(String(attribute.component))?.model;
          if (!component) continue;
          fieldType = "component";
          options.components = [component];
          options.list = attribute.repeatable === true;
          break;
        }
        case "dynamiczone":
          fieldType = "component";
          options.list = true;
          options.components = arrayOf(attribute.components).flatMap((component) => {
            const model = types.get(String(component))?.model;
            return model ? [model] : [];
          });
          break;
        case "customField":
          fieldType = "string";
          break;
      }
      if (!fieldType) {
        warnings.add(`Skipped ${type.model.apiId}.${name} of unsupported type ${kind}`);
        continue;
      }
      const targetField =
        kind === "uid" ? type.attributes.get(String(attribute.targetField))?.field : undefined;
      if (targetField) options.slugSource = targetField;
      const field = builder.field(type.model, name, fieldType, options);
      type.attributes.set(name, { field, attribute, ...(values ? { values } : {}) });
    }
  }
  return { schema: builder.build(), types };
}

/** The models Strapi's content types map to, from the content-type builder's responses. */
export function strapiSchema(contentTypes: unknown, components: unknown = []): SchemaMapping {
  const warnings = new Warnings();
  return {
    schema: mapSchema(contentTypes, components, warnings).schema,
    warnings: warnings.list(),
  };
}

/** Reads a Strapi v5 server's content types and documents into a bundle. */
export async function importStrapi(options: StrapiOptions): Promise<ImportResult> {
  const fetchImpl = options.fetch ?? fetch;
  const base = options.url.replace(/\/+$/, "");
  const pageSize = options.pageSize ?? 100;
  const get = async (path: string): Promise<unknown> => {
    const response = await fetchImpl(`${base}${path}`, {
      headers: { Authorization: `Bearer ${options.token}`, Accept: "application/json" },
    });
    if (!response.ok) throw new Error(`Strapi answered ${response.status} for ${path}`);
    return await response.json();
  };
  const warnings = new Warnings();
  const { schema, types } = mapSchema(
    await get("/api/content-type-builder/content-types"),
    await get("/api/content-type-builder/components"),
    warnings,
  );

  let locales: BundleLocale[] = [];
  let defaultLocale = "en";
  try {
    const sourceLocales = arrayOf(await get("/api/i18n/locales")).filter(isRecord);
    locales = sourceLocales.flatMap((locale) =>
      typeof locale.code === "string"
        ? [{ code: locale.code, displayName: stringOf(locale.name) ?? locale.code, fallbacks: [] }]
        : [],
    );
    defaultLocale =
      stringOf(sourceLocales.find((locale) => locale.isDefault === true)?.code) ??
      locales[0]?.code ??
      "en";
  } catch {
    // Without the i18n plugin, content has one locale.
  }
  if (locales.length === 0)
    locales = [{ code: defaultLocale, displayName: defaultLocale, fallbacks: [] }];

  const assets = new Map<string, BundleAsset>();
  const mediaId = (media: unknown): string | undefined => {
    if (!isRecord(media) || typeof media.url !== "string") return undefined;
    const id = `media:${String(media.documentId ?? media.id)}`;
    if (!assets.has(id)) {
      const alt = stringOf(media.alternativeText);
      const caption = stringOf(media.caption);
      assets.set(id, {
        id,
        fileName: stringOf(media.name) ?? id,
        mimeType: stringOf(media.mime) ?? "application/octet-stream",
        url: media.url.startsWith("/") ? `${base}${media.url}` : media.url,
        // Strapi reports sizes in kB.
        ...(typeof media.size === "number" ? { size: Math.round(media.size * 1024) } : {}),
        ...(typeof media.width === "number" ? { width: media.width } : {}),
        ...(typeof media.height === "number" ? { height: media.height } : {}),
        alt: alt ? { [defaultLocale]: alt } : {},
        title: caption ? { [defaultLocale]: caption } : {},
      });
    }
    return id;
  };

  const byModelId = new Map([...types.values()].map((type) => [type.model.id, type]));
  const convert = (type: MappedType, row: Record<string, unknown>): Record<string, unknown> => {
    const data: Record<string, unknown> = {};
    for (const [name, { field, values }] of type.attributes) {
      const value = row[name];
      if (value === null || value === undefined) continue;
      const one = (item: unknown): unknown => {
        switch (field.type) {
          case "reference":
            return isRecord(item) ? stringOf(item.documentId) : undefined;
          case "asset":
            return mediaId(item);
          case "richText":
            return strapiBlocksToRichText(item, warnings);
          case "enum":
            return typeof item === "string" ? values?.get(item) : undefined;
          case "component": {
            if (!isRecord(item)) return undefined;
            const component =
              typeof item.__component === "string"
                ? types.get(item.__component)
                : byModelId.get(field.config?.allowedComponentIds?.[0] ?? "");
            return component
              ? { component: component.model.apiId, data: convert(component, item) }
              : undefined;
          }
          default:
            return coerceScalar(field.type, item);
        }
      };
      const converted = field.list
        ? arrayOf(value)
            .map(one)
            .filter((item) => item !== undefined)
        : one(value);
      if (converted !== undefined && !(Array.isArray(converted) && converted.length === 0)) {
        data[field.apiId] = converted;
      }
    }
    return data;
  };

  const entries = new Map<string, BundleEntry>();
  for (const type of types.values()) {
    if (type.model.kind === "component") continue;
    const singleton = type.model.kind === "singleton";
    for (const status of type.draftAndPublish ? ["draft", "published"] : ["published"]) {
      for (const locale of type.localized
        ? locales.map((candidate) => candidate.code)
        : [defaultLocale]) {
        for (let page = 1; ; page++) {
          const query = new URLSearchParams({
            status,
            populate: "*",
            ...(type.localized ? { locale } : {}),
            ...(singleton
              ? {}
              : { "pagination[page]": String(page), "pagination[pageSize]": String(pageSize) }),
          });
          let body: unknown;
          try {
            body = await get(`${type.path}?${query}`);
          } catch (error) {
            // A single type nobody filled in answers 404.
            if (singleton) break;
            throw error;
          }
          const rows = isRecord(body) ? (singleton ? [body.data] : arrayOf(body.data)) : [];
          for (const row of rows) {
            if (!isRecord(row) || typeof row.documentId !== "string") continue;
            let entry = entries.get(row.documentId);
            if (!entry) {
              entry = {
                id: row.documentId,
                model: type.model.apiId,
                ...(typeof row.createdAt === "string" ? { createdAt: row.createdAt } : {}),
                ...(typeof row.updatedAt === "string" ? { updatedAt: row.updatedAt } : {}),
                documents: {},
              };
              entries.set(row.documentId, entry);
            }
            const data = convert(type, row);
            const stages =
              status === "draft"
                ? [DRAFT]
                : type.draftAndPublish
                  ? [PUBLISHED]
                  : [DRAFT, PUBLISHED];
            for (const stage of stages) {
              entry.documents[stage] ??= { "*": {} };
              const neutral = entry.documents[stage]["*"] ?? {};
              for (const { field } of type.attributes.values()) {
                if (!(field.apiId in data)) continue;
                // Non-localized values are the same in every locale; the default locale's win.
                if (!field.localized && field.apiId in neutral && locale !== defaultLocale)
                  continue;
                setValue(entry, stage, field, locale, data[field.apiId]);
              }
            }
          }
          const pagination =
            isRecord(body) && isRecord(body.meta) && isRecord(body.meta.pagination)
              ? body.meta.pagination
              : {};
          if (singleton || typeof pagination.pageCount !== "number" || page >= pagination.pageCount)
            break;
        }
      }
    }
  }

  return {
    bundle: makeBundle({
      source: { kind: "strapi", id: `strapi:${base}` },
      schema,
      environment: { defaultLocale, locales, stages: DEFAULT_STAGES },
      entries: [...entries.values()],
      assets: [...assets.values()],
    }),
    warnings: warnings.list(),
  };
}
