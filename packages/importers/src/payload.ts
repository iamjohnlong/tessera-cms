import {
  type FieldDef,
  type FieldType,
  ITEM_ID_PATTERN,
  type ModelDef,
  type SchemaSnapshot,
} from "@tessera-cms/core";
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
} from "./importer";
import { bundleStageDocuments } from "./localizedDocuments";
import { lexicalToRichText } from "./richText";
import { type FieldOptions, SchemaBuilder } from "./schemaBuilder";
import { coerceScalar, Warnings } from "./values";

/**
 * Payload: its config's collections and globals (as JSON: `{ collections, globals,
 * localization }`, the field definitions without functions) say what the models are; content
 * comes from the REST API (`/api/<collection>`, `/api/globals/<slug>`) or from a JSON dump
 * (`{ collections: { <slug>: [docs] }, globals: { <slug>: doc } }`) read with `locale=all`.
 * Groups, arrays and blocks become components; upload collections are the assets; auth
 * collections (users) are left out. Payload ids are unique per collection, so entries are
 * `<collection>:<id>`. Localization carries over as Payload has it: a localized array or blocks
 * field has its own rows per locale (a localized component field), and localized fields inside
 * a shared one hold a value per locale (localized inner fields, the rows keeping their ids).
 */

export interface PayloadOptions {
  /** `{ collections, globals?, localization? }` from the Payload config. */
  config: unknown;
  /** The Payload server, like `https://cms.example.com`, to read content from. */
  url?: string;
  /** An `Authorization` value, like `users API-Key <key>`, or a bare token sent as Bearer. */
  token?: string;
  fetch?: Fetch;
  pageSize?: number;
  /** Content as JSON instead of from the server. */
  dump?: unknown;
}

interface MappedField {
  field: FieldDef;
  /** Payload's field type. */
  type: string;
  /** Whether Payload stores the value per locale. */
  localized: boolean;
  /** Collections a relationship or upload points to. */
  relationTo: string[];
  values?: Map<string, string>;
  /** The component of a group, array or named tab. */
  component?: MappedComponent;
  /** The components of a blocks field, by block slug. */
  blocks?: Map<string, MappedComponent>;
}

interface MappedComponent {
  model: ModelDef;
  fields: Map<string, MappedField>;
}

interface MappedCollection extends MappedComponent {
  slug: string;
  global: boolean;
  drafts: boolean;
}

const SCALARS: Record<string, FieldType> = {
  text: "string",
  textarea: "text",
  email: "email",
  number: "float",
  checkbox: "boolean",
  date: "datetime",
  code: "text",
  json: "json",
  richText: "richText",
  point: "location",
};

const labelOf = (value: Record<string, unknown>, fallback: string): string => {
  const label = value.label ?? (isRecord(value.labels) ? value.labels.singular : undefined);
  if (typeof label === "string") return label;
  if (isRecord(label)) return stringOf(Object.values(label)[0]) ?? fallback;
  return fallback;
};

interface PayloadSchema {
  schema: SchemaSnapshot;
  collections: MappedCollection[];
  uploads: Set<string>;
  locales: BundleLocale[];
  defaultLocale: string;
}

function mapSchema(config: unknown, warnings: Warnings): PayloadSchema {
  if (!isRecord(config)) throw new Error("The Payload config must be a JSON object");
  const builder = new SchemaBuilder();
  const sources = [
    ...arrayOf(config.collections)
      .filter(isRecord)
      .map((source) => ({ source, global: false })),
    ...arrayOf(config.globals)
      .filter(isRecord)
      .map((source) => ({ source, global: true })),
  ];
  const uploads = new Set(
    sources
      .filter(({ source }) => source.upload && source.upload !== false)
      .map(({ source }) => String(source.slug)),
  );
  const collections: MappedCollection[] = [];
  for (const { source, global } of sources) {
    const slug = stringOf(source.slug);
    if (!slug || uploads.has(slug)) continue;
    if (source.auth && source.auth !== false) {
      warnings.add(`Skipped auth collection "${slug}"`);
      continue;
    }
    const versions = isRecord(source.versions) ? source.versions : {};
    collections.push({
      slug,
      global,
      drafts: !!versions.drafts,
      model: builder.model(slug, {
        kind: global ? "singleton" : "model",
        displayName: labelOf(source, slug),
      }),
      fields: new Map(),
    });
  }
  const bySlug = new Map(collections.map((collection) => [collection.slug, collection]));

  const mapFields = (target: MappedComponent, fields: unknown[]) => {
    for (const source of fields) {
      if (!isRecord(source)) continue;
      const kind = stringOf(source.type) ?? "";
      // Layout fields hold their fields at the same level of the document.
      if (kind === "row" || kind === "collapsible") {
        mapFields(target, arrayOf(source.fields));
        continue;
      }
      if (kind === "tabs") {
        for (const tab of arrayOf(source.tabs).filter(isRecord)) {
          if (typeof tab.name === "string") mapFields(target, [{ ...tab, type: "group" }]);
          else mapFields(target, arrayOf(tab.fields));
        }
        continue;
      }
      const name = stringOf(source.name);
      if (!name || kind === "ui" || kind === "join") continue;
      const relationTo = (
        Array.isArray(source.relationTo) ? source.relationTo : [source.relationTo]
      ).filter((value): value is string => typeof value === "string");
      const options: FieldOptions = {
        displayName: labelOf(source, name),
        required: source.required === true,
        unique: source.unique === true,
        localized: source.localized === true,
        list: source.hasMany === true,
        validations: {
          ...(typeof source.minLength === "number" ? { minLength: source.minLength } : {}),
          ...(typeof source.maxLength === "number" ? { maxLength: source.maxLength } : {}),
          ...(typeof source.min === "number" ? { min: source.min } : {}),
          ...(typeof source.max === "number" ? { max: source.max } : {}),
          ...(typeof source.minRows === "number" ? { minItems: source.minRows } : {}),
          ...(typeof source.maxRows === "number" ? { maxItems: source.maxRows } : {}),
        },
      };
      const mapped: Omit<MappedField, "field"> = {
        type: kind,
        localized: options.localized ?? false,
        relationTo,
      };
      let type: FieldType | undefined = SCALARS[kind];
      if (kind === "text" && name === "slug") type = "slug";
      if (kind === "richText") options.embeds = true;
      switch (kind) {
        case "select":
        case "radio": {
          type = "enum";
          const built = builder.enumeration(
            `${target.model.apiId}${name.charAt(0).toUpperCase()}${name.slice(1)}`,
            arrayOf(source.options).map((option) =>
              isRecord(option)
                ? { value: String(option.value), label: labelOf(option, String(option.value)) }
                : { value: String(option) },
            ),
          );
          options.enumeration = built.enumeration;
          mapped.values = built.values;
          break;
        }
        case "relationship": {
          const targets = relationTo.flatMap((slug) => {
            const model = bySlug.get(slug)?.model;
            return model && model.kind !== "component" ? [model] : [];
          });
          if (targets.length === 0) {
            warnings.add(
              `Skipped relationship ${target.model.apiId}.${name} to ${relationTo.join(", ")}`,
            );
            continue;
          }
          type = "reference";
          options.targets = targets;
          break;
        }
        case "upload":
          type = "asset";
          break;
        case "group":
        case "array": {
          const component: MappedComponent = {
            model: builder.model(
              `${target.model.apiId}${name.charAt(0).toUpperCase()}${name.slice(1)}`,
              {
                kind: "component",
                displayName: labelOf(source, name),
              },
            ),
            fields: new Map(),
          };
          mapFields(component, arrayOf(source.fields));
          type = "component";
          options.components = [component.model];
          options.list = kind === "array";
          mapped.component = component;
          break;
        }
        case "blocks": {
          const blocks = new Map<string, MappedComponent>();
          for (const block of arrayOf(source.blocks).filter(isRecord)) {
            const slug = stringOf(block.slug);
            if (!slug) continue;
            const component: MappedComponent = {
              model: builder.model(slug, { kind: "component", displayName: labelOf(block, slug) }),
              fields: new Map(),
            };
            mapFields(component, arrayOf(block.fields));
            blocks.set(slug, component);
          }
          type = "component";
          options.list = true;
          options.components = [...blocks.values()].map((block) => block.model);
          mapped.blocks = blocks;
          break;
        }
      }
      if (!type) {
        warnings.add(`Skipped ${target.model.apiId}.${name} of unsupported type ${kind}`);
        continue;
      }
      target.fields.set(name, {
        ...mapped,
        field: builder.field(target.model, name, type, options),
      });
    }
  };
  for (const { source } of sources) {
    const collection = bySlug.get(String(source.slug));
    if (collection) mapFields(collection, arrayOf(source.fields));
  }

  const localization = isRecord(config.localization) ? config.localization : {};
  const locales: BundleLocale[] = arrayOf(localization.locales).flatMap((locale) => {
    const code = isRecord(locale) ? stringOf(locale.code) : stringOf(locale);
    if (!code) return [];
    const label = isRecord(locale) ? labelOf(locale, code) : code;
    const fallback = isRecord(locale) ? stringOf(locale.fallbackLocale) : undefined;
    return [{ code, displayName: label, fallbacks: fallback ? [fallback] : [] }];
  });
  const defaultLocale = stringOf(localization.defaultLocale) ?? locales[0]?.code ?? "en";
  if (locales.length === 0)
    locales.push({ code: defaultLocale, displayName: defaultLocale, fallbacks: [] });
  return { schema: builder.build(), collections, uploads, locales, defaultLocale };
}

/** The models a Payload config's collections and globals map to. */
export function payloadSchema(config: unknown): SchemaMapping {
  const warnings = new Warnings();
  return { schema: mapSchema(config, warnings).schema, warnings: warnings.list() };
}

/** Reads a Payload site's content (from its REST API or a JSON dump) into a bundle. */
export async function importPayload(options: PayloadOptions): Promise<ImportResult> {
  const warnings = new Warnings();
  const { schema, collections, uploads, locales, defaultLocale } = mapSchema(
    options.config,
    warnings,
  );
  const localized = isRecord(options.config) && isRecord(options.config.localization);
  const base = options.url?.replace(/\/+$/, "") ?? "";
  const fetchImpl = options.fetch ?? fetch;
  const get = async (path: string): Promise<unknown> => {
    const token = options.token ?? "";
    const response = await fetchImpl(`${base}${path}`, {
      headers: {
        Accept: "application/json",
        ...(token ? { Authorization: token.includes(" ") ? token : `Bearer ${token}` } : {}),
      },
    });
    if (!response.ok) throw new Error(`Payload answered ${response.status} for ${path}`);
    return await response.json();
  };
  const dump = isRecord(options.dump) ? options.dump : undefined;
  if (!dump && !options.url) throw new Error("Give the Payload server's URL or a JSON dump");

  /** A collection's documents, or a global's one document; drafts when `draft`. */
  const read = async (
    slug: string,
    global: boolean,
    draft: boolean,
  ): Promise<Record<string, unknown>[]> => {
    if (dump) {
      const source = global
        ? [isRecord(dump.globals) ? dump.globals[slug] : undefined]
        : arrayOf(isRecord(dump.collections) ? dump.collections[slug] : undefined);
      return source.filter(isRecord);
    }
    const params = new URLSearchParams({
      depth: "0",
      ...(localized ? { locale: "all" } : {}),
      ...(draft ? { draft: "true" } : {}),
    });
    if (global) {
      const doc = await get(`/api/globals/${slug}?${params}`);
      return isRecord(doc) ? [doc] : [];
    }
    const docs: Record<string, unknown>[] = [];
    for (let page = 1; ; page++) {
      params.set("limit", String(options.pageSize ?? 100));
      params.set("page", String(page));
      const body = await get(`/api/${slug}?${params}`);
      docs.push(...arrayOf(isRecord(body) ? body.docs : undefined).filter(isRecord));
      if (!isRecord(body) || body.hasNextPage !== true) break;
    }
    return docs;
  };

  const idOf = (relationTo: string, value: unknown): string | undefined => {
    if (isRecord(value)) {
      // Polymorphic `{ relationTo, value }`, or a populated document.
      if (typeof value.relationTo === "string") return idOf(value.relationTo, value.value);
      return idOf(relationTo, value.id);
    }
    return typeof value === "string" || typeof value === "number"
      ? `${relationTo}:${value}`
      : undefined;
  };

  /**
   * A row's fields as read in `locale`: a value Payload keeps per locale (`locale=all` reads it
   * as `{ <locale>: value }`) gives that locale's, except inside a localized field, whose whole
   * value already is one locale's.
   */
  const convertFields = (
    component: MappedComponent,
    row: Record<string, unknown>,
    locale: string,
    inLocalized: boolean,
  ) => {
    const data: Record<string, unknown> = {};
    for (const [name, mapped] of component.fields) {
      const value = row[name];
      const perLocale = localized && mapped.localized && !inLocalized && isRecord(value);
      const converted = convertValue(
        mapped,
        perLocale ? value[locale] : value,
        locale,
        inLocalized || mapped.localized,
      );
      if (converted !== undefined) data[mapped.field.apiId] = converted;
    }
    return data;
  };

  const convertValue = (
    mapped: MappedField,
    value: unknown,
    locale: string,
    inLocalized: boolean,
  ): unknown => {
    if (value === null || value === undefined) return undefined;
    const { field } = mapped;
    const one = (item: unknown): unknown => {
      switch (field.type) {
        case "reference":
        case "asset":
          return idOf(mapped.relationTo[0] ?? "", item);
        case "richText":
          return lexicalToRichText(item, warnings);
        case "enum":
          return mapped.values?.get(String(item));
        case "location":
          return Array.isArray(item) && typeof item[0] === "number" && typeof item[1] === "number"
            ? coerceScalar("location", { lat: item[1], lng: item[0] })
            : coerceScalar("location", item);
        case "component": {
          if (!isRecord(item)) return undefined;
          const component = mapped.blocks
            ? mapped.blocks.get(String(item.blockType))
            : mapped.component;
          // Array rows and blocks have ids, which keep a shared row's translations together.
          const id = typeof item.id === "string" && ITEM_ID_PATTERN.test(item.id) ? item.id : "";
          return component
            ? {
                ...(id ? { id } : {}),
                component: component.model.apiId,
                data: convertFields(component, item, locale, inLocalized),
              }
            : undefined;
        }
        default:
          return coerceScalar(field.type, item);
      }
    };
    if (field.list) {
      const items = arrayOf(value)
        .map(one)
        .filter((item) => item !== undefined);
      return items.length > 0 ? items : undefined;
    }
    return one(value);
  };

  const entries: BundleEntry[] = [];
  for (const collection of collections) {
    // Which stages each read's documents are in. With drafts, Payload answers never-published
    // documents with `_status: "draft"` when asked for the published version.
    const passes: { draft: boolean; stages: (doc: Record<string, unknown>) => string[] }[] = dump
      ? [{ draft: true, stages: (doc) => (doc._status === "draft" ? [DRAFT] : [DRAFT, PUBLISHED]) }]
      : collection.drafts
        ? [
            { draft: true, stages: () => [DRAFT] },
            { draft: false, stages: (doc) => (doc._status === "draft" ? [] : [PUBLISHED]) },
          ]
        : [{ draft: false, stages: () => [DRAFT, PUBLISHED] }];
    const byId = new Map<string, BundleEntry>();
    for (const pass of passes) {
      for (const doc of await read(collection.slug, collection.global, pass.draft)) {
        const id = collection.global ? `global:${collection.slug}` : idOf(collection.slug, doc.id);
        if (!id) continue;
        let entry = byId.get(id);
        if (!entry) {
          entry = {
            id,
            model: collection.model.apiId,
            ...(typeof doc.createdAt === "string" ? { createdAt: doc.createdAt } : {}),
            ...(typeof doc.updatedAt === "string" ? { updatedAt: doc.updatedAt } : {}),
            documents: {},
          };
          byId.set(id, entry);
          entries.push(entry);
        }
        for (const stage of pass.stages(doc)) {
          // Each locale's view of the document; the bundle keeps what they share once.
          const views = Object.fromEntries(
            (localized ? locales.map((locale) => locale.code) : [defaultLocale]).map((locale) => [
              locale,
              convertFields(collection, doc, locale, false),
            ]),
          );
          entry.documents[stage] = bundleStageDocuments(
            schema,
            collection.model,
            views,
            defaultLocale,
            entry.id,
          );
        }
      }
    }
  }

  const assets: BundleAsset[] = [];
  for (const slug of uploads) {
    for (const doc of await read(slug, false, false)) {
      const id = idOf(slug, doc.id);
      const url = stringOf(doc.url);
      if (!id || !url) continue;
      const alt = isRecord(doc.alt) ? stringOf(doc.alt[defaultLocale]) : stringOf(doc.alt);
      assets.push({
        id,
        fileName: stringOf(doc.filename) ?? id,
        mimeType: stringOf(doc.mimeType) ?? "application/octet-stream",
        url: url.startsWith("/") ? `${base}${url}` : url,
        ...(typeof doc.filesize === "number" ? { size: doc.filesize } : {}),
        ...(typeof doc.width === "number" ? { width: doc.width } : {}),
        ...(typeof doc.height === "number" ? { height: doc.height } : {}),
        alt: alt ? { [defaultLocale]: alt } : {},
        title: {},
      });
    }
  }

  return {
    bundle: makeBundle({
      source: { kind: "payload", id: `payload:${base || "dump"}` },
      schema,
      environment: { defaultLocale, locales, stages: DEFAULT_STAGES },
      entries,
      assets,
    }),
    warnings: warnings.list(),
  };
}
