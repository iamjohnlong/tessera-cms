import { type Infer, v } from "convex/values";
import {
  enumerationDefV,
  enumerationValueV,
  fieldConfigV,
  fieldDefV,
  modelDefV,
  validationsV,
  visibilityV,
} from "./schemaTypes";

/** Every field property except `id` and `type`. A type change is delete + add, as in Hygraph. */
export const fieldPatchV = v.object({
  apiId: v.optional(v.string()),
  displayName: v.optional(v.string()),
  description: v.optional(v.string()),
  list: v.optional(v.boolean()),
  required: v.optional(v.boolean()),
  unique: v.optional(v.boolean()),
  localized: v.optional(v.boolean()),
  visibility: v.optional(visibilityV),
  filterable: v.optional(v.boolean()),
  searchable: v.optional(v.boolean()),
  initialValue: v.optional(v.any()),
  validations: v.optional(validationsV),
  config: v.optional(fieldConfigV),
});

export const modelPatchV = v.object({
  apiId: v.optional(v.string()),
  pluralApiId: v.optional(v.string()),
  displayName: v.optional(v.string()),
  description: v.optional(v.string()),
  /** `null` clears the title field. */
  titleFieldId: v.optional(v.union(v.string(), v.null())),
});

export const enumerationPatchV = v.object({
  apiId: v.optional(v.string()),
  displayName: v.optional(v.string()),
  values: v.optional(v.array(enumerationValueV)),
});

export const schemaOpV = v.union(
  v.object({ op: v.literal("createModel"), model: modelDefV }),
  v.object({ op: v.literal("updateModel"), modelId: v.string(), patch: modelPatchV }),
  v.object({ op: v.literal("deleteModel"), modelId: v.string() }),
  v.object({
    op: v.literal("addField"),
    modelId: v.string(),
    field: fieldDefV,
    position: v.optional(v.number()),
  }),
  v.object({
    op: v.literal("updateField"),
    modelId: v.string(),
    fieldId: v.string(),
    patch: fieldPatchV,
  }),
  v.object({ op: v.literal("deleteField"), modelId: v.string(), fieldId: v.string() }),
  v.object({ op: v.literal("reorderFields"), modelId: v.string(), fieldIds: v.array(v.string()) }),
  v.object({ op: v.literal("createEnumeration"), enumeration: enumerationDefV }),
  v.object({
    op: v.literal("updateEnumeration"),
    enumerationId: v.string(),
    patch: enumerationPatchV,
  }),
  v.object({ op: v.literal("deleteEnumeration"), enumerationId: v.string() }),
);

export type FieldPatch = Infer<typeof fieldPatchV>;
export type ModelPatch = Infer<typeof modelPatchV>;
export type EnumerationPatch = Infer<typeof enumerationPatchV>;
export type SchemaOp = Infer<typeof schemaOpV>;
