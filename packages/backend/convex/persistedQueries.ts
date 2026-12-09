import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { authenticateToken } from "./lib/apiTokens";
import { audit } from "./lib/audit";
import { tokenEnvironment } from "./lib/environments";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";
import {
  findPersisted,
  isLockedDown,
  PersistedQueryError,
  type QueryInput,
  registerQueries,
} from "./lib/persistedQueries";
import { publicReader, publicTargetV } from "./lib/publicAccess";
import { TOKEN_ACTOR } from "./lib/webhooks";

/**
 * Persisted queries (lib/persistedQueries.ts): the Studio's Settings → Persisted queries, the
 * GraphQL endpoint's lookup by hash, and the management API the CLI pushes with
 * (`/management/v1/persisted-queries`).
 */

const persistedQueryV = v.object({
  _id: v.id("persistedQueries"),
  hash: v.string(),
  name: v.union(v.string(), v.null()),
  query: v.string(),
  createdAt: v.number(),
  createdBy: v.string(),
});

async function environmentOf(ctx: QueryCtx, environmentId: Doc<"environments">["_id"]) {
  const environment = await ctx.db.get(environmentId);
  if (!environment) fail("NOT_FOUND", "Environment not found");
  return environment;
}

/** The environment's persisted queries, newest first, and whether lockdown is on. */
export const list = query({
  args: { environmentId: v.id("environments") },
  returns: v.object({ lockdown: v.boolean(), queries: v.array(persistedQueryV) }),
  handler: async (ctx, { environmentId }) => {
    const environment = await environmentOf(ctx, environmentId);
    await requirePermission(ctx, environment.projectId, "settings:read");
    const rows = await ctx.db
      .query("persistedQueries")
      .withIndex("by_env_hash", (q) => q.eq("environmentId", environmentId))
      .collect();
    return {
      lockdown: await isLockedDown(ctx, environmentId),
      queries: rows
        .sort((a, b) => b._creationTime - a._creationTime)
        .map((row) => ({
          _id: row._id,
          hash: row.hash,
          name: row.name,
          query: row.query,
          createdAt: row._creationTime,
          createdBy: row.createdBy,
        })),
    };
  },
});

/** Registers one query from the Studio; returns its hash. */
export const register = mutation({
  args: {
    environmentId: v.id("environments"),
    query: v.string(),
    name: v.optional(v.string()),
  },
  returns: v.string(),
  handler: async (ctx, { environmentId, query: text, name }) => {
    const environment = await environmentOf(ctx, environmentId);
    const { userId } = await requirePermission(ctx, environment.projectId, "settings:write");
    try {
      const { registered } = await registerQueries(ctx, {
        environment,
        actorId: userId,
        queries: [{ query: text, name }],
      });
      return registered[0]?.hash ?? "";
    } catch (error) {
      if (error instanceof PersistedQueryError) {
        fail("VALIDATION_FAILED", error.message, { field: "query" });
      }
      throw error;
    }
  },
});

export const remove = mutation({
  args: { queryId: v.id("persistedQueries") },
  returns: v.null(),
  handler: async (ctx, { queryId }) => {
    const row = await ctx.db.get(queryId);
    if (!row) fail("NOT_FOUND", "Persisted query not found");
    const { userId } = await requirePermission(ctx, row.projectId, "settings:write");
    await ctx.db.delete(row._id);
    await audit(ctx, {
      projectId: row.projectId,
      environmentId: row.environmentId,
      actorId: userId,
      action: "persistedQuery.delete",
      targetType: "environment",
      targetId: row.environmentId,
      details: { hash: row.hash, name: row.name },
    });
    return null;
  },
});

/** Turns lockdown on or off: whether tokens and public reads may run only persisted queries. */
export const setLockdown = mutation({
  args: { environmentId: v.id("environments"), enabled: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { environmentId, enabled }) => {
    const environment = await environmentOf(ctx, environmentId);
    const { userId } = await requirePermission(ctx, environment.projectId, "settings:write");
    const row = await ctx.db
      .query("persistedQueryLockdowns")
      .withIndex("by_env", (q) => q.eq("environmentId", environmentId))
      .first();
    if (enabled === (row !== null)) return null;
    if (row) await ctx.db.delete(row._id);
    else {
      await ctx.db.insert("persistedQueryLockdowns", {
        projectId: environment.projectId,
        environmentId,
        updatedBy: userId,
      });
    }
    await audit(ctx, {
      projectId: environment.projectId,
      environmentId,
      actorId: userId,
      action: "persistedQuery.lockdown",
      targetType: "environment",
      targetId: environmentId,
      details: { enabled },
    });
    return null;
  },
});

/** The query text a GraphQL request names by hash, in its token's or public target's environment. */
export const lookup = internalQuery({
  args: { token: v.optional(v.string()), target: v.optional(publicTargetV), hash: v.string() },
  returns: v.union(
    v.object({ kind: v.literal("found"), query: v.string() }),
    v.object({ kind: v.literal("missing") }),
    v.object({ kind: v.literal("unauthenticated") }),
  ),
  handler: async (ctx, { token: secret, target, hash }) => {
    let environmentId: Doc<"environments">["_id"] | undefined;
    if (secret) {
      const token = await authenticateToken(ctx, secret);
      environmentId = token ? (await tokenEnvironment(ctx, token))?._id : undefined;
    } else if (target) environmentId = (await publicReader(ctx, target))?.environment._id;
    if (!environmentId) return { kind: "unauthenticated" as const };
    const row = await findPersisted(ctx, environmentId, hash);
    return row ? { kind: "found" as const, query: row.query } : { kind: "missing" as const };
  },
});

const responseV = v.object({ status: v.number(), body: v.string() });
const STATUS: Record<string, number> = {
  BAD_REQUEST: 400,
  HASH_MISMATCH: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
};
const managementError = (code: string, message: string, details?: { index: number }) => ({
  status: STATUS[code] ?? 400,
  body: JSON.stringify({ error: { code, message, ...(details ? { details } : {}) } }),
});

/** The management API's caller: a token holding one of `permissions`, and its environment. */
async function managementCaller(ctx: QueryCtx, secret: string, permissions: readonly string[]) {
  const token = await authenticateToken(ctx, secret);
  if (!token) return managementError("UNAUTHENTICATED", "Invalid or expired API token");
  if (!permissions.some((permission) => token.permissions.includes(permission))) {
    return managementError("FORBIDDEN", `This token needs ${permissions.join(" or ")}`);
  }
  const environment = await tokenEnvironment(ctx, token);
  if (!environment) return managementError("NOT_FOUND", "Environment not found");
  return { token, environment };
}

/** `GET /management/v1/persisted-queries`. */
export const managementList = internalQuery({
  args: { token: v.string() },
  returns: responseV,
  handler: async (ctx, { token: secret }) => {
    const caller = await managementCaller(ctx, secret, ["settings:read", "settings:write"]);
    if ("status" in caller) return caller;
    const environmentId = caller.environment._id;
    const rows = await ctx.db
      .query("persistedQueries")
      .withIndex("by_env_hash", (q) => q.eq("environmentId", environmentId))
      .collect();
    return {
      status: 200,
      body: JSON.stringify({
        queries: rows.map((row) => ({
          hash: row.hash,
          name: row.name,
          createdAt: new Date(row._creationTime).toISOString(),
        })),
        lockdown: await isLockedDown(ctx, environmentId),
      }),
    };
  },
});

/** `POST /management/v1/persisted-queries`: `{ queries: [{ query, name?, hash? }], prune? }`. */
export const managementPush = internalMutation({
  args: { token: v.string(), body: v.string() },
  returns: responseV,
  handler: async (ctx, { token: secret, body }) => {
    const caller = await managementCaller(ctx, secret, ["settings:write"]);
    if ("status" in caller) return caller;
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      parsed = undefined;
    }
    const usage = "Send { queries: [{ query, name?, hash? }], prune? }";
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("queries" in parsed) ||
      !Array.isArray(parsed.queries) ||
      parsed.queries.length === 0
    ) {
      return managementError("BAD_REQUEST", usage);
    }
    const queries: QueryInput[] = [];
    for (const [index, item] of parsed.queries.entries()) {
      if (
        typeof item !== "object" ||
        item === null ||
        !("query" in item) ||
        typeof item.query !== "string" ||
        ("name" in item && item.name != null && typeof item.name !== "string") ||
        ("hash" in item && item.hash !== undefined && typeof item.hash !== "string")
      ) {
        return managementError("BAD_REQUEST", usage, { index });
      }
      queries.push({
        query: item.query,
        ...("name" in item && typeof item.name === "string" ? { name: item.name } : {}),
        ...("hash" in item && typeof item.hash === "string" ? { hash: item.hash } : {}),
      });
    }
    try {
      const result = await registerQueries(ctx, {
        environment: caller.environment,
        actorId: `${TOKEN_ACTOR}${caller.token._id}`,
        queries,
        prune: "prune" in parsed && parsed.prune === true,
      });
      return {
        status: 200,
        body: JSON.stringify({
          ...result,
          lockdown: await isLockedDown(ctx, caller.environment._id),
        }),
      };
    } catch (error) {
      if (error instanceof PersistedQueryError) {
        return managementError(error.code, error.message, { index: error.index });
      }
      throw error;
    }
  },
});
