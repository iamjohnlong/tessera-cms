import {
  type AssetRules,
  type CodeLanguage,
  type ConditionOp,
  type ContentAction,
  type EnumerationDef,
  type FieldAccessLevel,
  type FieldCondition,
  type FieldConditionOp,
  type FieldConfig,
  type FieldDef,
  type FieldGroupKind,
  type FieldType,
  humanizeApiId,
  isDeepEqual,
  type ModelDef,
  type ModelKind,
  newId,
  type Permission,
  pluralize,
  type RemoteRequest,
  type SchemaSnapshot,
  slugTemplateFromApiIds,
  type TaxonomyDef,
  type Validations,
  type Visibility,
  type WebhookEvent,
} from "@tessera-cms/core";

/**
 * Schema as code: `tessera.config.ts` exports `defineConfig({ models, enumerations, taxonomies })`.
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
export type ConditionInput =
  | ConditionRuleInput
  | { all: ConditionRuleInput[] }
  | { any: ConditionRuleInput[] };

/** A condition with its field apiIds resolved to ids by `fieldId`. */
function resolveCondition(
  input: ConditionInput,
  fieldId: (apiId: string, path: string) => string,
  path: string,
): FieldCondition {
  const [match, rules]: ["all" | "any", ConditionRuleInput[]] =
    "all" in input ? ["all", input.all] : "any" in input ? ["any", input.any] : ["all", [input]];
  return {
    match,
    rules: rules.map((rule) => ({
      fieldId: fieldId(rule.field, path),
      op: rule.op,
      ...(rule.value !== undefined ? { value: rule.value } : {}),
    })),
  };
}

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
  where?: { field: string; op: ConditionOp; value: unknown }[];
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
  runOn?: { draft: boolean; publish: boolean };
}

/** Settings sections a config can prune: delete what's live but not declared. */
export type PrunableSection =
  | "locales"
  | "stages"
  | "roles"
  | "webhooks"
  | "workflows"
  | "previewUrls"
  | "validators";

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

/** The part of a config that describes the schema. */
export interface SchemaConfig {
  models: ModelInput[];
  enumerations?: EnumerationInput[] | undefined;
  taxonomies?: TaxonomyInput[] | undefined;
}

/** The settings sections of a config, as `pull` writes them. */
export type SettingsConfig = Omit<
  TesseraConfig,
  "models" | "enumerations" | "taxonomies" | "prune" | "typegen"
>;

export const defineConfig = (config: TesseraConfig): TesseraConfig => config;
export const defineModel = (model: ModelInput): ModelInput => model;
export const defineField = (field: FieldInput): FieldInput => field;
export const defineGroup = (group: GroupInput): GroupInput => group;
export const defineEnumeration = (enumeration: EnumerationInput): EnumerationInput => enumeration;
export const defineTaxonomy = (taxonomy: TaxonomyInput): TaxonomyInput => taxonomy;

/** A config that names something the schema doesn't have, with where it's named. */
export class ConfigError extends Error {
  constructor(
    readonly path: string,
    message: string,
  ) {
    super(`${path}: ${message}`);
  }
}

/** Fails when two of `items` share an apiId or an explicit id. */
function assertUnique(items: readonly { id?: string | undefined; apiId: string }[], path: string) {
  const seen = new Set<string>();
  for (const item of items) {
    for (const key of [`apiId "${item.apiId}"`, ...(item.id ? [`id "${item.id}"`] : [])]) {
      if (seen.has(key)) throw new ConfigError(path, `${key} appears more than once`);
      seen.add(key);
    }
  }
}

/** The id an element keeps: its own, the live element's with the same apiId, or a new one. */
function idFor<T extends { id: string; apiId: string }>(
  input: { id?: string | undefined; apiId: string },
  current: readonly T[],
  prefix: Parameters<typeof newId>[0],
): string {
  return input.id ?? current.find((item) => item.apiId === input.apiId)?.id ?? newId(prefix);
}

/**
 * The snapshot a config describes. `current` (the live schema) supplies the ids of elements the
 * config names without one; references by apiId become ids.
 */
export function resolveConfig(config: SchemaConfig, current: SchemaSnapshot): SchemaSnapshot {
  assertUnique(config.models, "models");
  assertUnique(config.enumerations ?? [], "enumerations");
  assertUnique(config.taxonomies ?? [], "taxonomies");
  for (const model of config.models) {
    assertUnique(model.fields, `${model.apiId}.fields`);
    assertUnique(model.groups ?? [], `${model.apiId}.groups`);
  }
  for (const enumeration of config.enumerations ?? []) {
    assertUnique(
      enumeration.values.map((value) => (typeof value === "string" ? { apiId: value } : value)),
      `${enumeration.apiId}.values`,
    );
  }
  const enumerations: EnumerationDef[] = (config.enumerations ?? []).map((input) => {
    const id = idFor(input, current.enumerations, "enm");
    const live = current.enumerations.find((enumeration) => enumeration.id === id)?.values ?? [];
    return {
      id,
      apiId: input.apiId,
      displayName: input.displayName ?? humanizeApiId(input.apiId),
      values: input.values.map((value) => {
        const valueInput = typeof value === "string" ? { apiId: value } : value;
        return {
          id: idFor(valueInput, live, "val"),
          apiId: valueInput.apiId,
          displayName: valueInput.displayName ?? valueInput.apiId,
        };
      }),
    };
  });

  // Ids first, so fields can name any model, including ones further down.
  const withIds = config.models.map((input) => ({
    input,
    id: idFor(input, current.models, "mdl"),
  }));
  const modelId = (apiId: string, path: string) => {
    const model = withIds.find((candidate) => candidate.input.apiId === apiId);
    if (!model) throw new ConfigError(path, `no model "${apiId}" in the config`);
    return model.id;
  };
  const enumerationId = (apiId: string, path: string) => {
    const enumeration = enumerations.find((candidate) => candidate.apiId === apiId);
    if (!enumeration) throw new ConfigError(path, `no enumeration "${apiId}" in the config`);
    return enumeration.id;
  };
  const taxonomies: TaxonomyDef[] = (config.taxonomies ?? []).map((input) => ({
    id: idFor(input, current.taxonomies ?? [], "tax"),
    apiId: input.apiId,
    displayName: input.displayName ?? humanizeApiId(input.apiId),
    ...(input.description !== undefined ? { description: input.description } : {}),
  }));
  const taxonomyId = (apiId: string, path: string) => {
    const taxonomy = taxonomies.find((candidate) => candidate.apiId === apiId);
    if (!taxonomy) throw new ConfigError(path, `no taxonomy "${apiId}" in the config`);
    return taxonomy.id;
  };

  const models: ModelDef[] = withIds.map(({ input, id }) => {
    const liveModel = current.models.find((model) => model.id === id);
    const live = liveModel?.fields ?? [];
    const inputs = input.fields.map((field) => ({ field, id: idFor(field, live, "fld") }));
    const groups = (input.groups ?? []).map((group) => ({
      id: idFor(group, liveModel?.groups ?? [], "grp"),
      apiId: group.apiId,
      displayName: group.displayName ?? humanizeApiId(group.apiId),
      kind: group.kind,
      ...(group.description !== undefined ? { description: group.description } : {}),
      ...(group.collapsed !== undefined ? { collapsed: group.collapsed } : {}),
    }));
    const fieldId = (apiId: string, path: string) => {
      const found = inputs.find((candidate) => candidate.field.apiId === apiId);
      if (!found) throw new ConfigError(path, `no field "${apiId}" in ${input.apiId}`);
      return found.id;
    };
    const groupId = (apiId: string, path: string) => {
      const found = groups.find((group) => group.apiId === apiId);
      if (!found) throw new ConfigError(path, `no group "${apiId}" in ${input.apiId}`);
      return found.id;
    };
    const fields: FieldDef[] = inputs.map(({ field, id: fieldIdOf }) => {
      const path = `${input.apiId}.${field.apiId}`;
      const config: FieldConfig = {
        ...(field.models ? { allowedModelIds: field.models.map((m) => modelId(m, path)) } : {}),
        ...(field.components
          ? { allowedComponentIds: field.components.map((c) => modelId(c, path)) }
          : {}),
        ...(field.enumeration ? { enumerationId: enumerationId(field.enumeration, path) } : {}),
        ...(field.taxonomy ? { taxonomyId: taxonomyId(field.taxonomy, path) } : {}),
        ...(field.leafOnly ? { leafOnly: true } : {}),
        ...(field.rootTerm ? { rootTermId: field.rootTerm } : {}),
        ...(field.stega === undefined ? {} : { stega: field.stega }),
        ...(field.slugSource ? { slugSourceFieldId: fieldId(field.slugSource, path) } : {}),
        ...(field.showWhen
          ? { showWhen: resolveCondition(field.showWhen, fieldId, `${path}.showWhen`) }
          : {}),
        ...(field.requiredWhen
          ? { requiredWhen: resolveCondition(field.requiredWhen, fieldId, `${path}.requiredWhen`) }
          : {}),
        ...(field.mimeTypes ? { allowedMimeTypes: field.mimeTypes } : {}),
        ...(field.assetEmbeds ? { allowAssetEmbeds: true } : {}),
        ...(field.remoteSource ? { remoteSourceId: field.remoteSource } : {}),
        ...(field.remoteType ? { remoteType: field.remoteType } : {}),
        ...(field.remoteRequest ? { remoteRequest: field.remoteRequest } : {}),
        ...(field.jsonSchema !== undefined
          ? {
              jsonSchema: jsonSchemaText(
                field.jsonSchema,
                live.find((f) => f.id === fieldIdOf),
              ),
            }
          : {}),
        ...(field.codeLanguage ? { codeLanguage: field.codeLanguage } : {}),
        ...(field.assetRules ? { assetRules: field.assetRules } : {}),
      };
      return {
        id: fieldIdOf,
        apiId: field.apiId,
        displayName: field.displayName ?? humanizeApiId(field.apiId),
        ...(field.description !== undefined ? { description: field.description } : {}),
        ...(field.placeholder !== undefined ? { placeholder: field.placeholder } : {}),
        ...(field.aiInstructions !== undefined ? { aiInstructions: field.aiInstructions } : {}),
        ...(field.deprecated ? { deprecated: true } : {}),
        ...(field.deprecationReason !== undefined
          ? { deprecationReason: field.deprecationReason }
          : {}),
        type: field.type,
        list: field.list ?? false,
        required: field.required ?? false,
        unique: field.unique ?? false,
        localized: field.localized ?? false,
        visibility: field.visibility ?? "readWrite",
        filterable: field.filterable ?? false,
        searchable: field.searchable ?? false,
        ...(field.initialValue !== undefined ? { initialValue: field.initialValue } : {}),
        ...(field.validations ? { validations: field.validations } : {}),
        ...(Object.keys(config).length > 0 ? { config } : {}),
        ...(field.group !== undefined ? { groupId: groupId(field.group, path) } : {}),
        ...(field.variant ? { variant: true } : {}),
      };
    });
    return {
      id,
      apiId: input.apiId,
      pluralApiId: input.pluralApiId ?? pluralize(input.apiId),
      displayName: input.displayName ?? humanizeApiId(input.apiId),
      ...(input.description !== undefined ? { description: input.description } : {}),
      kind: input.kind ?? "model",
      ...(input.hierarchical ? { hierarchical: true } : {}),
      ...(input.variants ? { variants: true } : {}),
      fields,
      ...(input.titleField
        ? { titleFieldId: fieldId(input.titleField, `${input.apiId}.titleField`) }
        : {}),
      ...(groups.length > 0 ? { groups } : {}),
    };
  });

  // A snapshot has no `taxonomies` when there are none.
  const snapshot = { models, enumerations, ...(taxonomies.length > 0 ? { taxonomies } : {}) };
  // Slug templates name fields of other models too, so they resolve once every model has ids.
  for (const input of config.models) {
    const model = models.find((candidate) => candidate.apiId === input.apiId);
    for (const fieldInput of input.fields) {
      const def = model?.fields.find((candidate) => candidate.apiId === fieldInput.apiId);
      // Two-way references: so does an inverse field's owning field (`Model.field`).
      if (def && fieldInput.inverseOf !== undefined) {
        const path = `${input.apiId}.${fieldInput.apiId}.inverseOf`;
        const [ownerApiId, fieldApiId, ...rest] = fieldInput.inverseOf.split(".");
        const owner = models.find((candidate) => candidate.apiId === ownerApiId);
        const owning = owner?.fields.find((candidate) => candidate.apiId === fieldApiId);
        if (!owner || !owning || rest.length > 0) {
          throw new ConfigError(
            path,
            `no field "${fieldInput.inverseOf}" in the config; name the owning field as Model.field`,
          );
        }
        def.config = {
          allowedModelIds: [owner.id],
          ...def.config,
          inverseOf: { modelId: owner.id, fieldId: owning.id },
        };
      }
      if (!model || !def || fieldInput.slugTemplate === undefined) continue;
      const resolved = slugTemplateFromApiIds(model, snapshot, fieldInput.slugTemplate);
      if ("problem" in resolved) {
        throw new ConfigError(`${input.apiId}.${fieldInput.apiId}.slugTemplate`, resolved.problem);
      }
      def.config = { ...def.config, slugTemplate: resolved.template };
    }
  }
  return snapshot;
}

/** A config's JSON Schema as stored: the live text when it's the same schema (so formatting the
 * Studio kept doesn't show as a change), else compact JSON. */
function jsonSchemaText(schema: Record<string, unknown> | boolean, live: FieldDef | undefined) {
  const text = live?.config?.jsonSchema;
  return text !== undefined && isDeepEqual(JSON.parse(text), schema)
    ? text
    : JSON.stringify(schema);
}

/**
 * The config's migration values (FS-05) by field id of `desired` (the resolved config), for
 * `planSchema` to attach to the ops that make those fields required.
 */
export function migrationValuesOf(
  config: SchemaConfig,
  desired: SchemaSnapshot,
): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const input of config.models) {
    const model = desired.models.find((candidate) => candidate.apiId === input.apiId);
    for (const fieldInput of input.fields) {
      const def = model?.fields.find((candidate) => candidate.apiId === fieldInput.apiId);
      if (def && fieldInput.migrationValue !== undefined) {
        values[def.id] = fieldInput.migrationValue;
      }
    }
  }
  return values;
}
