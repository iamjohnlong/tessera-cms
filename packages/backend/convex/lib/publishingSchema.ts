import { type Infer, v } from "convex/values";

/** Validators of the publishing tables (scheduled actions, releases), shared with schema.ts. */

export const entryActionV = v.union(v.literal("publish"), v.literal("unpublish"));
export type EntryActionKind = Infer<typeof entryActionV>;

/** Why a scheduled action or release item failed: the write path's error code and message. */
export const runErrorV = v.object({
  code: v.string(),
  message: v.string(),
  details: v.optional(v.any()),
});
export type RunError = Infer<typeof runErrorV>;

export const scheduleStatusV = v.union(
  v.literal("pending"),
  v.literal("done"),
  v.literal("failed"),
  v.literal("cancelled"),
);

export const releaseStatusV = v.union(
  v.literal("open"),
  v.literal("scheduled"),
  v.literal("running"),
  v.literal("done"),
  v.literal("failed"),
  /** Some items ran and some failed: only batched (non-atomic) runs end this way. */
  v.literal("partial"),
);
export type ReleaseStatus = Infer<typeof releaseStatusV>;

export const releaseItemStatusV = v.union(
  v.literal("pending"),
  v.literal("done"),
  v.literal("failed"),
);
