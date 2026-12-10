import type { HttpRouter } from "convex/server";
import { ConvexError, type Validator, v } from "convex/values";
import { validate } from "convex-helpers/validators";
import { internal } from "../_generated/api";
import { type ActionCtx, httpAction } from "../_generated/server";
import { managementLimited } from "./rateLimits";
import { tokenIpGuarded } from "./tokenIp";
import { bundleSegmentV, importAssetV } from "./transfer";
import { bundleEntryV, bundleTermV } from "./transferSchema";

/**
 * The management API's export and import endpoints, for `tessera export` and `tessera import`.
 * Every call sends an API token as `Authorization: Bearer <token>`; errors come back as
 * `{ error: { code, message, details? } }` with the status their code implies.
 */

const STATUS: Record<string, number> = {
  BAD_REQUEST: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  // Config as code and migrations (lib/configHttp.ts), which share these helpers.
  STALE_CHANGESET: 409,
  CONFIRMATION_REQUIRED: 409,
  LOCALE_IN_USE: 409,
  INVALID_SCHEMA: 422,
  VALIDATION_FAILED: 422,
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    // Called with tokens, never cookies, so any origin may read the answer: apps and the
    // Studio's playground call the Management API from the browser (preflights: convex/http.ts).
    headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" },
  });

class BadRequest extends Error {}

/** The body, checked against `validator`. */
export async function bodyOf<T>(
  request: Request,
  validator: Validator<T, "required", string>,
  shape: string,
) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new BadRequest(`Send JSON: ${shape}`);
  }
  if (!validate(validator, body)) throw new BadRequest(`Send ${shape}`);
  return body;
}

export type Run = (ctx: ActionCtx, token: string, request: Request) => Promise<unknown>;

/** A management route: the bearer token, the `run` result as JSON, errors as `{ error }`. */
export function handler(run: Run) {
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
          return json(200, await run(ctx, token, request));
        } catch (error) {
          if (error instanceof BadRequest) {
            return json(400, { error: { code: "BAD_REQUEST", message: error.message } });
          }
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

/** `cursor` and `limit` from the query string. */
function pageOf(request: Request) {
  const params = new URL(request.url).searchParams;
  return { cursor: params.get("cursor") || null, numItems: Number(params.get("limit")) || 50 };
}

export function registerTransferRoutes(http: HttpRouter): void {
  const route = (method: "GET" | "POST", path: string, run: Run) =>
    http.route({ path: `/management/v1/${path}`, method, handler: handler(run) });

  route("GET", "export", (ctx, token) =>
    ctx.runQuery(internal.transfer.tokenExportHeader, { token }),
  );
  route("GET", "export/entries", (ctx, token, request) =>
    ctx.runQuery(internal.transfer.tokenExportEntries, { token, ...pageOf(request) }),
  );
  route("GET", "export/assets", (ctx, token, request) =>
    ctx.runQuery(internal.transfer.tokenExportAssets, { token, ...pageOf(request) }),
  );
  route("GET", "export/terms", (ctx, token, request) =>
    ctx.runQuery(internal.transfer.tokenExportTerms, { token, ...pageOf(request) }),
  );
  route("POST", "import/segments", async (ctx, token, request) => {
    const body = await bodyOf(
      request,
      v.object({
        segments: v.array(bundleSegmentV),
        maxVariantsPerEntry: v.optional(v.number()),
      }),
      "{ segments: [{ apiId, name, description? }], maxVariantsPerEntry? }",
    );
    return await ctx.runMutation(internal.transfer.tokenImportSegments, { token, ...body });
  });
  route("POST", "import/terms", async (ctx, token, request) => {
    const body = await bodyOf(
      request,
      v.object({ source: v.string(), terms: v.array(bundleTermV) }),
      "{ source, terms: [{ id, taxonomy, apiId, name, names?, parent, position }] }",
    );
    return await ctx.runMutation(internal.transfer.tokenImportTerms, { token, ...body });
  });
  route("POST", "import/entries", async (ctx, token, request) => {
    const body = await bodyOf(
      request,
      v.object({
        source: v.string(),
        pass: v.union(v.literal("create"), v.literal("link")),
        entries: v.array(bundleEntryV),
        locales: v.optional(v.record(v.string(), v.string())),
      }),
      "{ source, pass: 'create' | 'link', entries, locales? }",
    );
    return await ctx.runMutation(internal.transfer.tokenImportEntries, {
      token,
      source: body.source,
      pass: body.pass,
      entries: body.entries,
      locales: body.locales ?? {},
    });
  });
  route("POST", "import/assets/lookup", async (ctx, token, request) => {
    const body = await bodyOf(
      request,
      v.object({
        source: v.string(),
        assets: v.array(v.object({ id: v.string(), sha256: v.optional(v.string()) })),
      }),
      "{ source, assets: [{ id, sha256? }] }",
    );
    return await ctx.runMutation(internal.transfer.tokenLookupAssets, { token, ...body });
  });
  route("POST", "import/assets/upload-url", async (ctx, token) => ({
    url: await ctx.runMutation(internal.transfer.tokenUploadUrl, { token }),
  }));
  route("POST", "import/assets", async (ctx, token, request) => {
    const body = await bodyOf(
      request,
      v.object({ source: v.string(), asset: importAssetV, storageId: v.id("_storage") }),
      "{ source, asset: { id, fileName, alt?, title?, focalPoint? }, storageId }",
    );
    return await ctx.runMutation(internal.transfer.tokenCommitAsset, { token, ...body });
  });
}
