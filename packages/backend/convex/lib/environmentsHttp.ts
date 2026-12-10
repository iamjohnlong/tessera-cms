import type { HttpRouter } from "convex/server";
import { ConvexError, v } from "convex/values";
import { validate } from "convex-helpers/validators";
import { internal } from "../_generated/api";
import { type ActionCtx, httpAction } from "../_generated/server";
import { managementLimited } from "./rateLimits";
import { tokenIpGuarded } from "./tokenIp";

/**
 * The management API's environment endpoints (convex/environmentsManagement.ts; see
 * docs/ENVIRONMENTS.md). Every call sends an API token as `Authorization: Bearer <token>`;
 * errors come back as `{ error: { code, message, details? } }` with the status their code implies.
 */

const STATUS: Record<string, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  STALE_CHANGESET: 409,
  INVALID_SCHEMA: 422,
  VALIDATION_FAILED: 422,
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const badRequest = (message: string) => json(400, { error: { code: "BAD_REQUEST", message } });

type Run = (
  ctx: ActionCtx,
  token: string,
  request: Request,
) => Promise<Response | { status: number; body: unknown }>;

function handler(run: Run) {
  // IP allowlists (lib/tokenIp.ts), then the per-token limit, usage counter and lastUsedAt.
  return httpAction(
    tokenIpGuarded(
      managementLimited(async (ctx, request) => {
        const authorization = request.headers.get("Authorization") ?? "";
        const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
        if (!token) {
          return json(401, {
            error: {
              code: "UNAUTHENTICATED",
              message: "Send an API token as `Authorization: Bearer <token>`",
            },
          });
        }
        try {
          const result = await run(ctx, token, request);
          return result instanceof Response ? result : json(result.status, result.body);
        } catch (error) {
          if (
            error instanceof ConvexError &&
            typeof error.data === "object" &&
            error.data !== null
          ) {
            const data: Record<string, unknown> = error.data;
            return json(STATUS[String(data.code)] ?? 400, { error: data });
          }
          throw error;
        }
      }),
    ),
  );
}

async function bodyOf(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

const cloneBodyV = v.object({
  from: v.string(),
  apiId: v.string(),
  displayName: v.optional(v.string()),
  includeContent: v.optional(v.boolean()),
  includeVersions: v.optional(v.boolean()),
});
const promoteBodyV = v.object({ alias: v.string(), environment: v.string() });
const rollbackBodyV = v.object({ alias: v.string() });
const diffBodyV = v.object({ from: v.string(), to: v.string(), title: v.optional(v.string()) });

export function registerEnvironmentRoutes(http: HttpRouter): void {
  const route = (method: "GET" | "POST", path: string, run: Run) =>
    http.route({ path: `/management/v1/${path}`, method, handler: handler(run) });

  route("GET", "environments", async (ctx, token) => ({
    status: 200,
    body: await ctx.runQuery(internal.environmentsManagement.list, { token }),
  }));
  route("POST", "environments/clone", async (ctx, token, request) => {
    const body = await bodyOf(request);
    if (!validate(cloneBodyV, body)) {
      return badRequest("Send { from, apiId, displayName?, includeContent?, includeVersions? }");
    }
    return {
      status: 202,
      body: await ctx.runMutation(internal.environmentsManagement.clone, {
        token,
        from: body.from,
        apiId: body.apiId,
        ...(body.displayName !== undefined ? { displayName: body.displayName } : {}),
        includeContent: body.includeContent === true,
        includeVersions: body.includeVersions === true,
      }),
    };
  });
  route("GET", "environments/clone", async (ctx, token, request) => {
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return badRequest("Send ?id=<clone id>");
    return {
      status: 200,
      body: await ctx.runQuery(internal.environmentsManagement.cloneStatus, { token, id }),
    };
  });
  route("POST", "aliases/promote", async (ctx, token, request) => {
    const body = await bodyOf(request);
    if (!validate(promoteBodyV, body)) return badRequest("Send { alias, environment }");
    return {
      status: 200,
      body: await ctx.runMutation(internal.environmentsManagement.promote, { token, ...body }),
    };
  });
  route("POST", "aliases/rollback", async (ctx, token, request) => {
    const body = await bodyOf(request);
    if (!validate(rollbackBodyV, body)) return badRequest("Send { alias }");
    return {
      status: 200,
      body: await ctx.runMutation(internal.environmentsManagement.rollback, { token, ...body }),
    };
  });
  route("GET", "schema/diff", async (ctx, token, request) => {
    const params = new URL(request.url).searchParams;
    const from = params.get("from");
    const to = params.get("to");
    if (!from || !to) return badRequest("Send ?from=<environment>&to=<environment>");
    return {
      status: 200,
      body: await ctx.runQuery(internal.environmentsManagement.diff, { token, from, to }),
    };
  });
  route("POST", "schema/diff", async (ctx, token, request) => {
    const body = await bodyOf(request);
    if (!validate(diffBodyV, body)) return badRequest("Send { from, to, title? }");
    const result: { changesetId: string | null } = await ctx.runMutation(
      internal.environmentsManagement.proposeDiff,
      { token, ...body },
    );
    return { status: result.changesetId ? 201 : 200, body: result };
  });
}
