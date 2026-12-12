import {
  applyOps,
  diffSchemas,
  EMPTY_SNAPSHOT,
  type FieldDef,
  type SchemaSnapshot,
} from "@tessera-cms/core";
import {
  type Bundle,
  type BundleAsset,
  type BundleEntry,
  type BundleEnvironment,
  type BundleManifest,
  makeManifest,
  NEUTRAL_LOCALE,
} from "./bundle";

/** A converted export: the bundle, and what couldn't be carried over. */
export interface ImportResult {
  bundle: Bundle;
  warnings: string[];
}

/** The schema an importer maps a source's content model to, for proposing it on its own. */
export interface SchemaMapping {
  schema: SchemaSnapshot;
  warnings: string[];
}

/** Talks to a source's API; tests pass a fake. */
export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export const DRAFT = "DRAFT";
export const PUBLISHED = "PUBLISHED";

export const DEFAULT_STAGES: BundleEnvironment["stages"] = [
  { apiId: DRAFT, displayName: "Draft" },
  { apiId: PUBLISHED, displayName: "Published" },
];

/** Puts `value` in the entry's document for `stage`: the locale's, or `*` when not localized. */
export function setValue(
  entry: BundleEntry,
  stage: string,
  field: FieldDef,
  locale: string,
  value: unknown,
): void {
  entry.documents[stage] ??= { [NEUTRAL_LOCALE]: {} };
  const documents = entry.documents[stage];
  const key = field.localized ? locale : NEUTRAL_LOCALE;
  const data = documents[key] ?? {};
  documents[key] = data;
  data[field.apiId] = value;
}

/** Copies an entry's documents in `from` to `to` (an entry published as it is drafted). */
export function copyStage(entry: BundleEntry, from: string, to: string): void {
  const documents = entry.documents[from];
  if (documents) entry.documents[to] = structuredClone(documents);
}

/**
 * Checks that the mapped schema is valid, as applying it to an empty environment would, so a
 * mapping bug shows here and not halfway through an import.
 */
export function checkSchema(schema: SchemaSnapshot): SchemaSnapshot {
  applyOps(EMPTY_SNAPSHOT, diffSchemas(EMPTY_SNAPSHOT, schema));
  return schema;
}

export function makeBundle(args: {
  source: BundleManifest["source"];
  schema: SchemaSnapshot;
  environment: BundleEnvironment;
  entries: BundleEntry[];
  assets: BundleAsset[];
}): Bundle {
  const schema = checkSchema(args.schema);
  // Every stage an entry is in has its neutral document.
  for (const entry of args.entries) {
    for (const documents of Object.values(entry.documents)) documents[NEUTRAL_LOCALE] ??= {};
  }
  return {
    manifest: makeManifest(args.source, { ...args, schema }),
    schema,
    environment: args.environment,
    entries: args.entries,
    assets: args.assets,
    files: {},
  };
}
