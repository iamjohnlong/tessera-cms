import { getOperationAST, parse } from "graphql";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { hashToken as sha256Hex } from "./apiTokens";
import { audit } from "./audit";

/**
 * Persisted queries (API-10): GraphQL queries registered by the SHA-256 of their exact text, so
 * frontends send `GET /graphql?id=<hash>` (short, cacheable URLs) or Apollo's persisted-query
 * extension. With lockdown on, an environment's tokens and public reads may run only these; the
 * Studio's playground is exempt.
 */

export { sha256Hex };

/** A SHA-256 hash as clients send it: 64 lowercase hex characters. */
export const HASH_PATTERN = /^[0-9a-f]{64}$/;
export const MAX_PERSISTED_QUERIES_PER_PUSH = 200;
export const MAX_QUERY_LENGTH = 100_000;
const MAX_NAME_LENGTH = 200;

export async function findPersisted(
  ctx: QueryCtx,
  environmentId: Id<"environments">,
  hash: string,
): Promise<Doc<"persistedQueries"> | null> {
  return await ctx.db
    .query("persistedQueries")
    .withIndex("by_env_hash", (q) => q.eq("environmentId", environmentId).eq("hash", hash))
    .first();
}

export async function isLockedDown(
  ctx: QueryCtx,
  environmentId: Id<"environments">,
): Promise<boolean> {
  const row = await ctx.db
    .query("persistedQueryLockdowns")
    .withIndex("by_env", (q) => q.eq("environmentId", environmentId))
    .first();
  return row !== null;
}

/**
 * The response refusing `query` under lockdown, or null when it may run: lockdown is off, or the
 * query's text is a registered one (sent by id, or in full).
 */
export async function lockdownRefusal(
  ctx: QueryCtx,
  environmentId: Id<"environments">,
  query: string,
): Promise<{ status: number; body: string } | null> {
  if (!(await isLockedDown(ctx, environmentId))) return null;
  if (await findPersisted(ctx, environmentId, await sha256Hex(query))) return null;
  return {
    status: 403,
    body: JSON.stringify({
      errors: [
        {
          message:
            "This environment runs only persisted queries: send a registered query's id (its SHA-256)",
          extensions: { code: "PERSISTED_QUERY_REQUIRED" },
        },
      ],
    }),
  };
}

/** A query a push can't register: which one (by position) and why. */
export class PersistedQueryError extends Error {
  constructor(
    readonly code: "BAD_REQUEST" | "HASH_MISMATCH",
    message: string,
    readonly index: number,
  ) {
    super(message);
  }
}

export interface QueryInput {
  query: string;
  name?: string | null | undefined;
  hash?: string | undefined;
}

/**
 * Registers queries in the environment, keyed by hash: registering one again only renames it.
 * With `prune`, the environment's other queries are deleted. Every query is checked first.
 */
export async function registerQueries(
  ctx: MutationCtx,
  args: {
    environment: Doc<"environments">;
    actorId: string;
    queries: QueryInput[];
    prune?: boolean | undefined;
  },
): Promise<{
  registered: { hash: string; name: string | null; created: boolean }[];
  pruned: string[];
}> {
  const { environment, actorId } = args;
  if (args.queries.length > MAX_PERSISTED_QUERIES_PER_PUSH) {
    throw new PersistedQueryError(
      "BAD_REQUEST",
      `Register at most ${MAX_PERSISTED_QUERIES_PER_PUSH} queries at once`,
      MAX_PERSISTED_QUERIES_PER_PUSH,
    );
  }
  const checked: { hash: string; query: string; name: string | null; given: boolean }[] = [];
  for (const [index, input] of args.queries.entries()) {
    if (!input.query.trim() || input.query.length > MAX_QUERY_LENGTH) {
      throw new PersistedQueryError(
        "BAD_REQUEST",
        `A query has 1 to ${MAX_QUERY_LENGTH} characters`,
        index,
      );
    }
    let operationName: string | null = null;
    try {
      operationName = getOperationAST(parse(input.query))?.name?.value ?? null;
    } catch (error) {
      throw new PersistedQueryError(
        "BAD_REQUEST",
        `${args.queries.length === 1 ? "This query" : `Query ${index + 1}`} isn't valid GraphQL: ${error instanceof Error ? error.message : String(error)}`,
        index,
      );
    }
    const hash = await sha256Hex(input.query);
    if (input.hash !== undefined && input.hash.toLowerCase() !== hash) {
      throw new PersistedQueryError(
        "HASH_MISMATCH",
        `Query ${index + 1}'s hash doesn't match its text (expected ${hash})`,
        index,
      );
    }
    const given = typeof input.name === "string" && input.name.trim() !== "";
    const name = given ? (input.name ?? "").trim().slice(0, MAX_NAME_LENGTH) : operationName;
    checked.push({ hash, query: input.query, name, given });
  }

  const registered: { hash: string; name: string | null; created: boolean }[] = [];
  for (const item of checked) {
    const existing = await findPersisted(ctx, environment._id, item.hash);
    if (existing) {
      if (item.given && existing.name !== item.name) {
        await ctx.db.patch(existing._id, { name: item.name });
      }
      registered.push({
        hash: item.hash,
        name: item.given ? item.name : existing.name,
        created: false,
      });
      continue;
    }
    await ctx.db.insert("persistedQueries", {
      projectId: environment.projectId,
      environmentId: environment._id,
      hash: item.hash,
      query: item.query,
      name: item.name,
      createdBy: actorId,
    });
    registered.push({ hash: item.hash, name: item.name, created: true });
  }
  const pruned: string[] = [];
  if (args.prune) {
    const keep = new Set(checked.map((item) => item.hash));
    const rows = await ctx.db
      .query("persistedQueries")
      .withIndex("by_env_hash", (q) => q.eq("environmentId", environment._id))
      .collect();
    for (const row of rows) {
      if (keep.has(row.hash)) continue;
      await ctx.db.delete(row._id);
      pruned.push(row.hash);
    }
  }
  const created = registered.filter((item) => item.created).length;
  if (created > 0 || pruned.length > 0) {
    await audit(ctx, {
      projectId: environment.projectId,
      environmentId: environment._id,
      actorId,
      action: "persistedQuery.register",
      targetType: "environment",
      targetId: environment._id,
      details: { created, pruned: pruned.length },
    });
  }
  return { registered, pruned };
}
