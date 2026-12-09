export const FIELD_TYPES = [
  "string",
  "text",
  "markdown",
  "slug",
  "richText",
  "int",
  "float",
  "boolean",
  "date",
  "datetime",
  "json",
  "color",
  "location",
  "enum",
  "reference",
  "component",
  "email",
  "url",
  "asset",
  // Taxonomies (MOD-07/FT-17): a term (or terms) of one taxonomy, stored as term ids.
  "taxonomy",
  // Remote content (FT-18/FT-21, docs/REMOTE-CONTENT.md): `remote` stores nothing and resolves
  // through a remote source at query time; `externalReference` stores `{ source, type, id }`.
  "remote",
  "externalReference",
] as const;

export type FieldType = (typeof FIELD_TYPES)[number];

type TypeFlags = Partial<Record<FieldType, true>>;

/** Types whose values can be written to the `fieldIndex` table (filter and sort). */
export const INDEXABLE_TYPES: TypeFlags = {
  string: true,
  slug: true,
  email: true,
  url: true,
  int: true,
  float: true,
  boolean: true,
  date: true,
  datetime: true,
  enum: true,
  taxonomy: true,
};

export const UNIQUE_CAPABLE_TYPES: TypeFlags = {
  string: true,
  slug: true,
  email: true,
  url: true,
  int: true,
  float: true,
  date: true,
  datetime: true,
};

export const SEARCHABLE_TYPES: TypeFlags = {
  string: true,
  text: true,
  markdown: true,
  slug: true,
  richText: true,
};

/**
 * Types that can't be localized. Component fields can (docs/LOCALIZATION.md): a localized one
 * holds a whole value per locale, a shared one per-locale values of its localized inner fields.
 */
export const NON_LOCALIZABLE_TYPES: TypeFlags = {
  reference: true,
  // A remote field has no stored value; `{{locale}}` in its request reads per locale instead.
  remote: true,
};
