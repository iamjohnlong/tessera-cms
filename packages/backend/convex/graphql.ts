import { v } from "convex/values";
import { type ExecutionResult, type GraphQLSchema, graphql } from "graphql";
import type { Doc } from "./_generated/dataModel";
import { internalQuery } from "./_generated/server";
import { authenticateToken } from "./lib/apiTokens";
import { buildContentSchema } from "./lib/graphqlSchema";
import { loadSnapshot } from "./lib/snapshot";

/** How often a token's `lastUsedAt` is refreshed; mirrors `apiTokens.touch`. */
const LAST_USED_RESOLUTION_MS = 60_000;

/**
 * Generated schemas, reused across requests while the isolate lives. The key covers everything
 * the schema is built from: the schema version, locales and stages.
 */
const schemas = new Map<string, GraphQLSchema>();
const SCHEMA_CACHE_SIZE = 20;

function schemaFor(
  environment: Doc<"environments">,
  snapshot: Parameters<typeof buildContentSchema>[1],
): GraphQLSchema {
  const key = JSON.stringify([
    environment._id,
    environment.schemaVersion,
    environment.defaultLocale,
    environment.locales,
    environment.stages.map((stage) => stage.apiId),
  ]);
  let schema = schemas.get(key);
  if (!schema) {
    schema = buildContentSchema(environment, snapshot);
    if (schemas.size >= SCHEMA_CACHE_SIZE) {
      const oldest = schemas.keys().next().value;
      if (oldest !== undefined) schemas.delete(oldest);
    }
    schemas.set(key, schema);
  }
  return schema;
}

const errorBody = (message: string, code: string) =>
  JSON.stringify({ errors: [{ message, extensions: { code } }] });

/**
 * Runs one GraphQL request for an API token. The whole operation executes inside this query, so
 * it reads one consistent snapshot. The body is returned as JSON text, ready to send.
 */
export const execute = internalQuery({
  args: {
    token: v.string(),
    query: v.string(),
    variables: v.optional(v.string()),
    operationName: v.optional(v.string()),
  },
  returns: v.object({
    status: v.number(),
    body: v.string(),
    touchTokenId: v.optional(v.id("apiTokens")),
  }),
  handler: async (ctx, args) => {
    const token = await authenticateToken(ctx, args.token);
    if (!token) {
      return { status: 401, body: errorBody("Invalid or expired API token", "UNAUTHENTICATED") };
    }
    if (!token.permissions.includes("content:read")) {
      return { status: 403, body: errorBody("This token can't read content", "FORBIDDEN") };
    }
    const environment = await ctx.db.get(token.environmentId);
    if (!environment) {
      return { status: 404, body: errorBody("Environment not found", "NOT_FOUND") };
    }
    let variableValues: Record<string, unknown> | undefined;
    if (args.variables) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(args.variables);
      } catch {
        parsed = undefined;
      }
      if (typeof parsed !== "object" || Array.isArray(parsed)) {
        return { status: 400, body: errorBody("variables must be a JSON object", "BAD_REQUEST") };
      }
      variableValues = parsed === null ? undefined : Object.fromEntries(Object.entries(parsed));
    }
    const snapshot = await loadSnapshot(ctx, environment._id);
    const result: ExecutionResult = await graphql({
      schema: schemaFor(environment, snapshot),
      source: args.query,
      variableValues,
      operationName: args.operationName,
      contextValue: {
        ctx,
        snapshot,
        environment,
        stages: token.stages,
        views: new Map(),
      },
    });
    const stale = (token.lastUsedAt ?? 0) < Date.now() - LAST_USED_RESOLUTION_MS;
    return {
      status: result.data === undefined && result.errors ? 400 : 200,
      body: JSON.stringify(result),
      ...(stale ? { touchTokenId: token._id } : {}),
    };
  },
});
