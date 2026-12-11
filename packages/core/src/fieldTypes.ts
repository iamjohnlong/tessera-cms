export const FIELD_TYPES = [
  "string",
  "text",
  "markdown",
  // Code (FT-19): source text in one language (`config.codeLanguage`), stored as a string.
  "code",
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

/**
 * Types a filterable field of which is indexed by position instead (FT-11, docs/GEO.md): its
 * points go to the geospatial index, for radius and bounding-box filters and distance order.
 */
export const GEO_INDEXABLE_TYPES: TypeFlags = {
  location: true,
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
  code: true,
};

/**
 * Languages a code field can hold (`config.codeLanguage`): what the Studio highlights, and a
 * hint for frontends. `plaintext` (no highlighting) is what a field without one holds.
 */
export const CODE_LANGUAGES = [
  "plaintext",
  "bash",
  "c",
  "cpp",
  "csharp",
  "css",
  "dockerfile",
  "go",
  "graphql",
  "html",
  "java",
  "javascript",
  "json",
  "jsx",
  "kotlin",
  "markdown",
  "python",
  "ruby",
  "rust",
  "sql",
  "swift",
  "toml",
  "tsx",
  "typescript",
  "yaml",
] as const;

export type CodeLanguage = (typeof CODE_LANGUAGES)[number];

/**
 * Display names of the code languages, looked up by `config.codeLanguage`. `plaintext` has none:
 * the UI shows its own translated "Plain text".
 */
export const CODE_LANGUAGE_LABELS: Readonly<Record<string, string>> = {
  bash: "Bash",
  c: "C",
  cpp: "C++",
  csharp: "C#",
  css: "CSS",
  dockerfile: "Dockerfile",
  go: "Go",
  graphql: "GraphQL",
  html: "HTML",
  java: "Java",
  javascript: "JavaScript",
  json: "JSON",
  jsx: "JSX",
  kotlin: "Kotlin",
  markdown: "Markdown",
  python: "Python",
  ruby: "Ruby",
  rust: "Rust",
  sql: "SQL",
  swift: "Swift",
  toml: "TOML",
  tsx: "TSX",
  typescript: "TypeScript",
  yaml: "YAML",
} satisfies Record<Exclude<CodeLanguage, "plaintext">, string>;

/**
 * Types that can't be localized. Component fields can (docs/LOCALIZATION.md): a localized one
 * holds a whole value per locale, a shared one per-locale values of its localized inner fields.
 */
export const NON_LOCALIZABLE_TYPES: TypeFlags = {
  reference: true,
  // A remote field has no stored value; `{{locale}}` in its request reads per locale instead.
  remote: true,
};
