import type { HttpRouter } from "convex/server";
import { internal } from "../_generated/api";
import { type ActionCtx, httpAction } from "../_generated/server";
import {
  authorizationServerMetadata,
  bearerChallenge,
  protectedResourceMetadata,
  studioUrl,
} from "./oauth";
import { limitBucket, limitIp } from "./rateLimits";
import { clientIp } from "./tokenIp";

/**
 * The MCP server's OAuth endpoints (AI-04, lib/oauth.ts, docs/MCP.md):
 * - `GET /.well-known/oauth-protected-resource[/mcp]` (RFC 9728);
 * - `GET /.well-known/oauth-authorization-server` (RFC 8414);
 * - `GET /oauth/authorize`: on to the Studio's consent page, with the same parameters;
 * - `POST /oauth/register` (RFC 7591), `POST /oauth/token`, `POST /oauth/revoke` (RFC 7009).
 * Browser-based MCP clients call them across origins, so every one answers CORS preflights.
 */

export const MCP_CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Mcp-Method, Last-Event-ID",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id, Retry-After",
  "Access-Control-Max-Age": "86400",
};

const jsonResponse = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...MCP_CORS_HEADERS,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...headers,
    },
  });

/** The 401 `/mcp` answers without a usable token: where to get one, and for what. */
export const mcpUnauthorized = (description: string) =>
  jsonResponse(
    401,
    { jsonrpc: "2.0", id: null, error: { code: -32001, message: description } },
    { "WWW-Authenticate": bearerChallenge({ scope: "content:read" }) },
  );

/** Token and revocation requests: form-encoded (RFC 6749), or JSON from lenient clients. */
async function formOf(request: Request): Promise<Record<string, string>> {
  const type = request.headers.get("Content-Type") ?? "";
  const fields: Record<string, string> = {};
  if (type.includes("application/json")) {
    const body: unknown = await request.json().catch(() => null);
    if (typeof body === "object" && body !== null) {
      for (const [key, value] of Object.entries(body)) {
        if (typeof value === "string") fields[key] = value;
      }
    }
  } else {
    for (const [key, value] of new URLSearchParams(await request.text())) fields[key] = value;
  }
  // A client may send its id as HTTP Basic credentials with an empty secret.
  const authorization = request.headers.get("Authorization") ?? "";
  if (!fields.client_id && authorization.startsWith("Basic ")) {
    try {
      const [id] = atob(authorization.slice(6)).split(":");
      if (id) fields.client_id = decodeURIComponent(id);
    } catch {
      // Not Basic credentials after all: the body must carry the client id.
    }
  }
  return fields;
}

const oauthFailure = (error: string, description: string, status = 400) =>
  jsonResponse(status, { error, error_description: description });

/** Requests per minute per address for the unauthenticated registration endpoint. */
const REGISTRATIONS_PER_MINUTE = 10;

async function handleToken(ctx: ActionCtx, request: Request): Promise<Response> {
  if (await limitIp(ctx, request, "oauth-token")) {
    return oauthFailure("slow_down", "Too many requests; try again in a minute", 429);
  }
  const form = await formOf(request);
  const clientId = form.client_id;
  if (!clientId) return oauthFailure("invalid_client", "Send client_id", 401);
  const reply =
    form.grant_type === "authorization_code"
      ? form.code && form.redirect_uri && form.code_verifier
        ? await ctx.runMutation(internal.oauth.exchangeCode, {
            code: form.code,
            clientId,
            redirectUri: form.redirect_uri,
            codeVerifier: form.code_verifier,
            ...(form.resource ? { resource: form.resource } : {}),
          })
        : null
      : form.grant_type === "refresh_token"
        ? form.refresh_token
          ? await ctx.runMutation(internal.oauth.refresh, {
              refreshToken: form.refresh_token,
              clientId,
            })
          : null
        : undefined;
  if (reply === undefined) {
    return oauthFailure(
      "unsupported_grant_type",
      "Use authorization_code (with PKCE) or refresh_token",
    );
  }
  if (reply === null) return oauthFailure("invalid_request", "A required parameter is missing");
  return jsonResponse(reply.status, reply.body, { Pragma: "no-cache" });
}

export function registerOAuthRoutes(http: HttpRouter) {
  const preflight = httpAction(
    async () => new Response(null, { status: 204, headers: MCP_CORS_HEADERS }),
  );
  const get = (path: string, body: () => unknown) => {
    http.route({
      path,
      method: "GET",
      handler: httpAction(async () =>
        jsonResponse(200, body(), { "Cache-Control": "public, max-age=3600" }),
      ),
    });
    http.route({ path, method: "OPTIONS", handler: preflight });
  };
  get("/.well-known/oauth-protected-resource", protectedResourceMetadata);
  get("/.well-known/oauth-protected-resource/mcp", protectedResourceMetadata);
  get("/.well-known/oauth-authorization-server", authorizationServerMetadata);
  // Browser MCP clients preflight their calls to the server itself too.
  http.route({ path: "/mcp", method: "OPTIONS", handler: preflight });

  // People approve on the Studio's consent page, which checks every parameter itself.
  http.route({
    path: "/oauth/authorize",
    method: "GET",
    handler: httpAction(async (_ctx, request) => {
      const target = new URL(`${studioUrl()}/oauth/authorize`);
      target.search = new URL(request.url).search;
      return new Response(null, {
        status: 302,
        headers: { Location: target.toString(), "Cache-Control": "no-store" },
      });
    }),
  });

  http.route({
    path: "/oauth/register",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      const address = (await clientIp(ctx, request)) ?? "unknown";
      const limited = await limitBucket(
        ctx,
        "contentApiPublic",
        `oauth-register:${address}`,
        REGISTRATIONS_PER_MINUTE,
      );
      if (limited) {
        return oauthFailure("slow_down", "Too many registrations; try again in a minute", 429);
      }
      const metadata: unknown = await request.json().catch(() => null);
      const reply = await ctx.runMutation(internal.oauth.register, { metadata });
      return jsonResponse(reply.status, reply.body);
    }),
  });
  http.route({ path: "/oauth/register", method: "OPTIONS", handler: preflight });

  http.route({ path: "/oauth/token", method: "POST", handler: httpAction(handleToken) });
  http.route({ path: "/oauth/token", method: "OPTIONS", handler: preflight });

  http.route({
    path: "/oauth/revoke",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
      if (await limitIp(ctx, request, "oauth-revoke")) {
        return oauthFailure("slow_down", "Too many requests; try again in a minute", 429);
      }
      const form = await formOf(request);
      if (!form.token) return oauthFailure("invalid_request", "Send the token to revoke");
      await ctx.runMutation(internal.oauth.revoke, {
        token: form.token,
        ...(form.client_id ? { clientId: form.client_id } : {}),
      });
      return new Response(null, { status: 200, headers: MCP_CORS_HEADERS });
    }),
  });
  http.route({ path: "/oauth/revoke", method: "OPTIONS", handler: preflight });
}
