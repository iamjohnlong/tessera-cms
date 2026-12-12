/**
 * `wfs`: a review workflow's step (the backend's workflows). `tax`/`trm`: taxonomies and terms.
 * `rsc`: a remote source (docs/REMOTE-CONTENT.md). `cmp`: a component item in entry data
 * (docs/LOCALIZATION.md).
 */
export type IdPrefix = "mdl" | "fld" | "enm" | "val" | "grp" | "wfs" | "tax" | "trm" | "rsc" | "cvl" | "cmp";
/** Stable id for a schema element or component item: `${prefix}_` plus 12 chars of [a-z0-9]. */
export declare function newId(prefix: IdPrefix): string;
export declare const API_ID_PATTERN: RegExp;
/** Names the content API generates on every entry; user fields can't take them. */
export declare const RESERVED_FIELD_API_IDS: readonly string[];
/** Type names the GraphQL API reserves, including the built-in scalars and object types. */
export declare const RESERVED_MODEL_API_IDS: readonly string[];
