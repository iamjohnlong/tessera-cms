const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/**
 * `wfs`: a review workflow's step (the backend's workflows). `tax`/`trm`: taxonomies and terms.
 * `rsc`: a remote source (docs/REMOTE-CONTENT.md). `cmp`: a component item in entry data
 * (docs/LOCALIZATION.md).
 */
export type IdPrefix =
  | "mdl"
  | "fld"
  | "enm"
  | "val"
  | "grp"
  | "wfs"
  | "tax"
  | "trm"
  | "rsc"
  // A custom validator (FS-07, docs/CUSTOM-VALIDATORS.md).
  | "cvl"
  | "cmp";

/** Stable id for a schema element or component item: `${prefix}_` plus 12 chars of [a-z0-9]. */
export function newId(prefix: IdPrefix): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  let id = `${prefix}_`;
  for (const byte of bytes) id += ID_ALPHABET.charAt(byte % ID_ALPHABET.length);
  return id;
}

export const API_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

/** Names the content API generates on every entry; user fields can't take them. */
export const RESERVED_FIELD_API_IDS: readonly string[] = [
  "id",
  "createdAt",
  "updatedAt",
  "publishedAt",
  "createdBy",
  "updatedBy",
  "publishedBy",
  "stage",
  "locale",
  "localizations",
  "documentInStages",
  "history",
  "versions",
  "scheduledIn",
  "status",
  "__typename",
];

/** Type names the GraphQL API reserves, including the built-in scalars and object types. */
export const RESERVED_MODEL_API_IDS: readonly string[] = [
  "Query",
  "Mutation",
  "Subscription",
  "Asset",
  "User",
  "Node",
  "Locale",
  "Stage",
  "Date",
  "DateTime",
  "Json",
  "Location",
  // Color fields' output types (FT-10).
  "Color",
  "ColorRgba",
  "RichText",
  "Assets",
  "AssetTransform",
  "FocalPoint",
  "ImageFit",
  "ImageFormat",
  "AssetKind",
  // The change feed: its types, and `Changes` as a plural would shadow the `changes` query.
  "ContentChange",
  "ContentChangePage",
  "Changes",
  // Taxonomy fields resolve to this shared type (docs/TAXONOMIES.md).
  "TaxonomyTerm",
  // Connections and entry versions (API-01, PUB-03): their shared types.
  "PageInfo",
  "Aggregate",
  "EntryVersion",
  "EntryVersionData",
  // Geo queries on location fields (docs/GEO.md): their input types.
  "LocationInput",
  "LocationDistanceInput",
  "LocationBoundsInput",
];
