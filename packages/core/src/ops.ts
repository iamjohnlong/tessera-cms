import { type Infer, v } from "convex/values";
import {
  enumerationDefV,
  enumerationValueV,
  fieldConfigV,
  fieldDefV,
  fieldGroupDefV,
  fieldGroupKindV,
  modelDefV,
  modelKindV,
  taxonomyDefV,
  validationsV,
  visibilityV,
} from "./schemaTypes";

/**
 * Every field property except `id` and `type`; a type change is delete + add, as in Hygraph.
 * In every patch, `null` removes an optional property.
 */
export const fieldPatchV = v.object({
  apiId: v.optional(v.string()),
  displayName: v.optional(v.string()),
  description: v.optional(v.union(v.string(), v.null())),
  placeholder: v.optional(v.union(v.string(), v.null())),
  aiInstructions: v.optional(v.union(v.string(), v.null())),
  deprecated: v.optional(v.union(v.boolean(), v.null())),
  deprecationReason: v.optional(v.union(v.string(), v.null())),
  list: v.optional(v.boolean()),
  required: v.optional(v.boolean()),
  unique: v.optional(v.boolean()),
  localized: v.optional(v.boolean()),
  visibility: v.optional(visibilityV),
  filterable: v.optional(v.boolean()),
  searchable: v.optional(v.boolean()),
  initialValue: v.optional(v.any()),
  validations: v.optional(v.union(validationsV, v.null())),
  config: v.optional(v.union(fieldConfigV, v.null())),
  groupId: v.optional(v.union(v.string(), v.null())),
  /** Turning it off drops the field's variant values, so it counts as destructive. */
  variant: v.optional(v.union(v.boolean(), v.null())),
});

/** Every group property except `id`. */
export const groupPatchV = v.object({
  apiId: v.optional(v.string()),
  displayName: v.optional(v.string()),
  kind: v.optional(fieldGroupKindV),
  description: v.optional(v.union(v.string(), v.null())),
  collapsed: v.optional(v.union(v.boolean(), v.null())),
});

export const modelPatchV = v.object({
  apiId: v.optional(v.string()),
  /** Changing a model's kind can strand its entries, so it counts as destructive. */
  kind: v.optional(modelKindV),
  pluralApiId: v.optional(v.string()),
  displayName: v.optional(v.string()),
  description: v.optional(v.union(v.string(), v.null())),
  titleFieldId: v.optional(v.union(v.string(), v.null())),
  /** Turning a hierarchy off drops every entry's parent, so it counts as destructive. */
  hierarchical: v.optional(v.union(v.boolean(), v.null())),
  /** Turning variants off deletes every entry's variants, so it counts as destructive. */
  variants: v.optional(v.union(v.boolean(), v.null())),
});

export const enumerationPatchV = v.object({
  apiId: v.optional(v.string()),
  displayName: v.optional(v.string()),
  values: v.optional(v.array(enumerationValueV)),
});

export const taxonomyPatchV = v.object({
  apiId: v.optional(v.string()),
  displayName: v.optional(v.string()),
  description: v.optional(v.union(v.string(), v.null())),
});

export const schemaOpV = v.union(
  v.object({ op: v.literal("createModel"), model: modelDefV }),
  v.object({ op: v.literal("updateModel"), modelId: v.string(), patch: modelPatchV }),
  v.object({ op: v.literal("deleteModel"), modelId: v.string() }),
  /**
   * `migrationValue` (FS-05, migrationValue.ts): when the op leaves the field required, existing
   * entries without a value get this one, in every stage and locale (a batched job after apply).
   * It's API data, like an entry's value of the field. Not part of the schema.
   */
  v.object({
    op: v.literal("addField"),
    modelId: v.string(),
    field: fieldDefV,
    position: v.optional(v.number()),
    migrationValue: v.optional(v.any()),
  }),
  v.object({
    op: v.literal("updateField"),
    modelId: v.string(),
    fieldId: v.string(),
    patch: fieldPatchV,
    migrationValue: v.optional(v.any()),
  }),
  v.object({ op: v.literal("deleteField"), modelId: v.string(), fieldId: v.string() }),
  v.object({ op: v.literal("reorderFields"), modelId: v.string(), fieldIds: v.array(v.string()) }),
  /** Field groups are editor layout: none of these ops touch content. */
  v.object({
    op: v.literal("createGroup"),
    modelId: v.string(),
    group: fieldGroupDefV,
    position: v.optional(v.number()),
  }),
  v.object({
    op: v.literal("updateGroup"),
    modelId: v.string(),
    groupId: v.string(),
    patch: groupPatchV,
  }),
  /** Deleting a group ungroups its fields. */
  v.object({ op: v.literal("deleteGroup"), modelId: v.string(), groupId: v.string() }),
  v.object({ op: v.literal("reorderGroups"), modelId: v.string(), groupIds: v.array(v.string()) }),
  v.object({ op: v.literal("createEnumeration"), enumeration: enumerationDefV }),
  v.object({
    op: v.literal("updateEnumeration"),
    enumerationId: v.string(),
    patch: enumerationPatchV,
  }),
  v.object({ op: v.literal("deleteEnumeration"), enumerationId: v.string() }),
  /** Taxonomy definitions; their terms are data (docs/TAXONOMIES.md). Deleting one deletes its terms. */
  v.object({ op: v.literal("createTaxonomy"), taxonomy: taxonomyDefV }),
  v.object({ op: v.literal("updateTaxonomy"), taxonomyId: v.string(), patch: taxonomyPatchV }),
  v.object({ op: v.literal("deleteTaxonomy"), taxonomyId: v.string() }),
);

export type FieldPatch = Infer<typeof fieldPatchV>;
export type ModelPatch = Infer<typeof modelPatchV>;
export type GroupPatch = Infer<typeof groupPatchV>;
export type EnumerationPatch = Infer<typeof enumerationPatchV>;
export type TaxonomyPatch = Infer<typeof taxonomyPatchV>;
export type SchemaOp = Infer<typeof schemaOpV>;
