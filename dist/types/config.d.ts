import type { ConditionOp, ContentAction, EnumerationInput, FieldAccessLevel, ModelInput, Permission, TaxonomyInput, WebhookEvent } from "./_internal/core/index.js";
/**
 * Config as code: `tessera.config.ts` exports `defineConfig({ models, …, typegen })`. The schema
 * half (models, enumerations, taxonomies, `resolveConfig`) lives in core and is re-exported here,
 * so config files keep importing it from `@tessera-cms/cli`.
 */
export { type ConditionInput, type ConditionRuleInput, ConfigError, defineEnumeration, defineField, defineGroup, defineModel, defineTaxonomy, type EnumerationInput, type EnumerationValueInput, type FieldInput, type GroupInput, type ModelInput, migrationValuesOf, resolveConfig, type SchemaConfig, type TaxonomyInput, } from "./_internal/core/index.js";
/** A locale; `displayName` defaults to the code, `fallbacks` to none. */
export interface LocaleInput {
    code: string;
    displayName?: string;
    /** Locale codes to read a missing localized value from, in order. */
    fallbacks?: string[];
}
export interface LocalesInput {
    /** The default locale's code; it must be listed. */
    default: string;
    locales: LocaleInput[];
}
/** A stage; DRAFT and PUBLISHED can be listed to rename, recolor or place them. */
export interface StageInput {
    apiId: string;
    displayName?: string;
    /** `#rrggbb`. */
    color: string;
}
/** A content rule of a custom role (see docs/PERMISSIONS.md), naming models and fields by apiId. */
export interface ContentRuleInput {
    actions: ContentAction[];
    /** Absent: every model. A rule with `where` names exactly one. */
    models?: string[];
    locales?: string[];
    stages?: string[];
    environments?: string[];
    where?: {
        field: string;
        op: ConditionOp;
        value: unknown;
    }[];
}
export interface FieldAccessInput {
    model: string;
    field: string;
    access: FieldAccessLevel;
}
/**
 * A custom role (roles are project-wide). `key` is written by `pull`; without one, a role is
 * matched by name. A token can only give a role permissions, stages and access it has itself.
 */
export interface RoleInput {
    key?: string;
    name: string;
    /** Must include content:read. */
    permissions: Permission[];
    /** The stages the role may publish to; absent: every stage. */
    publishStages?: string[];
    contentRules?: ContentRuleInput[];
    fieldAccess?: FieldAccessInput[];
}
/** A webhook; matched to the live one by `id` (written by `pull`), else by name. */
export interface WebhookInput {
    id?: string;
    name: string;
    url: string;
    /** Default true. */
    enabled?: boolean;
    events: WebhookEvent[];
    /** Entry events only for these models, by apiId; absent: every model. */
    models?: string[];
    /** Entry events only for these stages; absent: every stage. */
    stages?: string[];
    /** Whether entry events carry the entry's data; default false. */
    includePayload?: boolean;
    /**
     * The environment variable holding the signing secret (never the secret itself). Absent: the
     * server makes one, which you copy from the Studio.
     */
    secretEnv?: string;
}
export interface WorkflowStepInput {
    id?: string;
    /** Upper case, like a stage: `IN_REVIEW`. */
    apiId: string;
    name?: string;
    color: string;
    /** Who may move entries into this step: system role keys or custom role names. */
    roles?: string[];
    /** API tokens (by name) that may move entries into this step. */
    tokens?: string[];
    /** Whether entries in this step can be edited; default true. */
    editable?: boolean;
    /** The step "Send back" returns to, by apiId. */
    returnTo?: string;
    /** Moving into this step publishes to these stages. */
    publishStages?: string[];
    /** Per-locale workflows: the locales the step applies to; others skip it. Default: all. */
    locales?: string[];
}
/** A review workflow; matched by `id` (written by `pull`), else by name. */
export interface WorkflowInput {
    id?: string;
    name: string;
    /** The models it governs, by apiId. */
    models: string[];
    /** Roles that may move entries to any step: system role keys or custom role names. */
    overrideRoles?: string[];
    steps: WorkflowStepInput[];
    /** The locales it governs (docs/WORKFLOWS.md); default: every locale. */
    locales?: string[];
    /** Whether each locale of an entry moves through the steps on its own; default false. */
    perLocale?: boolean;
}
/** Where a frontend previews a model's entries; matched by `id`, else by model and name. */
export interface PreviewUrlInput {
    id?: string;
    model: string;
    name: string;
    template: string;
}
/**
 * A custom validator (docs/CUSTOM-VALIDATORS.md): TypeScript with a `validate` function, run in
 * the server's sandbox. Matched by `id`, else by name; fields name it in `validations.custom`
 * by id or by name.
 */
export interface ValidatorInput {
    id?: string;
    name: string;
    description?: string;
    source: string;
    /** When it runs: on saving drafts, on publishing; both by default. */
    runOn?: {
        draft: boolean;
        publish: boolean;
    };
}
/** Settings sections a config can prune: delete what's live but not declared. */
export type PrunableSection = "locales" | "stages" | "roles" | "webhooks" | "workflows" | "previewUrls" | "validators";
/**
 * `tessera typegen` (docs/TYPEGEN.md). Paths and globs are relative to the config file; flags
 * override them.
 */
export interface TypegenInput {
    /**
     * Where the GraphQL operations are: `.graphql` files, and code with `graphql(`…`)` calls or
     * `gql`…`` templates, like `["src/**\/*.{ts,tsx}"]`. A glob starting with `!` excludes.
     */
    documents?: string[];
    /** The file to write; `tessera.gen.ts` by default. */
    out?: string;
    /**
     * TypeScript types of GraphQL scalars, by name: `{ Json: "JsonValue" }`. Date and DateTime
     * are strings and Json is `unknown` unless set here; remote sources' scalars are `unknown`.
     */
    scalars?: Record<string, string>;
    /**
     * A GraphQL schema (SDL) file to check operations against instead of the environment's, like
     * one saved from `/graphql/schema.graphql`; for generating without a token.
     */
    schema?: string;
    /** Whether to write the content types too (with a token, or the config's models); true by default. */
    content?: boolean;
    /**
     * The stage the site reads. `PUBLISHED`, for a PUBLISHED-only token, types required fields
     * non-null (docs/TYPEGEN.md#published-reads); `DRAFT`, the default, keeps every field nullable.
     */
    stage?: "DRAFT" | "PUBLISHED";
}
/**
 * The whole config. Every section is optional: one that's left out isn't managed by code, and
 * `apply` leaves it alone. A declared section adds and changes what it lists but keeps what it
 * doesn't, unless `prune` names the section.
 */
export interface TesseraConfig {
    models?: ModelInput[];
    enumerations?: EnumerationInput[];
    taxonomies?: TaxonomyInput[];
    locales?: LocalesInput;
    stages?: StageInput[];
    roles?: RoleInput[];
    webhooks?: WebhookInput[];
    workflows?: WorkflowInput[];
    previewUrls?: PreviewUrlInput[];
    validators?: ValidatorInput[];
    /** Delete live items these sections don't declare. */
    prune?: Partial<Record<PrunableSection, boolean>>;
    /** `tessera typegen`'s settings; not part of the environment. */
    typegen?: TypegenInput;
}
/** The settings sections of a config, as `pull` writes them. */
export type SettingsConfig = Omit<TesseraConfig, "models" | "enumerations" | "taxonomies" | "prune" | "typegen">;
export declare const defineConfig: (config: TesseraConfig) => TesseraConfig;
