import type { FieldDef, ModelDef } from "./schemaTypes";

/**
 * Hierarchies (MOD-16, docs/TAXONOMIES.md): entries of a hierarchical model have an optional
 * parent entry of the same model and an order among their siblings.
 */

/** Fields the content API adds to entries of hierarchical models; user fields can't take them. */
export const HIERARCHY_FIELD_API_IDS: readonly string[] = [
  "parent",
  "children",
  "ancestors",
  "path",
];

/** An entry has at most this many ancestors. */
export const MAX_HIERARCHY_DEPTH = 32;

/** The field whose values build an entry's path: the model's first single slug field. */
export function hierarchySlugField(model: ModelDef): FieldDef | undefined {
  return model.fields.find((field) => field.type === "slug" && !field.list);
}

/** `/docs/guides/install` from the slugs of the ancestors (root first) and the entry. */
export function joinPath(slugs: readonly string[]): string {
  return `/${slugs.join("/")}`;
}
