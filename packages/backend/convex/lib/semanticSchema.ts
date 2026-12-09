import { defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Tables of semantic search (AI-06, lib/semantic.ts, docs/SEMANTIC-SEARCH.md). The vectors
 * themselves live in the RAG component; these rows say what is indexed and how far the index
 * has followed the change feed. `schema.ts` spreads them in.
 */

export const backfillV = v.object({
  status: v.union(v.literal("running"), v.literal("done"), v.literal("failed")),
  /** Re-embed every document, even unchanged ones ("Reindex"). */
  force: v.boolean(),
  /** `entries`: walking the environment's entries; `orphans`: dropping vectors of gone entries. */
  phase: v.union(v.literal("entries"), v.literal("orphans")),
  /** The pagination cursor of the current phase; null at its start. */
  cursor: v.union(v.string(), v.null()),
  /** Entries looked at so far. */
  processed: v.number(),
  /** Entries in the environment when it started, for progress. */
  total: v.number(),
  startedAt: v.number(),
  finishedAt: v.optional(v.number()),
  /** The last step's time: a backfill whose steps stopped is restarted by the sweep. */
  updatedAt: v.number(),
  error: v.optional(v.string()),
});

export const semanticTables = {
  /** An environment's semantic search settings; without a row it's off. */
  semanticSettings: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    enabled: v.boolean(),
    /** The models whose entries are indexed; absent: every model with searchable fields. */
    modelIds: v.optional(v.array(v.string())),
    /** The change feed's sequence number the index has caught up with. */
    cursor: v.number(),
    /** A sync run is scheduled or running (set when one is queued, cleared when it ends). */
    syncScheduledAt: v.optional(v.number()),
    /** Failed runs in a row; retries back off by it. */
    failures: v.number(),
    lastSyncAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
    backfill: v.optional(backfillV),
    updatedBy: v.string(),
    updatedAt: v.number(),
  }).index("by_env", ["environmentId"]),

  /**
   * One indexed document: an entry's searchable text in one stage and locale (its neutral fields
   * included), as stored in the RAG namespace `<environmentId>:<stage>:<locale>` under the
   * entry's id.
   */
  semanticDocs: defineTable({
    environmentId: v.id("environments"),
    entryId: v.id("entries"),
    modelId: v.string(),
    stage: v.string(),
    locale: v.string(),
    /** SHA-256 of the embedding model, its size and the text: unchanged text isn't re-embedded. */
    contentHash: v.string(),
    chunks: v.number(),
    indexedAt: v.number(),
  })
    .index("by_entry", ["entryId", "stage", "locale"])
    .index("by_env_model", ["environmentId", "modelId"]),
};
