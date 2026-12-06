import { schemaOpV } from "@tessera/core";
import { httpRouter } from "convex/server";
import { v } from "convex/values";
import { validate } from "convex-helpers/validators";
import { getOperationAST, parse } from "graphql";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { handleMcp } from "./lib/mcp";

const http = httpRouter();

/** The Content API is read with tokens, never cookies, so any origin may call it. */
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
};

const json = (status: number, body: string) =>
  new Response(body, {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });

const badRequest = (message: string) =>
  json(400, JSON.stringify({ errors: [{ message, extensions: { code: "BAD_REQUEST" } }] }));

/** Whether the request's operation is a mutation; a document that doesn't parse runs as a query, which reports the syntax error. */
function isMutation(query: string, operationName: string | undefined): boolean {
  try {
    return getOperationAST(parse(query), operationName)?.operation === "mutation";
  } catch {
    return false;
  }
}

/**
 * GraphQL Content API. `Authorization: Bearer <token>` picks the project and environment.
 * POST takes `{query, variables, operationName}`; GET takes the same as URL parameters.
 */
const graphqlHandler = httpAction(async (ctx, request) => {
  const token = bearerToken(request);
  if (!token) {
    return json(
      401,
      JSON.stringify({
        errors: [
          {
            message: "Send an API token as `Authorization: Bearer <token>`",
            extensions: { code: "UNAUTHENTICATED" },
          },
        ],
      }),
    );
  }

  let query: unknown;
  let variables: unknown;
  let operationName: unknown;
  if (request.method === "GET") {
    const params = new URL(request.url).searchParams;
    query = params.get("query");
    variables = params.get("variables") ?? undefined;
    operationName = params.get("operationName") ?? undefined;
  } else {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return badRequest("The body must be JSON");
    }
    if (typeof body !== "object" || body === null) return badRequest("The body must be an object");
    query = "query" in body ? body.query : undefined;
    variables =
      "variables" in body && body.variables != null ? JSON.stringify(body.variables) : undefined;
    operationName = "operationName" in body ? body.operationName : undefined;
  }
  if (typeof query !== "string" || !query.trim()) return badRequest("Send a GraphQL query");

  const args = {
    token,
    query,
    ...(typeof variables === "string" ? { variables } : {}),
    ...(typeof operationName === "string" && operationName ? { operationName } : {}),
  };
  if (isMutation(query, args.operationName)) {
    if (request.method === "GET") return badRequest("Send mutations as POST requests");
    const result = await ctx.runMutation(internal.graphql.executeMutation, args);
    return json(result.status, result.body);
  }

  const result = await ctx.runQuery(internal.graphql.execute, args);
  if (result.touchTokenId) {
    await ctx.runMutation(internal.apiTokens.touch, { tokenId: result.touchTokenId });
  }
  return json(result.status, result.body);
});

const bearerToken = (request: Request) => {
  const authorization = request.headers.get("Authorization") ?? "";
  return authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
};

const unauthenticated = () =>
  json(
    401,
    JSON.stringify({
      error: {
        code: "UNAUTHENTICATED",
        message: "Send an API token as `Authorization: Bearer <token>`",
      },
    }),
  );

const REST_PREFIX = "/rest/v1/";

/**
 * REST Content API: `/rest/v1/<collection>[/<id>[/publish|/unpublish]]` and
 * `/rest/v1/openapi.json`. See `rest.ts`.
 */
const restHandler = httpAction(async (ctx, request) => {
  const token = bearerToken(request);
  const restError = (status: number, code: string, message: string) =>
    json(status, JSON.stringify({ error: { code, message } }));
  if (!token) {
    return restError(
      401,
      "UNAUTHENTICATED",
      "Send an API token as `Authorization: Bearer <token>`",
    );
  }
  const url = new URL(request.url);
  const segments = url.pathname
    .slice(url.pathname.indexOf(REST_PREFIX) + REST_PREFIX.length)
    .split("/")
    .filter(Boolean)
    .map(decodeURIComponent);
  const [collection, id, action, ...rest] = segments;
  if (!collection || rest.length > 0) return restError(404, "NOT_FOUND", "No such path");

  if (collection === "openapi.json" && segments.length === 1) {
    if (request.method !== "GET") return restError(405, "METHOD_NOT_ALLOWED", "Use GET");
    const result = await ctx.runQuery(internal.rest.openapi, {
      token,
      baseUrl: `${url.origin}${REST_PREFIX.slice(0, -1)}`,
    });
    if (result.touchTokenId) {
      await ctx.runMutation(internal.apiTokens.touch, { tokenId: result.touchTokenId });
    }
    return json(result.status, result.body);
  }

  // A singleton's actions come straight after it: `/siteSettings/publish`.
  const path = {
    collection,
    ...(id === "publish" || id === "unpublish" ? { action: id } : {}),
    ...(id !== undefined && id !== "publish" && id !== "unpublish" ? { id } : {}),
    ...(action !== undefined ? { action } : {}),
  };
  const params = Object.fromEntries(url.searchParams);
  if (request.method === "GET") {
    const result = await ctx.runQuery(internal.rest.read, { token, path, params });
    if (result.touchTokenId) {
      await ctx.runMutation(internal.apiTokens.touch, { tokenId: result.touchTokenId });
    }
    return json(result.status, result.body);
  }
  const body = await request.text();
  const result = await ctx.runMutation(internal.rest.write, {
    token,
    method: request.method,
    path,
    params,
    ...(body ? { body } : {}),
  });
  return result.status === 204
    ? new Response(null, { status: 204, headers: CORS_HEADERS })
    : json(result.status, result.body);
});

for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"] as const) {
  http.route({ pathPrefix: REST_PREFIX, method, handler: restHandler });
}
http.route({
  pathPrefix: REST_PREFIX,
  method: "OPTIONS",
  handler: httpAction(async () => new Response(null, { status: 204, headers: CORS_HEADERS })),
});

/**
 * Management API for schema-as-code (the CLI): `GET /management/v1/schema` and
 * `POST /management/v1/schema/apply`. See `management.ts`.
 */
http.route({
  path: "/management/v1/schema",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const token = bearerToken(request);
    if (!token) return unauthenticated();
    const result = await ctx.runQuery(internal.management.schema, { token });
    return json(result.status, result.body);
  }),
});
http.route({
  path: "/management/v1/schema/apply",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const token = bearerToken(request);
    if (!token) return unauthenticated();
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      body = undefined;
    }
    if (
      typeof body !== "object" ||
      body === null ||
      !("ops" in body) ||
      !validate(v.array(schemaOpV), body.ops) ||
      !("baseSchemaVersion" in body) ||
      typeof body.baseSchemaVersion !== "number"
    ) {
      return json(
        400,
        JSON.stringify({
          error: {
            code: "BAD_REQUEST",
            message: "Send { baseSchemaVersion, ops, title?, confirmDestructive? }",
          },
        }),
      );
    }
    const result = await ctx.runMutation(internal.management.applySchema, {
      token,
      baseSchemaVersion: body.baseSchemaVersion,
      ops: body.ops,
      title: "title" in body && typeof body.title === "string" ? body.title : "Schema as code",
      confirmDestructive: "confirmDestructive" in body && body.confirmDestructive === true,
    });
    return json(result.status, result.body);
  }),
});

/** MCP server for AI clients; see `lib/mcp.ts`. Only POST: there's no server-sent stream. */
http.route({
  path: "/mcp",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const token = bearerToken(request);
    if (!token) return unauthenticated();
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json(
        400,
        JSON.stringify({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error" },
        }),
      );
    }
    const reply = await handleMcp(ctx, token, body);
    return reply === null
      ? new Response(null, { status: 202, headers: CORS_HEADERS })
      : json(200, JSON.stringify(reply));
  }),
});
http.route({
  path: "/mcp",
  method: "GET",
  handler: httpAction(
    async () => new Response(null, { status: 405, headers: { ...CORS_HEADERS, Allow: "POST" } }),
  ),
});

http.route({ path: "/graphql", method: "POST", handler: graphqlHandler });
http.route({ path: "/graphql", method: "GET", handler: graphqlHandler });
http.route({
  path: "/graphql",
  method: "OPTIONS",
  handler: httpAction(async () => new Response(null, { status: 204, headers: CORS_HEADERS })),
});

export default http;
