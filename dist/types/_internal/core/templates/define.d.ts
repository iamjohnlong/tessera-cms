import { type ApiData } from "../entryData.js";
import type { FieldType } from "../fieldTypes.js";
import type { SchemaOp } from "../ops.js";
import { type ModelDef, type ModelKind, type SchemaSnapshot, type Validations } from "../schemaTypes.js";
/**
 * Starter templates (MOD-13): a schema written by apiId, turned into a changeset with fresh ids
 * so it goes through `applyOps` like any other schema change, plus optional sample entries.
 */
/** A field by apiId; model, component and enumeration targets are named by apiId too. */
export interface TemplateField {
    apiId: string;
    type: FieldType;
    displayName?: string;
    description?: string;
    list?: boolean;
    required?: boolean;
    unique?: boolean;
    localized?: boolean;
    filterable?: boolean;
    searchable?: boolean;
    validations?: Validations;
    /** Reference targets, or the models rich text may embed. */
    models?: string[];
    components?: string[];
    enumeration?: string;
    /** apiId of the string field the slug is generated from. */
    slugFrom?: string;
    mimeTypes?: string[];
}
export interface TemplateModel {
    apiId: string;
    displayName: string;
    pluralApiId?: string;
    description?: string;
    kind?: ModelKind;
    /** apiId of the title field. */
    title?: string;
    /** Entries nest under a parent entry of the same model (MOD-16). */
    hierarchical?: boolean;
    fields: TemplateField[];
}
export interface TemplateEnumeration {
    apiId: string;
    displayName: string;
    /** Value apiId → display name. */
    values: Record<string, string>;
}
/**
 * A sample entry. `data` is API data, except that reference values (top level or inside
 * components) name the `key` of an earlier sample instead of an entry id.
 */
export interface TemplateSample {
    key: string;
    model: string;
    data: ApiData;
    publish: boolean;
}
export interface ProjectTemplate {
    id: string;
    name: string;
    description: string;
    enumerations: TemplateEnumeration[];
    models: TemplateModel[];
    samples: TemplateSample[];
}
/** The template's schema with fresh ids. A name that doesn't resolve fails in `applyOps`. */
export declare function templateSchema(template: ProjectTemplate): SchemaSnapshot;
/** The ops that create the template's schema in an empty environment. */
export declare function templateOps(template: ProjectTemplate): SchemaOp[];
/**
 * Replaces the sample keys in reference fields (top level and inside components) with entry
 * ids from `idOf`. Other values are returned as they are.
 */
export declare function resolveSampleReferences(model: ModelDef, snapshot: SchemaSnapshot, data: ApiData, idOf: (key: string) => string): ApiData;
/** A rich text document of paragraphs; a line starting with "## " becomes a heading. */
export declare function paragraphs(...lines: string[]): ApiData;
/** The SEO component every template shares. */
export declare const SEO_COMPONENT: TemplateModel;
