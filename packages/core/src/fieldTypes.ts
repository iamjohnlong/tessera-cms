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

export const NON_LOCALIZABLE_TYPES: TypeFlags = {
  reference: true,
  component: true,
};
