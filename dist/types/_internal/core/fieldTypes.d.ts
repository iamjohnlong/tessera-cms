export declare const FIELD_TYPES: readonly ["string", "text", "markdown", "code", "slug", "richText", "int", "float", "boolean", "date", "datetime", "json", "color", "location", "enum", "reference", "component", "email", "url", "asset", "taxonomy", "remote", "externalReference"];
export type FieldType = (typeof FIELD_TYPES)[number];
type TypeFlags = Partial<Record<FieldType, true>>;
/** Types whose values can be written to the `fieldIndex` table (filter and sort). */
export declare const INDEXABLE_TYPES: TypeFlags;
/**
 * Types a filterable field of which is indexed by position instead (FT-11, docs/GEO.md): its
 * points go to the geospatial index, for radius and bounding-box filters and distance order.
 */
export declare const GEO_INDEXABLE_TYPES: TypeFlags;
export declare const UNIQUE_CAPABLE_TYPES: TypeFlags;
export declare const SEARCHABLE_TYPES: TypeFlags;
/**
 * Languages a code field can hold (`config.codeLanguage`): what the Studio highlights, and a
 * hint for frontends. `plaintext` (no highlighting) is what a field without one holds.
 */
export declare const CODE_LANGUAGES: readonly ["plaintext", "bash", "c", "cpp", "csharp", "css", "dockerfile", "go", "graphql", "html", "java", "javascript", "json", "jsx", "kotlin", "markdown", "python", "ruby", "rust", "sql", "swift", "toml", "tsx", "typescript", "yaml"];
export type CodeLanguage = (typeof CODE_LANGUAGES)[number];
/**
 * Display names of the code languages, looked up by `config.codeLanguage`. `plaintext` has none:
 * the UI shows its own translated "Plain text".
 */
export declare const CODE_LANGUAGE_LABELS: Readonly<Record<string, string>>;
/**
 * Types that can't be localized. Component fields can (docs/LOCALIZATION.md): a localized one
 * holds a whole value per locale, a shared one per-locale values of its localized inner fields.
 */
export declare const NON_LOCALIZABLE_TYPES: TypeFlags;
export {};
