import { v } from "convex/values";
import { type DocumentNode, type GraphQLSchema, getOperationAST, graphql, parse } from "graphql";
import type { Doc } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { requirePermission } from "./lib/access";
import { authenticateToken, isLastUseStale } from "./lib/apiTokens";
import { contentGuard, type Principal } from "./lib/contentRules";
import { type CachePlan, cachePlanV, DeliveryTrace, planCache } from "./lib/delivery";
import { tokenEnvironment as environmentOfToken } from "./lib/environments";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";
import { buildContentSchema, type GraphQLContext, queryDepth } from "./lib/graphqlSchema";
import { lockdownRefusal } from "./lib/persistedQueries";
import { type PublicModels, publicReader, publicStages, publicTargetV } from "./lib/publicAccess";
import { maxQueryDepth } from "./lib/rateLimits";
import { type RemoteNeeds, remoteArgs, remoteNeedsV } from "./lib/remoteCalls";
import { LIVE_UNAVAILABLE, remoteContextFor } from "./lib/remoteContent";
import { loadSnapshot } from "./lib/snapshot";
import { createSourceMaps, type SourceMapRequest } from "./lib/stega";
import { TOKEN_ACTOR } from "./lib/webhooks";

/**
 * Entry points of the GraphQL Content API. They share one executor:
 * - `execute` serves the HTTP endpoint (`/graphql`) for an API token;
 * - `live` is the same request as a Convex query, so `@tessera/client` can subscribe to it and
 *   get a new result whenever the content it read changes;
 * - `executeMutation` serves the same endpoint for a mutation, as a Convex mutation;
 * - `studio` and `studioMutate` run a request as the signed-in member, for the Studio's
 *   playground.
 * Each request runs inside one query, so it reads one consistent snapshot. Results are returned
 * as JSON text: GraphQL field names like `__typename` aren't valid Convex object keys.
 */

/**
 * Generated schemas, reused across requests while the isolate lives. The key covers everything
 * the schema is built from: the schema version, locales and stages.
 */
const schemas = new Map<string, GraphQLSchema>();
const SCHEMA_CACHE_SIZE = 20;

const requestArgs = {
  query: v.string(),
  /** JSON text of the variables object. */
  variables: v.optional(v.string()),
  operationName: v.optional(v.string()),
};

interface GraphQLRequest {
  query: string;
  variables?: string;
  operationName?: string;
}

/** Visual editing: content source maps a token read may ask for (lib/stega.ts). */
const sourceMapArgs = { stega: v.optional(v.boolean()), sourceMap: v.optional(v.boolean()) };

const errorBody = (message: string, code: string) =>
  JSON.stringify({ errors: [{ message, extensions: { code } }] });

/**
 * Runs a request against an environment; `stages` are the stages the caller may read and
 * `defaultStage` the one read when a query doesn't name one. `publicModels` is set for a
 * request without a token: it sees only those models, in their stages.
 */
async function run(
  ctx: QueryCtx,
  environment: Doc<"environments">,
  access: {
    stages: readonly string[];
    defaultStage?: string;
    publicModels?: PublicModels;
    /** Whose content permissions apply (lib/contentRules.ts); absent for public reads. */
    principal?: Principal;
    /** Content source maps the read asked for; token reads only (lib/stega.ts). */
    sourceMaps?: SourceMapRequest;
  },
  request: GraphQLRequest,
  writer?: GraphQLContext["writer"],
  /** Set by the HTTP endpoint, which fetches remote data: the results so far (JSON text). */
  remoteFetch?: { results: string | undefined },
  /** Set by the HTTP endpoint: plan the response's caching for this reader (lib/delivery.ts). */
  cacheFor?: { token: Doc<"apiTokens"> | null },
): Promise<{ status: number; body: string; remote: RemoteNeeds | null; cache?: CachePlan }> {
  // Persisted queries: under lockdown, tokens and public reads run only registered queries;
  // the Studio's playground (a member) is exempt (lib/persistedQueries.ts).
  if (access.principal?.kind !== "user") {
    const refusal = await lockdownRefusal(ctx, environment._id, request.query);
    if (refusal) return { ...refusal, remote: null };
  }
  let document: DocumentNode | undefined;
  try {
    document = parse(request.query);
  } catch {
    // graphql() below reports the syntax error.
  }
  const operation = document && getOperationAST(document, request.operationName);
  const maxDepth = maxQueryDepth();
  if (document && operation && maxDepth > 0 && queryDepth(document, operation) > maxDepth) {
    return {
      status: 400,
      body: errorBody(`The query nests deeper than ${maxDepth} levels`, "QUERY_TOO_DEEP"),
      remote: null,
    };
  }
  let variableValues: Record<string, unknown> | undefined;
  if (request.variables) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(request.variables);
    } catch {
      parsed = undefined;
    }
    if (typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        status: 400,
        body: errorBody("variables must be a JSON object", "BAD_REQUEST"),
        remote: null,
      };
    }
    variableValues = parsed === null ? undefined : Object.fromEntries(Object.entries(parsed));
  }
  const snapshot = await loadSnapshot(ctx, environment._id);
  const guard = access.principal
    ? await contentGuard(ctx, { environment, principal: access.principal, snapshot })
    : undefined;
  // Remote sources (docs/REMOTE-CONTENT.md): their types are part of the schema; their data is
  // fetched only by the HTTP endpoint's action, which runs the request again with the results.
  const remote = await remoteContextFor(
    ctx,
    environment._id,
    remoteFetch?.results,
    remoteFetch && !writer ? undefined : LIVE_UNAVAILABLE,
  );
  const sources = [...remote.sources.values()];
  const key = JSON.stringify([
    environment._id,
    environment.schemaVersion,
    environment.defaultLocale,
    environment.locales,
    environment.stages.map((stage) => stage.apiId),
    access.publicModels ?? null,
    sources.map((source) => [source._id, source.updatedAt]),
  ]);
  let schema = schemas.get(key);
  if (!schema) {
    try {
      schema = buildContentSchema(environment, snapshot, access.publicModels, sources);
    } catch {
      // A source's type names clash with the API's own: serve the API without remote types.
      schema = buildContentSchema(environment, snapshot, access.publicModels);
    }
    if (schemas.size >= SCHEMA_CACHE_SIZE) {
      const oldest = schemas.keys().next().value;
      if (oldest !== undefined) schemas.delete(oldest);
    }
    schemas.set(key, schema);
  }
  const views: GraphQLContext["views"] = new Map();
  const delivery = new DeliveryTrace();
  const sourceMaps = await createSourceMaps(ctx, environment, access.sourceMaps);
  // Source-mapped responses are previews: never stored by caches.
  if (sourceMaps) delivery.noStore();
  const result = await graphql({
    schema,
    source: request.query,
    variableValues,
    operationName: request.operationName,
    contextValue: {
      ctx,
      snapshot,
      environment,
      stages: access.stages,
      ...(access.defaultStage ? { defaultStage: access.defaultStage } : {}),
      ...(writer ? { writer } : {}),
      views,
      delivery,
      ...(guard ? { guard } : {}),
      remote,
      ...(sourceMaps ? { sourceMaps } : {}),
    } satisfies GraphQLContext,
  });
  const status = result.data === undefined && result.errors ? 400 : 200;
  const body = JSON.stringify(
    sourceMaps?.map
      ? { ...result, extensions: { ...result.extensions, tesseraSourceMap: sourceMaps.map } }
      : result,
  );
  // Errors (remote ones included) may be passing: such a response is never stored.
  if (result.errors?.length) delivery.noStore();
  return {
    status,
    body,
    remote: remote.needs(),
    ...(cacheFor
      ? {
          cache: await planCache(ctx, {
            environment,
            snapshot,
            trace: delivery,
            views,
            token: cacheFor.token,
            status,
            body,
          }),
        }
      : {}),
  };
}

/** The token's environment, or the HTTP error to answer with. */
async function tokenEnvironment(
  ctx: QueryCtx,
  secret: string,
): Promise<
  { token: Doc<"apiTokens">; environment: Doc<"environments"> } | { status: number; body: string }
> {
  const token = await authenticateToken(ctx, secret);
  if (!token) {
    return { status: 401, body: errorBody("Invalid or expired API token", "UNAUTHENTICATED") };
  }
  if (!token.permissions.includes("content:read")) {
    return { status: 403, body: errorBody("This token can't read content", "FORBIDDEN") };
  }
  const environment = await environmentOfToken(ctx, token);
  if (!environment) return { status: 404, body: errorBody("Environment not found", "NOT_FOUND") };
  return { token, environment };
}

/** One HTTP request; also reports whether the token's `lastUsedAt` is due for a refresh. */
export const execute = internalQuery({
  args: { token: v.string(), ...requestArgs, ...remoteArgs, ...sourceMapArgs },
  returns: v.object({
    status: v.number(),
    body: v.string(),
    touchTokenId: v.union(v.id("apiTokens"), v.null()),
    remote: remoteNeedsV,
    cache: v.optional(cachePlanV),
  }),
  handler: async (ctx, { token: secret, remoteResults, stega, sourceMap, ...request }) => {
    const auth = await tokenEnvironment(ctx, secret);
    if ("status" in auth) return { ...auth, touchTokenId: null, remote: null };
    const result = await run(
      ctx,
      auth.environment,
      { ...tokenAccess(auth.token), sourceMaps: { stega, sourceMap } },
      request,
      undefined,
      { results: remoteResults },
      { token: auth.token },
    );
    return { ...result, touchTokenId: isLastUseStale(auth.token) ? auth.token._id : null };
  },
});

/**
 * One HTTP request without a token: read-only, limited to the environment's public models in
 * their public stages. Answers 401 like any tokenless request when nothing there is public.
 */
export const executePublic = internalQuery({
  args: { target: publicTargetV, ...requestArgs, ...remoteArgs },
  returns: v.object({
    status: v.number(),
    body: v.string(),
    remote: remoteNeedsV,
    cache: v.optional(cachePlanV),
  }),
  handler: async (ctx, { target, remoteResults, ...request }) => {
    const reader = await publicReader(ctx, target);
    if (!reader) {
      return {
        status: 401,
        body: errorBody("Send an API token as `Authorization: Bearer <token>`", "UNAUTHENTICATED"),
        remote: null,
      };
    }
    return await run(
      ctx,
      reader.environment,
      { stages: publicStages(reader.models), publicModels: reader.models },
      request,
      undefined,
      { results: remoteResults },
      { token: null },
    );
  },
});

/** One HTTP request whose operation is a mutation; it writes as the token. */
export const executeMutation = internalMutation({
  args: { token: v.string(), ...requestArgs },
  returns: v.object({ status: v.number(), body: v.string() }),
  handler: async (ctx, { token: secret, ...request }) => {
    const auth = await tokenEnvironment(ctx, secret);
    if ("status" in auth) return auth;
    const { token, environment } = auth;
    if (isLastUseStale(token)) await ctx.db.patch(token._id, { lastUsedAt: Date.now() });
    const { status, body } = await run(
      ctx,
      environment,
      tokenAccess(token),
      request,
      writerOf(ctx, `${TOKEN_ACTOR}${token._id}`, token.permissions),
    );
    return { status, body };
  },
});

/** What a token reads: its stages, its default stage, under its content permissions. */
const tokenAccess = (token: Doc<"apiTokens">) => ({
  stages: token.stages,
  ...(token.defaultStage ? { defaultStage: token.defaultStage } : {}),
  principal: { kind: "token", tokenId: token._id } as const,
});

const writerOf = (ctx: MutationCtx, actorId: string, permissions: readonly string[]) => ({
  ctx,
  actorId,
  permissions,
});

/** A request as a reactive query: subscribers get a new body whenever the content changes. */
export const live = query({
  args: { token: v.string(), ...requestArgs, ...sourceMapArgs },
  returns: v.string(),
  handler: async (ctx, { token: secret, stega, sourceMap, ...request }) => {
    const auth = await tokenEnvironment(ctx, secret);
    if ("status" in auth) return auth.body;
    const access = { ...tokenAccess(auth.token), sourceMaps: { stega, sourceMap } };
    return (await run(ctx, auth.environment, access, request)).body;
  },
});

/** A request as the signed-in member, who may read every stage: the Studio's playground. */
export const studio = query({
  args: { environmentId: v.id("environments"), ...requestArgs },
  returns: v.string(),
  handler: async (ctx, { environmentId, ...request }) => {
    const environment = await ctx.db.get(environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    const { userId } = await requirePermission(ctx, environment.projectId, "content:read");
    const stages = environment.stages.map((stage) => stage.apiId);
    const principal = { kind: "user", userId } as const;
    return (await run(ctx, environment, { stages, principal }, request)).body;
  },
});

/** A mutation as the signed-in member, with the member's permissions: the playground's writes. */
export const studioMutate = mutation({
  args: { environmentId: v.id("environments"), ...requestArgs },
  returns: v.string(),
  handler: async (ctx, { environmentId, ...request }) => {
    const environment = await ctx.db.get(environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    const access = await requirePermission(ctx, environment.projectId, "content:read");
    const stages = environment.stages.map((stage) => stage.apiId);
    const writer = writerOf(ctx, access.userId, access.permissions);
    const principal = { kind: "user", userId: access.userId } as const;
    return (await run(ctx, environment, { stages, principal }, request, writer)).body;
  },
});
