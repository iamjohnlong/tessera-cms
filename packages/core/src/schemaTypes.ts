import { type Infer, v } from "convex/values";
import { FIELD_TYPES } from "./fieldTypes";
import { remoteRequestV } from "./remote";

export const fieldTypeV = v.union(...FIELD_TYPES.map((type) => v.literal(type)));

export const validationsV = v.object({
  minLength: v.optional(v.number()),
  maxLength: v.optional(v.number()),
  min: v.optional(v.number()),
  max: v.optional(v.number()),
  minItems: v.optional(v.number()),
  maxItems: v.optional(v.number()),
  pattern: v.optional(
    v.object({
      regex: v.string(),
      flags: v.optional(v.string()),
      message: v.optional(v.string()),
    }),
  ),
  /**
   * FS-07: custom validators (`cvl_…`, docs/CUSTOM-VALIDATORS.md) the value must pass, run in
   * the server's sandbox on save and/or publish as each validator says.
   */
  custom: v.optional(v.array(v.string())),
});

/**
 * Conditional fields (MOD-14): operators of a condition rule. `eq`/`not`/`in` compare the other
 * field's value (a list field: whether it contains the value); `isEmpty`/`isNotEmpty` take none.
 */
export const FIELD_CONDITION_OPS = ["eq", "not", "in", "isEmpty", "isNotEmpty"] as const;
export type FieldConditionOp = (typeof FIELD_CONDITION_OPS)[number];

/** One rule: another field of the same model (or component), by id, an operator and a value. */
export const fieldConditionRuleV = v.object({
  fieldId: v.string(),
  op: v.union(...FIELD_CONDITION_OPS.map((op) => v.literal(op))),
  /** `eq`/`not`: one value; `in`: a list of values; absent for `isEmpty`/`isNotEmpty`. */
  value: v.optional(v.any()),
});

/** Rules combined: `all` must hold, or `any` one of them. */
export const fieldConditionV = v.object({
  match: v.union(v.literal("all"), v.literal("any")),
  rules: v.array(fieldConditionRuleV),
});

/**
 * Asset fields (FS-03/FT-16): what a file must be like, checked by the API on every write.
 * Sizes are bytes; dimensions are pixels and apply to images (a file without dimensions fails
 * them). `aspectRatio` is `width:height`, like `16:9`, matched within 1%.
 */
export const assetRulesV = v.object({
  minBytes: v.optional(v.number()),
  maxBytes: v.optional(v.number()),
  minWidth: v.optional(v.number()),
  maxWidth: v.optional(v.number()),
  minHeight: v.optional(v.number()),
  maxHeight: v.optional(v.number()),
  aspectRatio: v.optional(v.string()),
});

export const fieldConfigV = v.object({
  allowedModelIds: v.optional(v.array(v.string())),
  /**
   * Two-way references (MOD-06, inverse.ts): this reference field is the inverse of another
   * model's reference field (the owning side, by stable ids). It stores nothing: its value is
   * the entries whose owning field points at the entry. `allowedModelIds` is the owning model.
   */
  inverseOf: v.optional(v.object({ modelId: v.string(), fieldId: v.string() })),
  allowedComponentIds: v.optional(v.array(v.string())),
  enumerationId: v.optional(v.string()),
  slugSourceFieldId: v.optional(v.string()),
  /**
   * Slug fields (FT-04, slugTemplate.ts): the slug is built from other fields, by field id, like
   * `{fld_a.fld_b}/{fld_c}`; a dotted path reads a field of the entry a single reference points
   * to. Used instead of `slugSourceFieldId`.
   */
  slugTemplate: v.optional(v.string()),
  /**
   * JSON fields (FT-09): a JSON Schema (as JSON text, since Convex keys can't start with `$`) the
   * value must match, on every write.
   */
  jsonSchema: v.optional(v.string()),
  /** Code fields (FT-19): the language, one of CODE_LANGUAGES; absent: plaintext. */
  codeLanguage: v.optional(v.string()),
  /** Asset fields: size and dimension rules for the file. */
  assetRules: v.optional(assetRulesV),
  /** Conditional fields: the field shows in the editor (and is validated) only when this holds. */
  showWhen: v.optional(fieldConditionV),
  /** Conditional fields: the field is required to publish when this holds (and it's shown). */
  requiredWhen: v.optional(fieldConditionV),
  /**
   * Asset fields: MIME types an asset may have, exact or with a wildcard subtype (`image/*`).
   * Rich text fields with `allowAssetEmbeds`: the file types embedded assets may have.
   */
  allowedMimeTypes: v.optional(v.array(v.string())),
  /** Rich text fields: assets of the library may be embedded (docs/RICH-TEXT.md). */
  allowAssetEmbeds: v.optional(v.boolean()),
  /** Taxonomy fields: the taxonomy (`tax_…`) whose terms the field takes. */
  taxonomyId: v.optional(v.string()),
  /** Taxonomy fields: only terms without children may be picked. */
  leafOnly: v.optional(v.boolean()),
  /** Taxonomy fields: only this term (`trm_…`) and its descendants may be picked. */
  rootTermId: v.optional(v.string()),
  /** Remote and external reference fields: the remote source's stable id (`rsc_…`). */
  remoteSourceId: v.optional(v.string()),
  /** Remote and external reference fields: the source's SDL type (without its type prefix). */
  remoteType: v.optional(v.string()),
  /** Remote fields: what to ask the source, templated with `{{doc.<apiId>}}` and `{{locale}}`. */
  remoteRequest: v.optional(remoteRequestV),
  /**
   * Text fields: `false` keeps the field's values free of stega in preview reads (visual
   * editing, docs/VISUAL-EDITING.md), e.g. text used as an id or in markup attributes.
   */
  stega: v.optional(v.boolean()),
});

export const visibilityV = v.union(
  v.literal("readWrite"),
  v.literal("readOnly"),
  v.literal("hidden"),
  v.literal("apiOnly"),
);

export const fieldDefV = v.object({
  id: v.string(),
  apiId: v.string(),
  displayName: v.string(),
  description: v.optional(v.string()),
  /** FS-06: the hint the Studio shows in the empty input. */
  placeholder: v.optional(v.string()),
  /**
   * FS-06: what AI Assist and content agents are told about the field; they fall back to the
   * description (the editors' help text) when it's absent.
   */
  aiInstructions: v.optional(v.string()),
  /**
   * FS-08: the field is on its way out. The GraphQL field gets `@deprecated(reason:)`, OpenAPI
   * `deprecated: true`, and the Studio warns about it. Absent when false.
   */
  deprecated: v.optional(v.boolean()),
  /** FS-08: why, and what to use instead; only on deprecated fields. */
  deprecationReason: v.optional(v.string()),
  type: fieldTypeV,
  list: v.boolean(),
  required: v.boolean(),
  unique: v.boolean(),
  localized: v.boolean(),
  visibility: visibilityV,
  filterable: v.boolean(),
  searchable: v.boolean(),
  initialValue: v.optional(v.any()),
  validations: v.optional(validationsV),
  config: v.optional(fieldConfigV),
  /** The id of the model's field group this field sits in; absent means ungrouped. */
  groupId: v.optional(v.string()),
  /**
   * Variants (PERS-01, docs/VARIANTS.md): the field's value can differ per variant of an entry.
   * Only in models with `variants`; absent when false.
   */
  variant: v.optional(v.boolean()),
});

/**
 * Editor layout only (Studio metadata, not part of the content APIs). A `tab` gets its own tab
 * in the entry editor; a `section` is a titled, collapsible block. Ungrouped fields render first,
 * or in a leading "Content" tab when the model has tabs.
 */
export const fieldGroupKindV = v.union(v.literal("tab"), v.literal("section"));

export const fieldGroupDefV = v.object({
  id: v.string(),
  apiId: v.string(),
  displayName: v.string(),
  kind: fieldGroupKindV,
  description: v.optional(v.string()),
  /** Sections only: start collapsed in the editor. */
  collapsed: v.optional(v.boolean()),
});

export const modelKindV = v.union(
  v.literal("model"),
  v.literal("singleton"),
  v.literal("component"),
);

export const modelDefV = v.object({
  id: v.string(),
  apiId: v.string(),
  pluralApiId: v.string(),
  displayName: v.string(),
  description: v.optional(v.string()),
  kind: modelKindV,
  fields: v.array(fieldDefV),
  titleFieldId: v.optional(v.string()),
  /** Ordered field groups; absent when the model has none (never an empty array). */
  groups: v.optional(v.array(fieldGroupDefV)),
  /**
   * Hierarchies (MOD-16): entries get an optional parent entry of the same model and an order
   * among siblings. Absent when false.
   */
  hierarchical: v.optional(v.boolean()),
  /**
   * Variants (PERS-01, docs/VARIANTS.md): entries can have variants for segments, which override
   * the fields marked `variant`. Absent when false.
   */
  variants: v.optional(v.boolean()),
});

export const enumerationValueV = v.object({
  id: v.string(),
  apiId: v.string(),
  displayName: v.string(),
});

export const enumerationDefV = v.object({
  id: v.string(),
  apiId: v.string(),
  displayName: v.string(),
  values: v.array(enumerationValueV),
});

/**
 * A taxonomy (MOD-07): a named tree of terms. The definition is schema (ops, diffs, schema as
 * code); its terms are content-like data managed separately (docs/TAXONOMIES.md).
 */
export const taxonomyDefV = v.object({
  id: v.string(),
  apiId: v.string(),
  displayName: v.string(),
  description: v.optional(v.string()),
});

export const schemaSnapshotV = v.object({
  models: v.array(modelDefV),
  enumerations: v.array(enumerationDefV),
  /** Absent when the environment has none (never an empty array). */
  taxonomies: v.optional(v.array(taxonomyDefV)),
});

export type Validations = Infer<typeof validationsV>;
export type FieldConfig = Infer<typeof fieldConfigV>;
export type AssetRules = Infer<typeof assetRulesV>;
export type Visibility = Infer<typeof visibilityV>;
export type FieldDef = Infer<typeof fieldDefV>;
export type FieldGroupKind = Infer<typeof fieldGroupKindV>;
export type FieldGroupDef = Infer<typeof fieldGroupDefV>;
export type ModelKind = Infer<typeof modelKindV>;
export type ModelDef = Infer<typeof modelDefV>;
export type EnumerationValue = Infer<typeof enumerationValueV>;
export type EnumerationDef = Infer<typeof enumerationDefV>;
export type TaxonomyDef = Infer<typeof taxonomyDefV>;
export type SchemaSnapshot = Infer<typeof schemaSnapshotV>;

export const EMPTY_SNAPSHOT: SchemaSnapshot = { models: [], enumerations: [] };
