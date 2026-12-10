import { defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * The API playground's tables (DX-03): saved queries with their versions, and the temporary
 * API tokens members create there (convex/savedQueries.ts, convex/playground.ts). `schema.ts`
 * spreads them in.
 */

/** A header, query parameter or other name with its value. */
const pairV = v.object({ name: v.string(), value: v.string() });

/**
 * What a saved query runs: the endpoint, the request and the read context its controls set.
 * It never holds who runs it: the identity (an API token's secret included) stays in the browser.
 */
export const savedRequestV = v.object({
  endpoint: v.union(
    v.literal("content"),
    v.literal("management"),
    v.literal("rest"),
    v.literal("managementRest"),
  ),
  /** The GraphQL document; empty for the REST consoles. */
  query: v.string(),
  /** JSON text of the variables object. */
  variables: v.optional(v.string()),
  /** Extra request headers; never `Authorization` (lib/savedQueries.ts refuses secrets). */
  headers: v.optional(v.array(pairV)),
  /** The REST consoles' request. */
  rest: v.optional(
    v.object({
      method: v.string(),
      path: v.string(),
      params: v.array(pairV),
      body: v.optional(v.string()),
    }),
  ),
  /** The playground's read controls: they become arguments and headers when the query runs. */
  context: v.optional(
    v.object({
      /** An environment apiId or alias. */
      environment: v.optional(v.string()),
      stage: v.optional(v.string()),
      /** The locale chain, in fallback order. */
      locales: v.optional(v.array(v.string())),
      /** Segment apiIds, most specific first. */
      segments: v.optional(v.array(v.string())),
      /** A release's id: read the stage as it will be once the release runs. */
      release: v.optional(v.string()),
      stega: v.optional(v.boolean()),
    }),
  ),
});

export const playgroundTables = {
  /** Saved playground queries of a project: personal (their owner's) or shared with everyone. */
  savedQueries: defineTable({
    projectId: v.id("projects"),
    ownerId: v.string(),
    /** Shared queries are listed for every member; personal ones only for their owner. */
    shared: v.boolean(),
    name: v.string(),
    description: v.optional(v.string()),
    folder: v.optional(v.string()),
    tags: v.array(v.string()),
    request: savedRequestV,
    /** Counts the request's changes; each earlier one is a `savedQueryVersions` row. */
    revision: v.number(),
    updatedAt: v.number(),
    updatedBy: v.string(),
  }).index("by_project", ["projectId"]),

  /** Earlier requests of a saved query, newest kept; `ownerId` and `shared` mirror the query's. */
  savedQueryVersions: defineTable({
    projectId: v.id("projects"),
    savedQueryId: v.id("savedQueries"),
    ownerId: v.string(),
    shared: v.boolean(),
    revision: v.number(),
    request: savedRequestV,
    savedBy: v.string(),
    savedAt: v.number(),
  }).index("by_query_revision", ["savedQueryId", "revision"]),

  /**
   * Temporary API tokens created in the playground, so their creator can list and revoke them
   * and a cron can delete them once expired. The token itself is an ordinary `apiTokens` row.
   */
  playgroundTokens: defineTable({
    projectId: v.id("projects"),
    tokenId: v.id("apiTokens"),
    userId: v.string(),
    scope: v.string(),
    expiresAt: v.number(),
  })
    .index("by_user_project", ["userId", "projectId"])
    .index("by_token", ["tokenId"])
    .index("by_expiry", ["expiresAt"]),
};
