import { defineTable } from "convex/server";
import { type Infer, v } from "convex/values";

/**
 * Tables of the change feed (API-07, lib/changes.ts) and persisted queries (API-10,
 * lib/persistedQueries.ts). `schema.ts` spreads them in.
 */

export const changeActionV = v.union(
  v.literal("create"),
  v.literal("update"),
  v.literal("publish"),
  v.literal("unpublish"),
  v.literal("delete"),
  v.literal("restore"),
  v.literal("purge"),
);
export type ChangeAction = Infer<typeof changeActionV>;

export const apiExtrasTables = {
  /**
   * One row per environment: the sequence number of its latest change. Every change reads and
   * increments it in the same transaction, so sequence numbers follow commit order without gaps.
   */
  changeFeeds: defineTable({
    environmentId: v.id("environments"),
    lastSequence: v.number(),
  }).index("by_env", ["environmentId"]),

  /** The change feed: every content change of an environment, in commit order. */
  contentChanges: defineTable({
    environmentId: v.id("environments"),
    sequence: v.number(),
    type: v.union(v.literal("entry"), v.literal("asset")),
    action: changeActionV,
    /** The entry's or asset's id; it stays after a purge. */
    targetId: v.string(),
    /** The entry's model: its stable id, and its apiId when the change happened. */
    modelId: v.optional(v.string()),
    modelApiId: v.optional(v.string()),
    /** The stages the change touched; empty for assets, which aren't staged. */
    stages: v.array(v.string()),
    /** The locales it touched; absent: all of them (or not localized). */
    locales: v.optional(v.array(v.string())),
    /** Variants (docs/VARIANTS.md): the entry's variant the change was to; absent: the entry. */
    variantId: v.optional(v.string()),
  }).index("by_env_sequence", ["environmentId", "sequence"]),

  /** GraphQL queries registered by their SHA-256 hash, per environment. */
  persistedQueries: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    /** Lowercase hex SHA-256 of the exact query text. */
    hash: v.string(),
    query: v.string(),
    name: v.union(v.string(), v.null()),
    createdBy: v.string(),
  }).index("by_env_hash", ["environmentId", "hash"]),

  /** Lockdown per environment: a row means tokens and public requests may run only persisted queries. */
  persistedQueryLockdowns: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    updatedBy: v.string(),
  }).index("by_env", ["environmentId"]),
};
