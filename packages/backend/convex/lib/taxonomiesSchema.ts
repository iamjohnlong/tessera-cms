import { defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Tables of taxonomies (MOD-07, docs/TAXONOMIES.md). The definition rows mirror the schema
 * snapshot (written by `saveSnapshot`, like enumerations); the terms are data, edited through
 * convex/taxonomies.ts. `schema.ts` spreads them in.
 */
export const taxonomyTables = {
  taxonomies: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    /** Stable taxonomy id (`tax_…`), the `id` of the core TaxonomyDef. */
    taxonomyId: v.string(),
    apiId: v.string(),
    displayName: v.string(),
    description: v.optional(v.string()),
  }).index("by_env_taxonomyId", ["environmentId", "taxonomyId"]),

  /** One term of a taxonomy's tree. Entries store `termId`, so renames and moves keep tags. */
  taxonomyTerms: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    taxonomyId: v.string(),
    /** Stable term id (`trm_…`). */
    termId: v.string(),
    /** Unique within the taxonomy; API filters name terms by it. */
    apiId: v.string(),
    name: v.string(),
    /** Optional translated names by locale code; `name` is the fallback. */
    names: v.optional(v.record(v.string(), v.string())),
    /** The parent's termId; null for a root term. */
    parentId: v.union(v.string(), v.null()),
    /** Order among siblings, ascending. */
    position: v.number(),
  })
    .index("by_env_termId", ["environmentId", "termId"])
    .index("by_taxonomy_parent", ["environmentId", "taxonomyId", "parentId", "position"])
    .index("by_taxonomy_apiId", ["environmentId", "taxonomyId", "apiId"]),
};
