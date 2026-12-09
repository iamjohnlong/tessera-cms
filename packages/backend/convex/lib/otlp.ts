/**
 * OpenTelemetry export without an SDK (OPS-04, docs/OBSERVABILITY.md): the Content API's request
 * spans and metrics as OTLP/HTTP JSON (opentelemetry-proto 1.x), built by hand so the Convex
 * bundle stays small. convex/telemetry.ts buffers spans and sends these payloads in batches to
 * `TESSERA_OTEL_ENDPOINT` + `/v1/traces` and `/v1/metrics`.
 */

export type SpanAttributes = Record<string, string | number | boolean>;

/** One HTTP request as the buffer stores it. */
export interface RequestSpan {
  /** 32 lowercase hex characters; the caller's from `traceparent` when it sent one. */
  traceId: string;
  /** 16 lowercase hex characters. */
  spanId: string;
  parentSpanId?: string | undefined;
  /** e.g. `POST /graphql`. */
  name: string;
  /** graphql, rest, mcp, management, health… */
  kind: string;
  startMs: number;
  durationMs: number;
  /** The response's HTTP status. */
  status: number;
  attributes: SpanAttributes;
}

export interface OtelResource {
  serviceName: string;
  serviceVersion?: string | undefined;
  /** The deployment, e.g. its Convex URL host. */
  instance?: string | undefined;
}

/** Upper bounds (ms) of the request duration histogram's buckets; the last bucket is open. */
export const DURATION_BUCKETS_MS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];

const SPAN_KIND_SERVER = 2;
const STATUS_UNSET = 0;
const STATUS_ERROR = 2;
const TEMPORALITY_DELTA = 1;
const SCOPE = { name: "tessera", version: "1" };

const keyValues = (attributes: SpanAttributes) =>
  Object.entries(attributes).map(([key, value]) => ({
    key,
    value:
      typeof value === "string"
        ? { stringValue: value }
        : typeof value === "boolean"
          ? { boolValue: value }
          : Number.isInteger(value)
            ? { intValue: String(value) }
            : { doubleValue: value },
  }));

/** Milliseconds since the epoch as OTLP's nanosecond string (64-bit ints are strings in JSON). */
export const nanos = (ms: number) => `${BigInt(Math.round(ms * 1000)) * 1000n}`;

function resourceOf(resource: OtelResource) {
  return {
    attributes: keyValues({
      "service.name": resource.serviceName,
      ...(resource.serviceVersion ? { "service.version": resource.serviceVersion } : {}),
      ...(resource.instance ? { "service.instance.id": resource.instance } : {}),
      "telemetry.sdk.name": "tessera",
      "telemetry.sdk.language": "javascript",
    }),
  };
}

/** An `ExportTraceServiceRequest`: one SERVER span per request; 5xx answers are errors. */
export function tracePayload(spans: readonly RequestSpan[], resource: OtelResource) {
  return {
    resourceSpans: [
      {
        resource: resourceOf(resource),
        scopeSpans: [
          {
            scope: SCOPE,
            spans: spans.map((span) => ({
              traceId: span.traceId,
              spanId: span.spanId,
              ...(span.parentSpanId ? { parentSpanId: span.parentSpanId } : {}),
              name: span.name,
              kind: SPAN_KIND_SERVER,
              startTimeUnixNano: nanos(span.startMs),
              endTimeUnixNano: nanos(span.startMs + span.durationMs),
              attributes: keyValues({
                "tessera.api.kind": span.kind,
                "http.response.status_code": span.status,
                ...span.attributes,
              }),
              status:
                span.status >= 500
                  ? { code: STATUS_ERROR, message: `HTTP ${span.status}` }
                  : { code: STATUS_UNSET },
            })),
          },
        ],
      },
    ],
  };
}

/** `2xx`, `4xx`…: the status attribute metrics group by, to keep their cardinality low. */
export const statusClass = (status: number) => `${Math.floor(status / 100)}xx`;

/**
 * An `ExportMetricsServiceRequest` over the spans (delta temporality, window `fromMs`–`toMs`):
 * `tessera.api.requests` (a counter) and `tessera.api.duration` (a histogram in ms), by API kind
 * and status class.
 */
export function metricsPayload(
  spans: readonly RequestSpan[],
  resource: OtelResource,
  window: { fromMs: number; toMs: number },
) {
  const groups = new Map<string, { kind: string; status: string; durations: number[] }>();
  for (const span of spans) {
    const status = statusClass(span.status);
    const key = `${span.kind}|${status}`;
    let group = groups.get(key);
    if (!group) {
      group = { kind: span.kind, status, durations: [] };
      groups.set(key, group);
    }
    group.durations.push(span.durationMs);
  }
  const startTimeUnixNano = nanos(window.fromMs);
  const timeUnixNano = nanos(window.toMs);
  const points = [...groups.values()].map((group) => ({
    attributes: keyValues({
      "tessera.api.kind": group.kind,
      "http.response.status_class": group.status,
    }),
    startTimeUnixNano,
    timeUnixNano,
    durations: group.durations,
  }));
  return {
    resourceMetrics: [
      {
        resource: resourceOf(resource),
        scopeMetrics: [
          {
            scope: SCOPE,
            metrics: [
              {
                name: "tessera.api.requests",
                description: "Content API requests",
                unit: "{request}",
                sum: {
                  aggregationTemporality: TEMPORALITY_DELTA,
                  isMonotonic: true,
                  dataPoints: points.map(({ durations, ...point }) => ({
                    ...point,
                    asInt: String(durations.length),
                  })),
                },
              },
              {
                name: "tessera.api.duration",
                description: "Content API request duration",
                unit: "ms",
                histogram: {
                  aggregationTemporality: TEMPORALITY_DELTA,
                  dataPoints: points.map(({ durations, ...point }) => {
                    const bucketCounts = new Array<number>(DURATION_BUCKETS_MS.length + 1).fill(0);
                    for (const duration of durations) {
                      const index = DURATION_BUCKETS_MS.findIndex((bound) => duration <= bound);
                      const bucket = index === -1 ? DURATION_BUCKETS_MS.length : index;
                      bucketCounts[bucket] = (bucketCounts[bucket] ?? 0) + 1;
                    }
                    return {
                      ...point,
                      count: String(durations.length),
                      sum: durations.reduce((total, duration) => total + duration, 0),
                      min: Math.min(...durations),
                      max: Math.max(...durations),
                      bucketCounts: bucketCounts.map(String),
                      explicitBounds: DURATION_BUCKETS_MS,
                    };
                  }),
                },
              },
            ],
          },
        ],
      },
    ],
  };
}

/**
 * Headers in OTEL_EXPORTER_OTLP_HEADERS' format: `key=value` pairs separated by commas, values
 * percent-encoded (`Authorization=Bearer%20abc,x-team=cms`). Malformed pairs are skipped.
 */
export function parseOtlpHeaders(text: string | undefined): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const pair of (text ?? "").split(",")) {
    const index = pair.indexOf("=");
    if (index <= 0) continue;
    const key = pair.slice(0, index).trim();
    const raw = pair.slice(index + 1).trim();
    if (!key) continue;
    try {
      headers[key] = decodeURIComponent(raw);
    } catch {
      headers[key] = raw;
    }
  }
  return headers;
}

/** The trace a W3C `traceparent` header continues: its trace id and parent span id. */
export function parseTraceparent(
  header: string | null,
): { traceId: string; parentSpanId: string } | undefined {
  const match = /^[\da-f]{2}-([\da-f]{32})-([\da-f]{16})-[\da-f]{2}$/.exec(
    header?.trim().toLowerCase() ?? "",
  );
  if (!match?.[1] || !match[2] || /^0+$/.test(match[1]) || /^0+$/.test(match[2])) {
    return undefined;
  }
  return { traceId: match[1], parentSpanId: match[2] };
}

/** `bytes` random bytes as lowercase hex: 16 for a trace id, 8 for a span id. */
export function randomHex(bytes: number): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
