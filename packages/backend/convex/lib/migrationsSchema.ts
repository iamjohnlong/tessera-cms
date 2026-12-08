import { defineTable } from "convex/server";
import { type Infer, v } from "convex/values";

/**
 * Content migrations (ENV-06): `tessera migrate` records each script it runs per environment,
 * by name and checksum, so running it again skips it; a run's checkpoint lets an interrupted run
 * resume. Kept apart from lib/migrations.ts so the schema doesn't import server code.
 */

export const migrationCountsV = v.object({
  /** Entries the transform saw. */
  seen: v.number(),
  /** Entries whose draft it changed. */
  changed: v.number(),
  /** Entries it created. */
  created: v.number(),
  /** Writes that failed (validation, permissions); the rest went on. */
  failed: v.number(),
  /** Changed entries published again because they were published and unchanged before. */
  republished: v.number(),
});
export type MigrationCounts = Infer<typeof migrationCountsV>;

export const migrationStatusV = v.union(
  v.literal("running"),
  v.literal("applied"),
  /** A running run whose script changed before it finished; a new run replaced it. */
  v.literal("abandoned"),
);

export const migrationTables = {
  migrationRuns: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    name: v.string(),
    /** SHA-256 of the script, hex. */
    checksum: v.string(),
    status: migrationStatusV,
    /** Where a running run resumes: the CLI's own state, opaque to the server. */
    checkpoint: v.optional(v.string()),
    counts: migrationCountsV,
    startedBy: v.string(),
    appliedAt: v.optional(v.number()),
    appliedBy: v.optional(v.string()),
  }).index("by_env_name", ["environmentId", "name"]),
};
