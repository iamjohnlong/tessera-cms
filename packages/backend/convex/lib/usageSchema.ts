import { defineTable } from "convex/server";
import { type Infer, v } from "convex/values";

/**
 * Tables of usage metering and AI budgets (AI-08, OPS-03, docs/USAGE.md). `schema.ts` spreads
 * them in. Days and months are UTC (`2026-12-09`, `2026-12`).
 */

export const aiOutcomeV = v.union(v.literal("ok"), v.literal("error"));
export type AiOutcome = Infer<typeof aiOutcomeV>;

/** The kinds of Content API request the dashboard counts. */
export const apiKindV = v.union(
  v.literal("graphql"),
  v.literal("rest"),
  v.literal("mcp"),
  v.literal("live"),
  // The Management API (`/management/*`, docs/MANAGEMENT-API.md).
  v.literal("management"),
);
export type ApiKind = Infer<typeof apiKindV>;

export const usageTables = {
  /** A project's AI limits; absent fields (or no row) mean no limit. */
  aiBudgets: defineTable({
    projectId: v.id("projects"),
    /** Input + output tokens per calendar month, for the whole project. */
    monthlyTokens: v.optional(v.number()),
    /** Input + output tokens per person per day. */
    userDailyTokens: v.optional(v.number()),
    /** Input + output tokens per month for each content agent (features `agent:<key>`). */
    agentMonthlyTokens: v.optional(v.number()),
    /** AI requests per person per minute; absent: TESSERA_AI_RATE_LIMIT_USER (default 20). */
    userPerMinute: v.optional(v.number()),
    /** The month whose 80% warning went out, so it goes out once. */
    warnedMonth: v.optional(v.string()),
    updatedBy: v.string(),
  }).index("by_project", ["projectId"]),

  /** One row per AI call; kept for TESSERA_AI_USAGE_RETENTION_DAYS (default 90). */
  aiUsageEvents: defineTable({
    projectId: v.id("projects"),
    environmentId: v.optional(v.id("environments")),
    userId: v.optional(v.string()),
    feature: v.string(),
    model: v.string(),
    inputTokens: v.number(),
    outputTokens: v.number(),
    durationMs: v.number(),
    outcome: aiOutcomeV,
  }).index("by_project", ["projectId"]),

  /** AI calls rolled up per (project, day, feature, person, model); the dashboard reads these. */
  aiUsageDaily: defineTable({
    projectId: v.id("projects"),
    day: v.string(),
    feature: v.string(),
    /** "" for calls nobody triggered (scheduled agents without a starter). */
    userId: v.string(),
    model: v.string(),
    calls: v.number(),
    errors: v.number(),
    inputTokens: v.number(),
    outputTokens: v.number(),
    durationMs: v.number(),
  }).index("by_key", ["projectId", "day", "feature", "userId", "model"]),

  /**
   * Running token totals the budget checks read: `project` per month, `user:<id>` per day and
   * `feature:agent:<key>` per month.
   */
  aiUsageTotals: defineTable({
    projectId: v.id("projects"),
    period: v.string(),
    scope: v.string(),
    tokens: v.number(),
  }).index("by_scope", ["projectId", "period", "scope"]),

  /**
   * Daily counters of API requests, bandwidth and storage. Request and bandwidth counters are
   * split over shards so concurrent requests rarely write the same row; a daily job folds past
   * days into shard 0. Metrics:
   * - `api.<kind>` with `dimension` = an API token id or "public";
   * - `bandwidth.bytes` (streamed, exact), `bandwidth.estimatedBytes` (redirects to storage,
   *   counted at the file's size), `bandwidth.requests`;
   * - `storage.assetBytes`, `storage.assets`, `storage.entries`, `storage.documents`: the day's
   *   snapshot (shard 0 only).
   */
  usageCounters: defineTable({
    projectId: v.id("projects"),
    day: v.string(),
    metric: v.string(),
    dimension: v.string(),
    shard: v.number(),
    value: v.number(),
  })
    .index("by_key", ["projectId", "day", "metric", "dimension", "shard"])
    .index("by_shard_day", ["shard", "day"]),
};
