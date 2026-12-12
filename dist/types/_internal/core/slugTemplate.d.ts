import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes.js";
/** Literal text, or the fields a placeholder reads, one per hop (the last holds the value). */
export type SlugTemplatePiece = string | readonly FieldDef[];
/** The stored (id form) template's pieces, or the first problem with it. */
export declare function slugTemplatePieces(model: ModelDef, snapshot: SchemaSnapshot, template: string): SlugTemplatePiece[] | {
    problem: string;
};
/** What's wrong with a slug field's template, for the schema's invariants. */
export declare function slugTemplateProblems(model: ModelDef, snapshot: SchemaSnapshot, field: FieldDef): string[];
/** `{category.slug}/{title}` → `{fld_a.fld_b}/{fld_c}`, or what's wrong with it. */
export declare const slugTemplateFromApiIds: (model: ModelDef, snapshot: SchemaSnapshot, template: string) => {
    template: string;
} | {
    problem: string;
};
/** The stored template as people write it; unchanged when a field it named is gone. */
export declare function slugTemplateToApiIds(model: ModelDef, snapshot: SchemaSnapshot, template: string): string;
/** Slugifies each `/`-separated segment and drops empty ones: `News & Views/Hi!` → `news-views/hi`. */
export declare function slugifyPath(text: string): string;
/**
 * The slug a template makes, with `read` giving each placeholder's value (API data: the
 * value of the chain's last field, read through the references before it). Null when a
 * placeholder has no value, so a half-filled entry doesn't get a half-made slug.
 */
export declare function renderSlugTemplate(pieces: readonly SlugTemplatePiece[], read: (chain: readonly FieldDef[]) => unknown): string | null;
