import { type Infer, v } from "convex/values";
import { FIELD_TYPES } from "./fieldTypes";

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
});

export const fieldConfigV = v.object({
  allowedModelIds: v.optional(v.array(v.string())),
  allowedComponentIds: v.optional(v.array(v.string())),
  enumerationId: v.optional(v.string()),
  slugSourceFieldId: v.optional(v.string()),
  /** Asset fields: MIME types an asset may have, exact or with a wildcard subtype (`image/*`). */
  allowedMimeTypes: v.optional(v.array(v.string())),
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

export const schemaSnapshotV = v.object({
  models: v.array(modelDefV),
  enumerations: v.array(enumerationDefV),
});

export type Validations = Infer<typeof validationsV>;
export type FieldConfig = Infer<typeof fieldConfigV>;
export type Visibility = Infer<typeof visibilityV>;
export type FieldDef = Infer<typeof fieldDefV>;
export type ModelKind = Infer<typeof modelKindV>;
export type ModelDef = Infer<typeof modelDefV>;
export type EnumerationValue = Infer<typeof enumerationValueV>;
export type EnumerationDef = Infer<typeof enumerationDefV>;
export type SchemaSnapshot = Infer<typeof schemaSnapshotV>;

export const EMPTY_SNAPSHOT: SchemaSnapshot = { models: [], enumerations: [] };
