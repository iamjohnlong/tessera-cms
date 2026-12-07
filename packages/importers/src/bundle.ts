import { type SchemaSnapshot, schemaSnapshotV } from "@tessera/core";
import { validate } from "convex-helpers/validators";
import { isRecord } from "./guards";

/**
 * The Tessera export bundle, format version 1: a directory or .zip holding
 *
 * - `manifest.json`: the format and its version, where the content came from, and counts;
 * - `schema.json`: the schema snapshot, with stable model, field and enumeration ids;
 * - `environment.json`: the locales (with fallbacks) and stages;
 * - `entries.jsonl`: one entry per line, with all its documents by stage and locale;
 * - `assets.jsonl`: one asset per line; its file is `assets/<sha256>` (hex) when included.
 *
 * Entry data is keyed by field apiId, like the content APIs: references and rich text embeds
 * hold the source's entry ids, asset fields its asset ids, enums value apiIds, and components
 * `{ component: <apiId>, data }`. Importing remaps the ids to the entries it creates.
 */

export const BUNDLE_FORMAT = "tessera-bundle";
export const BUNDLE_VERSION = 1;

/** The locale of an entry's locale-neutral document, holding its non-localized fields. */
export const NEUTRAL_LOCALE = "*";

export interface BundleManifest {
  format: typeof BUNDLE_FORMAT;
  version: number;
  /** ISO date-time of the export. */
  createdAt: string;
  source: {
    /** `tessera`, or the importer that made the bundle: `contentful`, `wordpress`, … */
    kind: string;
    /**
     * Names the source across imports; with an entry's id it is the key an import remembers
     * what it created under, so importing the same bundle again resumes instead of duplicating.
     */
    id: string;
    project?: string;
    environment?: string;
    schemaVersion?: number;
  };
  counts: { models: number; enumerations: number; entries: number; assets: number };
}

export interface BundleLocale {
  code: string;
  displayName: string;
  fallbacks: string[];
}

export interface BundleEnvironment {
  defaultLocale: string;
  locales: BundleLocale[];
  stages: { apiId: string; displayName: string; color?: string }[];
}

/** Data of one document, keyed by field apiId. */
export type DocumentData = Record<string, unknown>;

export interface BundleEntry {
  /** The entry's id in the source. */
  id: string;
  /** The model's apiId. */
  model: string;
  /** ISO date-times, informational. */
  createdAt?: string;
  updatedAt?: string;
  /**
   * Stage → locale → data. Locale `*` holds the non-localized fields and must be there for every
   * stage the entry is in; the locale codes hold the localized fields.
   */
  documents: Record<string, Record<string, DocumentData>>;
}

export interface BundleAsset {
  /** The asset's id in the source, as entries' asset fields hold it. */
  id: string;
  fileName: string;
  mimeType: string;
  size?: number;
  /** Hex SHA-256 of the file; the file is at `file` (`assets/<sha256>`). */
  sha256?: string;
  /** The file's path in the bundle. */
  file?: string;
  /** Where to download the file when the bundle doesn't hold it. */
  url?: string;
  width?: number;
  height?: number;
  focalPoint?: { x: number; y: number };
  /** Alt text and title, by locale code. */
  alt: Record<string, string>;
  title: Record<string, string>;
}

export interface Bundle {
  manifest: BundleManifest;
  schema: SchemaSnapshot;
  environment: BundleEnvironment;
  entries: BundleEntry[];
  assets: BundleAsset[];
  /** Files by path in the bundle, such as `assets/<sha256>`. */
  files: Record<string, Uint8Array>;
}

/** A bundle that can't be read: what is wrong, and in which file. */
export class BundleError extends Error {}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function makeManifest(
  source: BundleManifest["source"],
  parts: Pick<Bundle, "schema" | "entries" | "assets">,
): BundleManifest {
  return {
    format: BUNDLE_FORMAT,
    version: BUNDLE_VERSION,
    createdAt: new Date().toISOString(),
    source,
    counts: {
      models: parts.schema.models.length,
      enumerations: parts.schema.enumerations.length,
      entries: parts.entries.length,
      assets: parts.assets.length,
    },
  };
}

const jsonl = (rows: readonly unknown[]) => rows.map((row) => `${JSON.stringify(row)}\n`).join("");

/** The bundle as files by path, ready to zip or write to a directory. */
export function bundleFiles(bundle: Bundle): Record<string, Uint8Array> {
  const manifest = makeManifest(bundle.manifest.source, bundle);
  return {
    "manifest.json": encoder.encode(`${JSON.stringify(manifest, null, 2)}\n`),
    "schema.json": encoder.encode(`${JSON.stringify(bundle.schema, null, 2)}\n`),
    "environment.json": encoder.encode(`${JSON.stringify(bundle.environment, null, 2)}\n`),
    "entries.jsonl": encoder.encode(jsonl(bundle.entries)),
    "assets.jsonl": encoder.encode(jsonl(bundle.assets)),
    ...bundle.files,
  };
}

function parseJson(files: Record<string, Uint8Array>, path: string): unknown {
  const bytes = files[path];
  if (!bytes) throw new BundleError(`The bundle has no ${path}`);
  try {
    return JSON.parse(decoder.decode(bytes));
  } catch (error) {
    throw new BundleError(`${path} isn't valid JSON: ${(error as Error).message}`);
  }
}

function parseJsonl(files: Record<string, Uint8Array>, path: string): unknown[] {
  const bytes = files[path];
  if (!bytes) return [];
  return decoder
    .decode(bytes)
    .split("\n")
    .flatMap((line, index) => {
      if (!line.trim()) return [];
      try {
        return [JSON.parse(line)];
      } catch {
        throw new BundleError(`${path} line ${index + 1} isn't valid JSON`);
      }
    });
}

/** Reads a bundle from its files, checking the format, version and the shape of each part. */
export function readBundle(files: Record<string, Uint8Array>): Bundle {
  const manifest = parseJson(files, "manifest.json");
  if (!isRecord(manifest) || manifest.format !== BUNDLE_FORMAT) {
    throw new BundleError("manifest.json isn't a Tessera bundle manifest");
  }
  if (typeof manifest.version !== "number" || manifest.version > BUNDLE_VERSION) {
    throw new BundleError(
      `The bundle is format version ${String(manifest.version)}; this version of Tessera reads up to ${BUNDLE_VERSION}`,
    );
  }
  if (!isRecord(manifest.source) || typeof manifest.source.id !== "string") {
    throw new BundleError("manifest.json has no source id");
  }
  const schema = parseJson(files, "schema.json");
  if (!validate(schemaSnapshotV, schema)) {
    throw new BundleError("schema.json isn't a Tessera schema snapshot");
  }
  const environment = parseJson(files, "environment.json");
  if (
    !isRecord(environment) ||
    typeof environment.defaultLocale !== "string" ||
    !Array.isArray(environment.locales) ||
    !Array.isArray(environment.stages)
  ) {
    throw new BundleError("environment.json needs defaultLocale, locales and stages");
  }
  const entries = parseJsonl(files, "entries.jsonl");
  for (const [index, entry] of entries.entries()) {
    if (
      !isRecord(entry) ||
      typeof entry.id !== "string" ||
      typeof entry.model !== "string" ||
      !isRecord(entry.documents)
    ) {
      throw new BundleError(`entries.jsonl line ${index + 1} needs id, model and documents`);
    }
  }
  const assets = parseJsonl(files, "assets.jsonl");
  for (const [index, asset] of assets.entries()) {
    if (
      !isRecord(asset) ||
      typeof asset.id !== "string" ||
      typeof asset.fileName !== "string" ||
      typeof asset.mimeType !== "string"
    ) {
      throw new BundleError(`assets.jsonl line ${index + 1} needs id, fileName and mimeType`);
    }
  }
  const assetFiles = Object.fromEntries(
    Object.entries(files).filter(([path]) => path.startsWith("assets/")),
  );
  return {
    manifest: manifest as unknown as BundleManifest,
    schema,
    environment: environment as unknown as BundleEnvironment,
    entries: entries as BundleEntry[],
    assets: assets as BundleAsset[],
    files: assetFiles,
  };
}

/** Hex SHA-256 of bytes. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Adds an asset's file to the bundle under `assets/<sha256>`, setting its hash, path and size;
 * the same file added twice is stored once.
 */
export async function addAssetFile(
  bundle: Pick<Bundle, "files">,
  asset: BundleAsset,
  bytes: Uint8Array,
): Promise<void> {
  const sha256 = await sha256Hex(bytes);
  const path = `assets/${sha256}`;
  bundle.files[path] = bytes;
  asset.sha256 = sha256;
  asset.file = path;
  asset.size = bytes.byteLength;
}

/**
 * Moves asset files an importer added under other paths to `assets/<sha256>`, setting each
 * asset's hash and size, as the format wants before the bundle is written.
 */
export async function finalizeAssetFiles(bundle: Bundle): Promise<void> {
  const files: Record<string, Uint8Array> = {};
  for (const asset of bundle.assets) {
    const bytes = asset.file ? bundle.files[asset.file] : undefined;
    if (bytes) await addAssetFile({ files }, asset, bytes);
  }
  bundle.files = files;
}
