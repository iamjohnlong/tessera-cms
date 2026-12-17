import type { CodeLanguage, FieldType } from "./fieldTypes.js";
import type { RemoteRequest } from "./remote.js";
import type { AssetRules, FieldConditionOp, FieldGroupKind, ModelKind, SchemaSnapshot, Validations, Visibility } from "./schemaTypes.js";
/**
 * Schema as code: the models, enumerations and taxonomies of `tessera.config.ts` (the CLI's
 * `defineConfig`) and of the Management SDK's `schema.plan`/`applyConfig`.
 *
 * Everything is named by apiId. Ids are optional: `tessera pull` writes them so renames stay
 * renames; an element without one is matched to the live schema by apiId, and gets a new id when
 * it's new. Flags default to off, visibility to readWrite, display names to the humanized apiId
 * and plural apiIds to the English plural.
 *
 * Taxonomies are declared without their terms: terms are data (docs/TAXONOMIES.md), edited in
 * the Studio and carried between projects by `tessera export`/`import`, not by the config.
 */
export interface FieldInput {
    id?: string;
    apiId: string;
    displayName?: string;
    description?: string;
    /** FS-06: the hint in the Studio's empty input. */
    placeholder?: string;
    /** FS-06: what AI writers are told about the field; they fall back to `description`. */
    aiInstructions?: string;
    /** FS-08: on its way out: `@deprecated` in GraphQL, `deprecated` in OpenAPI, a Studio warning. */
    deprecated?: boolean;
    /** FS-08: why, and what to use instead. */
    deprecationReason?: string;
    type: FieldType;
    list?: boolean;
    required?: boolean;
    unique?: boolean;
    localized?: boolean;
    visibility?: Visibility;
    filterable?: boolean;
    searchable?: boolean;
    initialValue?: unknown;
    validations?: Validations;
    /** Reference fields: the models an entry may point to, by apiId; rich text: entries it embeds. */
    models?: string[];
    /**
     * Two-way references (docs/SCHEMA.md): this reference field is the inverse of another model's
     * reference field, as `Model.field` (`"Post.author"`). It stores nothing and reads the entries
     * whose field points at the entry; `models` is then the owning model and can be left out.
     */
    inverseOf?: string;
    /** Component fields: the components a value may be, by apiId; rich text: components it embeds. */
    components?: string[];
    /** Rich text fields (docs/RICH-TEXT.md): library assets may be embedded (`mimeTypes` limits). */
    assetEmbeds?: boolean;
    /** Enum fields: the enumeration, by apiId. */
    enumeration?: string;
    /** Slug fields: the field the slug is made from, by apiId. */
    slugSource?: string;
    /**
     * Slug fields (FT-04): the slug built from other fields by apiId, like `{category.slug}/{title}`;
     * a dotted path follows a single reference.
     */
    slugTemplate?: string;
    /** JSON fields (FT-09): a JSON Schema every value must match. */
    jsonSchema?: Record<string, unknown> | boolean;
    /** Code fields (FT-19): the language; plaintext when left out. */
    codeLanguage?: CodeLanguage;
    /** Asset fields (FS-03): file size (bytes) and image dimension (pixels) rules. */
    assetRules?: AssetRules;
    /**
     * FS-05: when this config makes the field required (or adds it required), entries without a
     * value get this one, in every stage and locale. Not part of the schema: `pull` never writes it.
     */
    migrationValue?: unknown;
    /** Taxonomy fields (docs/TAXONOMIES.md): the taxonomy, by apiId. */
    taxonomy?: string;
    /** Taxonomy fields: only terms without children may be picked. */
    leafOnly?: boolean;
    /** Taxonomy fields: only this term (its id, `trm_…`, from the Studio) and the ones below. */
    rootTerm?: string;
    /** Text fields: `false` keeps values free of stega in preview reads (docs/VISUAL-EDITING.md). */
    stega?: boolean;
    /** Asset fields, and rich text fields with `assetEmbeds`: MIME types, like `image/*`. */
    mimeTypes?: string[];
    /**
     * Remote and external reference fields (docs/REMOTE-CONTENT.md): the remote source's id
     * (`rsc_…`, from Settings → Remote sources) and the SDL type the field returns or picks.
     */
    remoteSource?: string;
    remoteType?: string;
    /** Remote fields: the request, templated with `{{doc.<apiId>}}`, `{{doc.id}}`, `{{locale}}`. */
    remoteRequest?: RemoteRequest;
    /** The model's field group (tab or section) this field sits in, by apiId. */
    group?: string;
    /** Conditional fields: shown in the Studio (and validated) only when this holds. */
    showWhen?: ConditionInput;
    /** Conditional fields: required to publish when this holds. */
    requiredWhen?: ConditionInput;
    /** Variants: the field's value can differ per variant (models with `variants`, docs/VARIANTS.md). */
    variant?: boolean;
}
/**
 * A conditional-field rule on another field of the same model (or component), by apiId: `eq` and
 * `not` take one value, `in` a list, `isEmpty`/`isNotEmpty` none. Enum values are named by apiId.
 */
export interface ConditionRuleInput {
    field: string;
    op: FieldConditionOp;
    value?: unknown;
}
/** One rule, or rules that must `all` hold, or `any` one of which must. */
export type ConditionInput = ConditionRuleInput | {
    all: ConditionRuleInput[];
} | {
    any: ConditionRuleInput[];
};
/**
 * A field group: editor layout only, the content APIs don't see it. Fields without a group
 * render first, or in a leading "Content" tab when the model has tabs.
 */
export interface GroupInput {
    id?: string;
    apiId: string;
    displayName?: string;
    kind: FieldGroupKind;
    description?: string;
    /** Sections only: start collapsed in the editor. */
    collapsed?: boolean;
}
export interface ModelInput {
    id?: string;
    apiId: string;
    pluralApiId?: string;
    displayName?: string;
    description?: string;
    /** "model" when left out. */
    kind?: ModelKind;
    /** The field entries are titled by, by apiId. */
    titleField?: string;
    /** Field groups in display order; fields name theirs with `group`. */
    groups?: GroupInput[];
    /** Models only: entries get a parent entry and an order among siblings (docs/TAXONOMIES.md). */
    hierarchical?: boolean;
    /** Entries can have variants for segments, overriding their `variant` fields (docs/VARIANTS.md). */
    variants?: boolean;
    fields: FieldInput[];
}
export interface EnumerationValueInput {
    id?: string;
    apiId: string;
    displayName?: string;
}
export interface EnumerationInput {
    id?: string;
    apiId: string;
    displayName?: string;
    /** Values by apiId, or with an id and display name. */
    values: (string | EnumerationValueInput)[];
}
/** A taxonomy's definition; its terms are managed in the Studio (see the file comment). */
export interface TaxonomyInput {
    id?: string;
    apiId: string;
    displayName?: string;
    description?: string;
}
/** The part of a config that describes the schema. */
export interface SchemaConfig {
    models: ModelInput[];
    enumerations?: EnumerationInput[] | undefined;
    taxonomies?: TaxonomyInput[] | undefined;
}
export declare const defineModel: (model: ModelInput) => ModelInput;
export declare const defineField: (field: FieldInput) => FieldInput;
export declare const defineGroup: (group: GroupInput) => GroupInput;
export declare const defineEnumeration: (enumeration: EnumerationInput) => EnumerationInput;
export declare const defineTaxonomy: (taxonomy: TaxonomyInput) => TaxonomyInput;
/** A config that names something the schema doesn't have, with where it's named. */
export declare class ConfigError extends Error {
    readonly path: string;
    constructor(path: string, message: string);
}
export interface ResolveOptions {
    /**
     * Keep what the config leaves out: live models, fields, groups, enumerations, their values and
     * taxonomies stay as they are, and declared fields may name them by apiId. Off for
     * `tessera.config.ts`, which describes the whole schema; on for the Management SDK.
     */
    keepUndeclared?: boolean;
}
/**
 * The snapshot a config describes. `current` (the live schema) supplies the ids of elements the
 * config names without one; references by apiId become ids.
 */
export declare function resolveConfig(config: SchemaConfig, current: SchemaSnapshot, options?: ResolveOptions): SchemaSnapshot;
/**
 * The config's migration values (FS-05) by field id of `desired` (the resolved config), for
 * `planSchema` to attach to the ops that make those fields required.
 */
export declare function migrationValuesOf(config: SchemaConfig, desired: SchemaSnapshot): Record<string, unknown>;
