/**
 * Structured logs (OPS-04, docs/OBSERVABILITY.md): one JSON object per line on the console,
 * which Convex shows in its dashboard and log streams forward to Axiom, Datadog or a webhook.
 * Every line has `ts` (ISO 8601), `level`, `event` (a dotted name such as `api.request`) and the
 * event's own fields. Never put secrets, tokens or content into a field: log ids, counts and
 * token prefixes.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

export type LogValue = string | number | boolean | null | undefined;

export type LogFields = Record<string, LogValue>;

/** The longest string field kept; longer values (error messages, URLs) are cut. */
const MAX_STRING = 500;

const WRITERS: Record<LogLevel, (line: string) => void> = {
  debug: (line) => console.debug(line),
  info: (line) => console.log(line),
  warn: (line) => console.warn(line),
  error: (line) => console.error(line),
};

/** The line `logEvent` writes: `ts`, `level`, `event`, then the fields without undefined ones. */
export function formatLogLine(
  level: LogLevel,
  event: string,
  fields: LogFields = {},
  now: number = Date.now(),
): string {
  const line: Record<string, string | number | boolean | null> = {
    ts: new Date(now).toISOString(),
    level,
    event,
  };
  for (const [key, value] of Object.entries(fields)) {
    // The envelope's keys stay what they say.
    if (value === undefined || key === "ts" || key === "level" || key === "event") continue;
    line[key] =
      typeof value === "string" && value.length > MAX_STRING
        ? `${value.slice(0, MAX_STRING)}…`
        : typeof value === "number" && !Number.isFinite(value)
          ? null
          : value;
  }
  return JSON.stringify(line);
}

/** Writes one structured log line at `level`. */
export function logEvent(level: LogLevel, event: string, fields?: LogFields): void {
  WRITERS[level](formatLogLine(level, event, fields));
}

/** An error's message, for an `error` field. */
export function errorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "data" in error) {
    const data: unknown = error.data;
    if (typeof data === "object" && data !== null && "message" in data) {
      return String(data.message);
    }
  }
  return error instanceof Error ? error.message : String(error);
}
