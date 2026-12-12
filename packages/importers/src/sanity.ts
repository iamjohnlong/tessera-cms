import { ITEM_ID_PATTERN } from "@tessera-cms/core";
import type { BundleAsset, BundleEntry } from "./bundle";
import { isRecord, stringOf } from "./guards";
import {
  DEFAULT_STAGES,
  DRAFT,
  type ImportResult,
  makeBundle,
  PUBLISHED,
  type SchemaMapping,
} from "./importer";
import { Inference, type InferRules, type InferredType, type Shape } from "./infer";
import { bundleStageDocuments } from "./localizedDocuments";
import { portableTextToRichText } from "./richText";
import { coerceScalar, jsonValue, Warnings } from "./values";

/**
 * Sanity: a dataset export (`sanity dataset export`), as its `data.ndjson` and, from the
 * tarball, the asset files. The schema is inferred from the documents: every `_type` becomes a
 * model, named object types components, references, slugs, images and geopoints their Tessera
 * kinds, and Portable Text rich text. `drafts.<id>` documents are the drafts of `<id>`.
 * Internationalized arrays (`sanity-plugin-internationalized-array`: `[{ _key: "de", value }]`)
 * become localized fields wherever they are: inside an object or array item they're localized
 * inner fields of a shared component (items keep their `_key` as id), and an internationalized
 * array of objects is a component field with items per locale.
 */

export interface SanityOptions {
  /** The default locale; datasets don't say. Default `en`, else the first one content has. */
  locale?: string;
  /** Asset files from the export tarball by path, such as `images/<hash>-1600x900.jpg`. */
  files?: Record<string, Uint8Array>;
  /** Names the dataset across imports, like `sanity:<projectId>/<dataset>`. */
  sourceId?: string;
}

/** An internationalized array's values by locale (its items' `_key`); undefined for others. */
function localizedValues(value: unknown): Record<string, unknown> | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const byLocale: Record<string, unknown> = {};
  for (const item of value) {
    if (
      !isRecord(item) ||
      typeof item._key !== "string" ||
      typeof item._type !== "string" ||
      !/^internationalizedArray\w*Value$/.test(item._type)
    ) {
      return undefined;
    }
    byLocale[item._key] = item.value;
  }
  return byLocale;
}

const ASSET_TYPES: Record<string, true> = { "sanity.imageAsset": true, "sanity.fileAsset": true };

const isSystem = (document: Record<string, unknown>) => {
  const type = stringOf(document._type) ?? "";
  const id = stringOf(document._id) ?? "";
  return type.startsWith("sanity.") || type.startsWith("system.") || id.startsWith("_.");
};

const publishedId = (id: string) => id.replace(/^drafts\./, "");

/** The id an image or file value's asset has: its asset document, or its file in the tarball. */
function assetIdOf(value: Record<string, unknown>): string | undefined {
  if (typeof value._sanityAsset === "string")
    return value._sanityAsset.replace(/^\w+@file:\/\/\.\//, "");
  return isRecord(value.asset) ? stringOf(value.asset._ref) : undefined;
}

function rulesFor(typeOfId: Map<string, string>): InferRules {
  return {
    skipKey: (key) => key.startsWith("_"),
    localizedValues,
    isRichText: (value) => value.some((item) => isRecord(item) && item._type === "block"),
    objectShape: (value): Shape | undefined => {
      switch (value._type) {
        case "slug":
          return { kind: "scalar", type: "slug" };
        case "geopoint":
          return { kind: "scalar", type: "location" };
        case "reference": {
          const target =
            typeof value._ref === "string" ? typeOfId.get(publishedId(value._ref)) : undefined;
          return { kind: "reference", targets: new Set(target ? [target] : []) };
        }
        case "image":
        case "file":
          return { kind: "asset", image: value._type === "image" };
      }
      if (typeof value._sanityAsset === "string") {
        return { kind: "asset", image: value._sanityAsset.startsWith("image@") };
      }
      return undefined;
    },
    componentName: (parent, key, value) =>
      typeof value._type === "string" && value._type !== "object"
        ? value._type
        : `${parent}${key.charAt(0).toUpperCase()}${key.slice(1)}`,
  };
}

interface Parsed {
  documents: Record<string, unknown>[];
  assets: Record<string, unknown>[];
  inference: Inference;
}

function parse(ndjson: string): Parsed {
  const all = ndjson
    .split("\n")
    .filter((line) => line.trim())
    .map((line, index) => {
      try {
        return JSON.parse(line) as unknown;
      } catch {
        throw new Error(`Line ${index + 1} of the Sanity export isn't JSON`);
      }
    })
    .filter(isRecord);
  const assets = all.filter((document) => ASSET_TYPES[String(document._type)]);
  const documents = all.filter(
    (document) =>
      !isSystem(document) &&
      typeof document._id === "string" &&
      typeof document._type === "string" &&
      !document._id.startsWith("versions."),
  );
  const typeOfId = new Map(
    documents.map((document) => [publishedId(String(document._id)), String(document._type)]),
  );
  const inference = new Inference(rulesFor(typeOfId));
  for (const document of documents) inference.addDocument(String(document._type), document);
  return { documents, assets, inference };
}

/** The models a Sanity dataset export infers, without the content. */
export function sanitySchema(ndjson: string): SchemaMapping {
  return { schema: parse(ndjson).inference.build().builder.build(), warnings: [] };
}

/** Converts a Sanity dataset export into a bundle. */
export function importSanity(ndjson: string, options: SanityOptions = {}): ImportResult {
  const warnings = new Warnings();
  const { documents, assets: assetDocuments, inference } = parse(ndjson);
  const { types, builder } = inference.build();
  const schema = builder.build();
  // The locales internationalized arrays have, the default one first.
  const seen = new Set<string>();
  (function collect(value: unknown) {
    const perLocale = localizedValues(value);
    for (const code of Object.keys(perLocale ?? {})) seen.add(code);
    if (Array.isArray(value)) value.forEach(collect);
    else if (isRecord(value)) Object.values(value).forEach(collect);
  })(documents);
  const locale =
    options.locale ?? (seen.has("en") || seen.size === 0 ? "en" : [...seen][0]) ?? "en";
  const locales = [locale, ...[...seen].filter((code) => code !== locale).sort()];

  /** A document or object's fields as read in `inLocale`. */
  const convert = (type: InferredType, row: Record<string, unknown>, inLocale: string) => {
    const data: Record<string, unknown> = {};
    for (const [key, { field, shape }] of type.fields) {
      const value = field.localized ? localizedValues(row[key])?.[inLocale] : row[key];
      if (value === null || value === undefined) continue;
      const one = (item: unknown): unknown => {
        switch (shape.kind) {
          case "scalar":
            return coerceScalar(
              field.type,
              field.type === "slug" && isRecord(item) ? item.current : item,
            );
          case "reference":
            return isRecord(item) && typeof item._ref === "string"
              ? publishedId(item._ref)
              : undefined;
          case "asset":
            return isRecord(item) ? assetIdOf(item) : undefined;
          case "component": {
            if (!isRecord(item)) return undefined;
            const name =
              typeof item._type === "string" && types.has(item._type)
                ? item._type
                : `${type.model.apiId}${key.charAt(0).toUpperCase()}${key.slice(1)}`;
            const component = types.get(name);
            // Array items' `_key` keeps a shared item's translations together.
            const id =
              typeof item._key === "string" && ITEM_ID_PATTERN.test(item._key) ? item._key : "";
            return component
              ? {
                  ...(id ? { id } : {}),
                  component: component.model.apiId,
                  data: convert(component, item, inLocale),
                }
              : undefined;
          }
          case "richText":
            return portableTextToRichText(item, warnings);
          case "json":
            return jsonValue(item);
        }
      };
      const converted =
        field.list && Array.isArray(value)
          ? value.map(one).filter((item) => item !== undefined)
          : shape.kind === "richText" || shape.kind === "json" || !Array.isArray(value)
            ? one(value)
            : undefined;
      if (converted !== undefined) data[field.apiId] = converted;
    }
    return data;
  };

  const entries = new Map<string, BundleEntry>();
  // Published documents first, so a draft knows whether its entry is published.
  const ordered = [...documents].sort(
    (a, b) =>
      Number(String(a._id).startsWith("drafts.")) - Number(String(b._id).startsWith("drafts.")),
  );
  for (const document of ordered) {
    const rawId = String(document._id);
    const id = publishedId(rawId);
    const type = types.get(String(document._type));
    if (!type) continue;
    let entry = entries.get(id);
    if (!entry) {
      entry = {
        id,
        model: type.model.apiId,
        ...(typeof document._createdAt === "string" ? { createdAt: document._createdAt } : {}),
        ...(typeof document._updatedAt === "string" ? { updatedAt: document._updatedAt } : {}),
        documents: {},
      };
      entries.set(id, entry);
    }
    const stages = rawId.startsWith("drafts.") ? [DRAFT] : [PUBLISHED, DRAFT];
    // Each locale's view of the document; the bundle keeps what they share once.
    const views = Object.fromEntries(locales.map((code) => [code, convert(type, document, code)]));
    const stageDocuments = bundleStageDocuments(schema, type.model, views, locale, id);
    // A draft document replaces the published one's content as the entry's draft.
    for (const stage of stages) entry.documents[stage] = structuredClone(stageDocuments);
  }

  const assets: BundleAsset[] = [];
  const files: Record<string, Uint8Array> = {};
  for (const asset of assetDocuments) {
    const id = stringOf(asset._id);
    const url = stringOf(asset.url);
    if (!id || !url) continue;
    const metadata = isRecord(asset.metadata) ? asset.metadata : {};
    const dimensions = isRecord(metadata.dimensions) ? metadata.dimensions : {};
    const title = stringOf(asset.title);
    const alt = stringOf(asset.altText);
    assets.push({
      id,
      fileName: stringOf(asset.originalFilename) ?? id,
      mimeType: stringOf(asset.mimeType) ?? "application/octet-stream",
      url,
      ...(typeof asset.size === "number" ? { size: asset.size } : {}),
      ...(typeof dimensions.width === "number" ? { width: dimensions.width } : {}),
      ...(typeof dimensions.height === "number" ? { height: dimensions.height } : {}),
      title: title ? { [locale]: title } : {},
      alt: alt ? { [locale]: alt } : {},
    });
  }
  // Tarball exports point at their files instead of asset documents.
  const tarballPaths = new Set(
    documents.flatMap(function collect(value: unknown): string[] {
      if (Array.isArray(value)) return value.flatMap(collect);
      if (!isRecord(value)) return [];
      const path = typeof value._sanityAsset === "string" ? assetIdOf(value) : undefined;
      return [...(path ? [path] : []), ...Object.values(value).flatMap(collect)];
    }),
  );
  for (const path of tarballPaths) {
    const bytes = options.files?.[path];
    if (!bytes) {
      warnings.add("An asset file referenced by the export isn't in it");
      continue;
    }
    const fileName = path.split("/").at(-1) ?? path;
    const extension = fileName.split(".").at(-1)?.toLowerCase() ?? "";
    files[`assets/sanity/${path}`] = bytes;
    assets.push({
      id: path,
      fileName,
      mimeType: path.startsWith("images/")
        ? `image/${extension === "jpg" ? "jpeg" : extension}`
        : "application/octet-stream",
      file: `assets/sanity/${path}`,
      size: bytes.byteLength,
      title: {},
      alt: {},
    });
  }

  const bundle = makeBundle({
    source: { kind: "sanity", id: options.sourceId ?? "sanity:dataset" },
    schema,
    environment: {
      defaultLocale: locale,
      locales: locales.map((code) => ({
        code,
        displayName: code,
        fallbacks: code === locale ? [] : [locale],
      })),
      stages: DEFAULT_STAGES,
    },
    entries: [...entries.values()],
    assets,
  });
  Object.assign(bundle.files, files);
  return { bundle, warnings: warnings.list() };
}
