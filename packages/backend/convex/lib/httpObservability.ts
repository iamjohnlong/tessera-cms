import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import { TOKEN_LOOKUP_LENGTH } from "./apiTokens";
import { errorMessage, type LogLevel, logEvent } from "./log";
import { parseTraceparent, randomHex } from "./otlp";

/**
 * Request logging and tracing of the HTTP APIs (OPS-04, docs/OBSERVABILITY.md). `instrumented`
 * wraps a route handler: every request writes one `api.request` log line (kind, method, path,
 * status, duration, the token's prefix, the public project, cache outcome), and with
 * `TESSERA_OTEL_ENDPOINT` set also buffers a span for convex/telemetry.ts to export. Neither
 * ever changes the response or fails the request.
 */

type Handler = (ctx: ActionCtx, request: Request) => Promise<Response>;

/** The token's stored prefix (shown in the Studio), never the secret. */
function tokenPrefix(request: Request): string | undefined {
  const authorization = request.headers.get("Authorization") ?? "";
  return authorization.startsWith("Bearer ")
    ? authorization.slice(7).trim().slice(0, TOKEN_LOOKUP_LENGTH) || undefined
    : undefined;
}

export function instrumented(kind: string, handler: Handler): Handler {
  return async (ctx, request) => {
    const startMs = Date.now();
    let response: Response | undefined;
    let failure: unknown;
    try {
      response = await handler(ctx, request);
      return response;
    } catch (error) {
      failure = error;
      throw error;
    } finally {
      const durationMs = Date.now() - startMs;
      const status = response?.status ?? 500;
      const url = new URL(request.url);
      const token = tokenPrefix(request);
      const project =
        url.searchParams.get("project") ?? request.headers.get("X-Tessera-Project") ?? undefined;
      const cache = response?.headers.get("Tessera-Edge-Cache") ?? undefined;
      const level: LogLevel = status >= 500 ? "error" : status === 429 ? "warn" : "info";
      logEvent(level, "api.request", {
        kind,
        method: request.method,
        path: url.pathname,
        status,
        durationMs,
        token,
        project,
        cache,
        error: failure === undefined ? undefined : errorMessage(failure),
      });
      if (process.env.TESSERA_OTEL_ENDPOINT) {
        const parent = parseTraceparent(request.headers.get("traceparent"));
        try {
          await ctx.runMutation(internal.telemetry.record, {
            span: {
              traceId: parent?.traceId ?? randomHex(16),
              spanId: randomHex(8),
              ...(parent ? { parentSpanId: parent.parentSpanId } : {}),
              name: `${request.method} ${kind === "rest" ? "/rest/v1" : url.pathname}`,
              kind,
              startMs,
              durationMs,
              status,
              attributes: {
                "http.request.method": request.method,
                "url.path": url.pathname,
                ...(token ? { "tessera.token.prefix": token } : {}),
                ...(project ? { "tessera.project": project } : {}),
                ...(cache ? { "tessera.cache": cache } : {}),
              },
            },
          });
        } catch (error) {
          logEvent("warn", "otel.record_failed", { error: errorMessage(error) });
        }
      }
    }
  };
}
