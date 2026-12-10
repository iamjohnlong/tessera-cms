import { defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Tables of custom validators (FS-07, lib/customValidators.ts, docs/CUSTOM-VALIDATORS.md) and
 * of the geo index's bookkeeping (FT-11, lib/geo.ts, docs/GEO.md). `schema.ts` spreads them in.
 */

/** When a validator runs: on every save of a draft, on publish, or both. */
export const validatorRunOnV = v.object({ draft: v.boolean(), publish: v.boolean() });

const validatorFields = {
  projectId: v.id("projects"),
  environmentId: v.id("environments"),
  /** Stable id (`cvl_…`) fields name in `validations.custom`; survives renames and clones. */
  validatorId: v.string(),
  name: v.string(),
  description: v.optional(v.string()),
  /** TypeScript or JavaScript, as written. */
  source: v.string(),
  runOn: validatorRunOnV,
  /** 1 for the first version; each save adds one. */
  revision: v.number(),
};

export const customValidatorTables = {
  /** An environment's custom validators, each at its current version. */
  customValidators: defineTable({
    ...validatorFields,
    /** `source` compiled for the sandbox (types stripped, exports as `module.exports`). */
    code: v.string(),
    updatedBy: v.string(),
    updatedAt: v.number(),
  })
    .index("by_env", ["environmentId"])
    .index("by_env_validator", ["environmentId", "validatorId"]),

  /** Every saved version of a validator, so an earlier one can be read and restored. */
  customValidatorVersions: defineTable({
    ...validatorFields,
    createdBy: v.string(),
  }).index("by_env_validator", ["environmentId", "validatorId", "revision"]),

  /**
   * One row per point a filterable location field puts in the geospatial component (its `key`),
   * by document, so a reindex can remove the points the document had before.
   */
  geoPoints: defineTable({
    environmentId: v.id("environments"),
    entryId: v.id("entries"),
    stage: v.string(),
    locale: v.string(),
    fieldId: v.string(),
    key: v.string(),
  }).index("by_entry", ["entryId", "stage", "locale"]),
};
