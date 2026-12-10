import { v } from "convex/values";

/**
 * Bundle validators shared by the import/export code (lib/transfer.ts) and table definitions
 * (lib/projectCopiesSchema.ts). Kept apart from lib/transfer.ts so the schema doesn't import
 * function code and its dependencies (schema evaluation can't load bundled dependencies).
 */

export const bundleEntryV = v.object({
  id: v.string(),
  model: v.string(),
  createdAt: v.optional(v.string()),
  updatedAt: v.optional(v.string()),
  documents: v.record(v.string(), v.record(v.string(), v.record(v.string(), v.any()))),
  parent: v.optional(v.string()),
  position: v.optional(v.number()),
  /** Variants (bundle version 3; docs/VARIANTS.md). */
  variants: v.optional(
    v.array(
      v.object({
        id: v.string(),
        name: v.optional(v.string()),
        segments: v.array(v.string()),
        documents: v.record(v.string(), v.record(v.string(), v.record(v.string(), v.any()))),
      }),
    ),
  ),
});

export const bundleTermV = v.object({
  id: v.string(),
  taxonomy: v.string(),
  apiId: v.string(),
  name: v.string(),
  names: v.optional(v.record(v.string(), v.string())),
  parent: v.union(v.string(), v.null()),
  position: v.number(),
});
