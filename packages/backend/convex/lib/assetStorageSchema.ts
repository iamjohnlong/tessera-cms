import { defineTable } from "convex/server";
import { type Infer, v } from "convex/values";

/**
 * Asset storage (AST-01/02, docs/ASSETS.md): uploads that go straight to the R2 bucket, moves of
 * files between Convex storage and R2, and each project's photo privacy setting. `schema.ts`
 * spreads the tables in.
 */

export const storageBackendV = v.union(v.literal("convex"), v.literal("r2"));
export type StorageBackend = Infer<typeof storageBackendV>;

export const assetStorageTables = {
  /**
   * An upload in progress straight to the bucket: one presigned PUT, or a multipart upload
   * whose parts are signed one by one. The row ends when the upload becomes an asset, or when it
   * expires a day later (its object or parts are deleted then).
   */
  assetUploads: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    createdBy: v.string(),
    objectKey: v.string(),
    fileName: v.string(),
    contentType: v.string(),
    /** The size declared when it started; the finished object must have it. */
    size: v.number(),
    /** The S3 multipart upload id; absent for a single PUT. */
    multipartId: v.optional(v.string()),
    partSize: v.optional(v.number()),
    /** The asset whose file this replaces, for "Replace file". */
    replaceAssetId: v.optional(v.id("assets")),
    expiresAt: v.number(),
  }),

  /**
   * Moves of asset files between storages (`npx convex run assetMigration:start`), page by page.
   * The cursor is saved after every page, so a stopped move resumes where it was.
   */
  assetMigrations: defineTable({
    to: storageBackendV,
    status: v.union(
      v.literal("running"),
      v.literal("done"),
      v.literal("stopped"),
      v.literal("failed"),
    ),
    /** Only these assets; all of them without. */
    assetIds: v.optional(v.array(v.id("assets"))),
    projectId: v.optional(v.id("projects")),
    cursor: v.union(v.string(), v.null()),
    batchSize: v.number(),
    moved: v.number(),
    skipped: v.number(),
    failed: v.number(),
    /** The latest failures, newest last (at most 20). */
    errors: v.array(v.object({ assetId: v.string(), message: v.string() })),
    startedBy: v.string(),
    updatedAt: v.number(),
  }).index("by_status", ["status"]),

  /** A project's asset settings; absent means the defaults. */
  assetSettings: defineTable({
    projectId: v.id("projects"),
    /**
     * Keep the location (GPS) photos carry. Off by default: locations are removed from files on
     * upload, as a privacy default (docs/ASSETS.md).
     */
    keepLocation: v.boolean(),
    updatedBy: v.string(),
  }).index("by_project", ["projectId"]),
};
