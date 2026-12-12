import { type HttpRouter, ROUTABLE_HTTP_METHODS } from "convex/server";
import { ConvexError, v } from "convex/values";
import { validate } from "convex-helpers/validators";
import { internal } from "../_generated/api";
import { httpAction } from "../_generated/server";
import { limitContentRequest } from "./rateLimits";
import { ScimError } from "./scim";

/**
 * SCIM 2.0 endpoints under `<CONVEX_SITE_URL>/scim/v2` (docs/SSO.md). Each request needs a SCIM
 * token (`Authorization: Bearer tscim_…`), counts against the per-token rate limit of
 * lib/rateLimits.ts, and runs in one transaction (`scim.handle`).
 */
const PREFIX = "/scim/v2/";

const scimJson = (status: number, body: string | null) =>
  new Response(status === 204 ? null : body, {
    status,
    headers: { "Content-Type": "application/scim+json", "Cache-Control": "no-store" },
  });

const scimError = (error: ScimError) => scimJson(error.status, JSON.stringify(error.body));

/** What `scim.handle` throws for a SCIM error, and what `fail()` throws from shared helpers. */
const scimErrorDataV = v.object({ status: v.number(), body: v.string() });
const appErrorDataV = v.object({
  code: v.string(),
  message: v.string(),
  details: v.optional(v.any()),
});
const STATUS: Record<string, number> = { CONFLICT: 409, FORBIDDEN: 403, NOT_FOUND: 404 };

export function registerScimRoutes(http: HttpRouter) {
  const handler = httpAction(async (ctx, request) => {
    const authorization = request.headers.get("Authorization") ?? "";
    const token = /^bearer\s+/i.test(authorization) ? authorization.replace(/^bearer\s+/i, "") : "";
    if (!token) return scimError(new ScimError(401, "Send a SCIM token as a Bearer token"));
    const limited = await limitContentRequest(ctx, request, token.trim(), undefined, true);
    if (limited) {
      const response = scimError(new ScimError(429, "Too many requests", "tooMany"));
      response.headers.set("Retry-After", String(Math.ceil(limited.retryAfterMs / 1000)));
      return response;
    }
    const url = new URL(request.url);
    let path: string[];
    try {
      path = url.pathname.slice(PREFIX.length).split("/").filter(Boolean).map(decodeURIComponent);
    } catch {
      return scimError(new ScimError(400, "The path isn't valid percent-encoding", "invalidPath"));
    }
    const body =
      request.method === "GET" || request.method === "DELETE" ? undefined : await request.text();
    try {
      const response = await ctx.runMutation(internal.scim.handle, {
        token: token.trim(),
        method: request.method,
        path,
        query: url.search,
        ...(body === undefined ? {} : { body }),
      });
      return scimJson(response.status, response.body);
    } catch (error) {
      if (!(error instanceof ConvexError)) throw error;
      const data: unknown = error.data;
      if (validate(scimErrorDataV, data)) return scimJson(data.status, data.body);
      // e.g. CONFLICT: the last active instance owner can't be deactivated.
      if (validate(appErrorDataV, data)) {
        return scimError(new ScimError(STATUS[data.code] ?? 400, data.message));
      }
      throw error;
    }
  });
  for (const method of ROUTABLE_HTTP_METHODS) {
    if (method === "OPTIONS") continue;
    http.route({ pathPrefix: PREFIX, method, handler });
  }
}
