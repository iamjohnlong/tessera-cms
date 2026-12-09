import { defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Variants and segments (PERS-01, docs/VARIANTS.md). A variant belongs to one entry, targets
 * segments and holds values for its model's `variant` fields only. It has its own documents per
 * stage and locale, beside the entry's (`entryDocuments` stays the base entry's alone, so every
 * base read is unchanged), and its own versions.
 */
export const variantTables = {
  /** An environment's audience segments, which variants target and API reads name by apiId. */
  segments: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    apiId: v.string(),
    name: v.string(),
    description: v.optional(v.string()),
    createdBy: v.string(),
    updatedAt: v.number(),
  }).index("by_env_apiId", ["environmentId", "apiId"]),

  /** Per environment: how many variants one entry may have (DEFAULT_MAX_VARIANTS without a row). */
  variantSettings: defineTable({
    environmentId: v.id("environments"),
    maxVariantsPerEntry: v.number(),
  }).index("by_env", ["environmentId"]),

  /**
   * One variant of an entry. `position` orders an entry's variants: when several target the
   * segment a read asks for, the first wins. Deleted segments' ids are ignored where read.
   */
  entryVariants: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    modelId: v.string(),
    entryId: v.id("entries"),
    name: v.optional(v.string()),
    segmentIds: v.array(v.id("segments")),
    position: v.number(),
    /** Incremented by every publish; its versions carry it. */
    revision: v.number(),
    createdBy: v.string(),
    updatedBy: v.string(),
    updatedAt: v.number(),
  })
    .index("by_entry", ["entryId", "position"])
    .index("by_env_model", ["environmentId", "modelId"]),

  /**
   * A variant's content in one stage and locale, like `entryDocuments`: locale `*` holds the
   * non-localized variant fields and exists exactly when the variant is in the stage.
   */
  variantDocuments: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    modelId: v.string(),
    entryId: v.id("entries"),
    variantId: v.id("entryVariants"),
    stage: v.string(),
    locale: v.string(),
    data: v.record(v.string(), v.any()),
    updatedAt: v.number(),
    updatedBy: v.string(),
    publishedAt: v.optional(v.number()),
  })
    .index("by_variant_stage_locale", ["variantId", "stage", "locale"])
    .index("by_entry_stage", ["entryId", "stage"]),

  /** One row per (publish, document) of a variant, like `entryVersions`. */
  variantVersions: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    entryId: v.id("entries"),
    variantId: v.id("entryVariants"),
    revision: v.number(),
    stage: v.string(),
    locale: v.string(),
    data: v.record(v.string(), v.any()),
    createdBy: v.string(),
  })
    .index("by_variant_revision", ["variantId", "revision"])
    .index("by_entry", ["entryId"]),
};
