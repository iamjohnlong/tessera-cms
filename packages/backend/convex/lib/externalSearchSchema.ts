import { defineTable } from "convex/server";
import { type Infer, v } from "convex/values";

/**
 * Tables of the external search engine sync (SRCH-03, lib/searchSync.ts, docs/SEARCH.md).
 * `schema.ts` spreads them in. The configuration and the sync's progress are separate rows:
 * content writes read the configuration (to wake the syncer) and the syncer writes its progress,
 * so the two don't conflict.
 */

export const searchProviderV = v.union(
  v.literal("meilisearch"),
  v.literal("typesense"),
  v.literal("algolia"),
);
export type SearchProvider = Infer<typeof searchProviderV>;

/** A synced model and the fields of it that go into the search documents, by stable id. */
export const searchModelV = v.object({ modelId: v.string(), fieldIds: v.array(v.string()) });
export type SearchModelConfig = Infer<typeof searchModelV>;

/** A full reindex in progress: which (model, stage) pair it's on and where in its pages. */
export const searchReindexV = v.object({
  startedAt: v.number(),
  /** The change feed cursor to read on from once the reindex is done. */
  feedCursor: v.string(),
  /** Why it started: `settings`, `manual` or `cursorExpired`. */
  reason: v.string(),
  /** Whether the indexes were configured and emptied. */
  cleared: v.boolean(),
  /** The (model × stage) pair being copied, in the configuration's order. */
  step: v.number(),
  /** The pagination cursor within that pair; null at its start. */
  pageCursor: v.union(v.string(), v.null()),
  /** Search documents sent so far. */
  documents: v.number(),
});
export type SearchReindex = Infer<typeof searchReindexV>;

export const searchErrorV = v.object({ at: v.number(), message: v.string() });

export const searchTables = {
  /** An environment's external search engine; at most one per environment. */
  searchSyncConfigs: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    enabled: v.boolean(),
    provider: searchProviderV,
    /** The engine's base URL (Meilisearch, Typesense); for Algolia an optional host override. */
    url: v.optional(v.string()),
    /** Algolia's application id. */
    appId: v.optional(v.string()),
    /** A key that can write and configure indexes, sealed (lib/secrets.ts). */
    apiKey: v.optional(v.string()),
    /** A search-only key the `/rest/v1/search` proxy uses, sealed. */
    searchApiKey: v.optional(v.string()),
    /** Index names, with `{project}`, `{environment}`, `{stage}`, `{locale}`, `{model}`. */
    indexPattern: v.string(),
    stages: v.array(v.string()),
    locales: v.array(v.string()),
    models: v.array(searchModelV),
    /** Only what the Public API lets anyone read: public models, in their public stages. */
    publicOnly: v.boolean(),
    /** A custom role whose content rules and hidden fields the sync follows. */
    roleId: v.optional(v.id("roles")),
    /** A sync is scheduled (or due) and hasn't started yet; content writes set it. */
    pendingRun: v.boolean(),
    updatedBy: v.string(),
    updatedAt: v.number(),
  }).index("by_env", ["environmentId"]),

  /** How far the sync of a configuration got. */
  searchSyncStates: defineTable({
    configId: v.id("searchSyncConfigs"),
    environmentId: v.id("environments"),
    /** The last change feed cursor whose changes reached the engine. */
    cursor: v.optional(v.string()),
    reindex: v.optional(searchReindexV),
    /** The running sync's lease: a run only proceeds while it holds it. */
    leaseId: v.optional(v.string()),
    leaseUntil: v.optional(v.number()),
    /** When the last batch reached the engine, and when the newest change in it happened. */
    lastSyncedAt: v.optional(v.number()),
    lastChangeAt: v.optional(v.number()),
    lastReindexAt: v.optional(v.number()),
    /** Failed attempts in a row; the next one waits until `retryAt`. */
    attempts: v.number(),
    retryAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
    /** The most recent errors, newest first (at most 10). */
    errors: v.array(searchErrorV),
  })
    .index("by_config", ["configId"])
    .index("by_env", ["environmentId"]),
};
