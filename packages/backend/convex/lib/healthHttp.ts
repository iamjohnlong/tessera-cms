import type { HttpRouter } from "convex/server";
import { internal } from "../_generated/api";
import { httpAction } from "../_generated/server";
import schema from "../schema";
import { HEARTBEAT_LATE_MS } from "./health";
import { errorMessage, logEvent } from "./log";

/**
 * `GET /health` (OPS-04, docs/OBSERVABILITY.md): liveness for uptime monitors and load
 * balancers, without authentication. It answers 200 when the database answers, with the time,
 * a fingerprint of the deployed schema (it changes with every deploy that changes a table) and
 * whether scheduled jobs run; 503 when the database doesn't answer. It shows nothing about
 * projects; the Studio's Settings → Health page has the details.
 */

let fingerprint: Promise<string> | undefined;

/** The first 12 hex characters of the SHA-256 of every table's name and validator. */
function schemaFingerprint(): Promise<string> {
  fingerprint ??= (async () => {
    const tables = Object.entries(schema.tables)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, table]) => [name, table.validator]);
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(JSON.stringify(tables)),
    );
    return Array.from(new Uint8Array(digest).slice(0, 6), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
  })();
  return fingerprint;
}

const HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
};

export function registerHealthRoutes(http: HttpRouter): void {
  http.route({
    path: "/health",
    method: "GET",
    handler: httpAction(async (ctx) => {
      const started = Date.now();
      const time = new Date(started).toISOString();
      try {
        const { heartbeatAt } = await ctx.runQuery(internal.health.ping, {});
        const latencyMs = Date.now() - started;
        const cronsLate = heartbeatAt === null || started - heartbeatAt > HEARTBEAT_LATE_MS;
        return new Response(
          JSON.stringify({
            status: cronsLate ? "degraded" : "ok",
            time,
            schema: await schemaFingerprint(),
            database: { ok: true, latencyMs },
            crons: {
              ok: !cronsLate,
              lastHeartbeat: heartbeatAt === null ? null : new Date(heartbeatAt).toISOString(),
            },
          }),
          { status: 200, headers: HEADERS },
        );
      } catch (error) {
        logEvent("error", "health.failed", { error: errorMessage(error) });
        return new Response(JSON.stringify({ status: "down", time, database: { ok: false } }), {
          status: 503,
          headers: HEADERS,
        });
      }
    }),
  });
}
