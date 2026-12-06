import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";

const http = httpRouter();

/** The Content API is read with tokens, never cookies, so any origin may call it. */
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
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

/**
 * GraphQL Content API. `Authorization: Bearer <token>` picks the project and environment.
 * POST takes `{query, variables, operationName}`; GET takes the same as URL parameters.
 */
const graphqlHandler = httpAction(async (ctx, request) => {
  const authorization = request.headers.get("Authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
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

  const result = await ctx.runQuery(internal.graphql.execute, {
    token,
    query,
    ...(typeof variables === "string" ? { variables } : {}),
    ...(typeof operationName === "string" && operationName ? { operationName } : {}),
  });
  if (result.touchTokenId) {
    await ctx.runMutation(internal.apiTokens.touch, { tokenId: result.touchTokenId });
  }
  return json(result.status, result.body);
});

http.route({ path: "/graphql", method: "POST", handler: graphqlHandler });
http.route({ path: "/graphql", method: "GET", handler: graphqlHandler });
http.route({
  path: "/graphql",
  method: "OPTIONS",
  handler: httpAction(async () => new Response(null, { status: 204, headers: CORS_HEADERS })),
});

export default http;
