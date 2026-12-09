import { MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components, internal } from "../_generated/api";
import type { ActionCtx, MutationCtx } from "../_generated/server";
import { hashToken } from "./apiTokens";
import type { ApiKind } from "./usageSchema";

/**
 * Limits of the Content API (GraphQL, REST and MCP), read from the deployment's environment
 * variables on every request so a change applies without a deploy:
 * - `TESSERA_RATE_LIMIT_TOKEN`: requests per minute per API token (default 600);
 * - `TESSERA_RATE_LIMIT_PUBLIC`: requests per minute per client IP without a token (default 120);
 * - `TESSERA_MAX_REQUEST_BYTES`: the largest GraphQL request, body or query string (default 100 KB);
 * - `TESSERA_GRAPHQL_MAX_DEPTH`: how deeply a GraphQL query may nest fields (default 10).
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

/**
 * The calling client's IP, from the proxy in front of the deployment. A client can send its own
 * `X-Forwarded-For`, so only the last entry (the one the proxy appended) is trusted.
 */
function clientIp(request: Request): string {
  const forwarded = request.headers.get("X-Forwarded-For")?.split(",").at(-1)?.trim();
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Real-IP") ||
    forwarded ||
    "unknown"
  );
}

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
  if (metered) {
    return await ctx.runMutation(internal.usage.admitRequest, {
      kind: metered.kind,
      bucket,
      perMinute,
      ...(perMinute > 0 ? { key: token ? await hashToken(token) : clientIp(request) } : {}),
      ...(token ? { token } : metered.project ? { project: metered.project } : {}),
    });
  }
  if (perMinute === 0) return null;
  const key = token ? await hashToken(token) : clientIp(request);
  return await limitBucket(ctx, bucket, key, perMinute);
}

/** Takes one request from a limiter bucket; from an action or inside a mutation. */
export async function limitBucket(
  ctx: ActionCtx | MutationCtx,
  bucket: "contentApiToken" | "contentApiPublic",
  key: string,
  perMinute: number,
): Promise<{ retryAfterMs: number } | null> {
  const status = await rateLimiter.limit(ctx, bucket, {
    key,
    config: { kind: "token bucket", rate: perMinute, period: MINUTE, capacity: perMinute },
  });
  return status.ok ? null : { retryAfterMs: status.retryAfter };
}
