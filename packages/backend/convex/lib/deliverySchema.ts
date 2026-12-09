import { defineTable } from "convex/server";
import { type Infer, v } from "convex/values";

/**
 * Tables of CDN caching and purges (CDN-01..03, lib/delivery.ts, docs/CACHING.md). `schema.ts`
 * spreads them in.
 */

/** One purge target's answer to an attempt. */
export const purgeResultV = v.object({
  target: v.union(v.literal("edge"), v.literal("cloudflare")),
  ok: v.boolean(),
  status: v.optional(v.number()),
  error: v.optional(v.string()),
});
export type PurgeResult = Infer<typeof purgeResultV>;

export const purgeStatusV = v.union(
  /** Waiting for its (next) attempt; new tags join a queued purge that hasn't been tried yet. */
  v.literal("queued"),
  /** An attempt is running. */
  v.literal("sending"),
  v.literal("done"),
  /** Every attempt failed. */
  v.literal("failed"),
);

export const deliveryTables = {
  /** An environment's delivery settings; an environment without a row uses the defaults. */
  deliverySettings: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    /** Off: every Content API response is `private`, and nothing is purged. */
    enabled: v.boolean(),
    /** Seconds a shared cache serves a response without asking the origin. */
    sMaxAge: v.number(),
    /** Seconds after that it may still serve it while it refetches in the background. */
    staleWhileRevalidate: v.number(),
    /** Seconds after that it may still serve it when the origin fails. */
    staleIfError: v.number(),
    /** Token reads may be cached by the Tessera edge Worker, keyed by the token's hash. */
    cacheTokenReads: v.boolean(),
    /** The edge Worker's purge endpoint, e.g. `https://cdn.example.com/__tessera/purge`. */
    edgePurgeUrl: v.optional(v.string()),
    /** Its shared secret, sealed (lib/secrets.ts). */
    edgePurgeSecret: v.optional(v.string()),
    /** A Cloudflare zone whose cache is purged by tag through the Cloudflare API. */
    cloudflareZoneId: v.optional(v.string()),
    /** A Cloudflare API token with the zone's Cache Purge permission, sealed. */
    cloudflareApiToken: v.optional(v.string()),
    updatedBy: v.string(),
    updatedAt: v.number(),
  }).index("by_env", ["environmentId"]),

  /** Purges sent (or to send) to the edge cache, newest last; the Studio shows recent ones. */
  cdnPurges: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    /** Surrogate keys to purge, e.g. `entry:<id>`, `m:<modelId>`, `e:<environmentId>`. */
    tags: v.array(v.string()),
    /** What caused it, e.g. `entry.publish`, `schema.apply`, `test`. */
    reasons: v.array(v.string()),
    status: purgeStatusV,
    attempts: v.number(),
    results: v.optional(v.array(purgeResultV)),
    lastError: v.optional(v.string()),
    completedAt: v.optional(v.number()),
  })
    .index("by_env", ["environmentId"])
    .index("by_env_status", ["environmentId", "status"]),
};
