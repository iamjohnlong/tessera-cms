import { MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components, internal } from "../_generated/api";
import type { ActionCtx, MutationCtx } from "../_generated/server";
import { hashToken } from "./apiTokens";
import { type ApiRefusal, clientIp } from "./tokenIp";
import type { ApiKind } from "./usageSchema";

/**
 * Limits of the Content API (GraphQL, REST and MCP), read from the deployment's environment
 * variables on every request so a change applies without a deploy:
 * - `TESSERA_RATE_LIMIT_TOKEN`: requests per minute per API token (default 600);
 * - `TESSERA_RATE_LIMIT_PUBLIC`: requests per minute per client IP without a token (default 120);
 * - `TESSERA_MAX_REQUEST_BYTES`: the largest GraphQL request, body or query string (default 100 KB);
 * - `TESSERA_GRAPHQL_MAX_DEPTH`: how deeply a GraphQL query may nest fields (default 10);
 * - `TESSERA_RATE_LIMIT_MANAGEMENT`: Management API requests per minute per API token (default
 *   600), a bucket of its own so CLI runs and content reads don't starve each other.
 * A rate of 0 turns that limit off. Each limit is a token bucket: up to a minute's worth of
 * requests at once, refilled evenly.
 */

const rateLimiter = new RateLimiter(components.rateLimiter);

function envNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : fallback;
}

export const maxRequestBytes = () => envNumber("TESSERA_MAX_REQUEST_BYTES", 100_000);
export const maxQueryDepth = () => envNumber("TESSERA_GRAPHQL_MAX_DEPTH", 10);

/** A metered Content API request: its kind and, without a token, the project it reads. */
export interface MeteredRequest {
  kind: ApiKind;
  project?: string | undefined;
}

/**
 * Counts one Content API request against its token's limit, or its client IP's when it has no
 * token. Returns how long to wait when the limit is used up, else null. Tokens are keyed by
 * their hash, so the limiter's table never holds a secret. With `metered`, the same mutation
 * also adds the request to the usage dashboard's counters (convex/usage.ts `admitRequest`), so
 * metering costs no extra transaction.
 */
export async function limitContentRequest(
  ctx: ActionCtx,
  request: Request,
  token: string,
  metered?: MeteredRequest,
): Promise<{ retryAfterMs: number } | null> {
  const perMinute = token
    ? envNumber("TESSERA_RATE_LIMIT_TOKEN", 600)
    : envNumber("TESSERA_RATE_LIMIT_PUBLIC", 120);
  const bucket = token ? "contentApiToken" : "contentApiPublic";
  // Requests without a token count per client address: see lib/tokenIp.ts for which one.
  const key =
    perMinute === 0
      ? undefined
      : token
        ? await hashToken(token)
        : ((await clientIp(ctx, request)) ?? "unknown");
  if (metered) {
    return await ctx.runMutation(internal.usage.admitRequest, {
      kind: metered.kind,
      bucket,
      perMinute,
      ...(key !== undefined ? { key } : {}),
      ...(token ? { token } : metered.project ? { project: metered.project } : {}),
    });
  }
  if (key === undefined) return null;
  return await limitBucket(ctx, bucket, key, perMinute);
}

/** Takes one request from a limiter bucket; from an action or inside a mutation. */
export async function limitBucket(
  ctx: ActionCtx | MutationCtx,
  bucket: "contentApiToken" | "contentApiPublic" | "managementApi",
  key: string,
  perMinute: number,
): Promise<{ retryAfterMs: number } | null> {
  const status = await rateLimiter.limit(ctx, bucket, {
    key,
    config: { kind: "token bucket", rate: perMinute, period: MINUTE, capacity: perMinute },
  });
  return status.ok ? null : { retryAfterMs: status.retryAfter };
}

type Handler = (ctx: ActionCtx, request: Request) => Promise<Response>;

/**
 * A Management API route (`/management/*`, docs/MANAGEMENT-API.md) behind its per-token limit:
 * 429 with `Retry-After` once the token's bucket is empty. The same mutation counts the request
 * on the usage dashboard (kind `management`) and refreshes the token's `lastUsedAt`.
 */
export function managementLimited(
  handler: Handler,
  refusal: ApiRefusal = (code, message) => ({ error: { code, message } }),
): Handler {
  return async (ctx, request) => {
    const authorization = request.headers.get("Authorization") ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
    if (!token) return await handler(ctx, request);
    const perMinute = envNumber("TESSERA_RATE_LIMIT_MANAGEMENT", 600);
    const limited = await ctx.runMutation(internal.usage.admitRequest, {
      kind: "management",
      bucket: "managementApi",
      perMinute,
      ...(perMinute > 0 ? { key: await hashToken(token) } : {}),
      token,
      touch: true,
    });
    if (!limited) return await handler(ctx, request);
    const seconds = Math.max(1, Math.ceil(limited.retryAfterMs / 1000));
    return new Response(
      JSON.stringify(refusal("RATE_LIMITED", `Too many requests: try again in ${seconds} seconds`)),
      {
        status: 429,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Expose-Headers": "Retry-After",
          "Content-Type": "application/json",
          "Retry-After": String(seconds),
        },
      },
    );
  };
}
