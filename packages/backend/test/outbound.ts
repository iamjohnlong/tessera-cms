import { vi } from "vitest";

/**
 * The guarded fetch's network half (convex/lib/outboundNet.ts) for every test: names resolve to a
 * public documentation address unless a test says otherwise (`vi.mocked(resolveHost)`), and
 * requests go to the global `fetch`, which tests stub. The checks in convex/outbound.ts run for
 * real.
 */
vi.mock("../convex/lib/outboundNet", () => ({
  resolveHost: vi.fn(async (hostname: string) =>
    /^[\d.]+$/.test(hostname) || hostname.includes(":")
      ? [{ address: hostname, family: hostname.includes(":") ? 6 : 4 }]
      : [{ address: "93.184.215.14", family: 4 }],
  ),
  send: vi.fn(
    (
      url: URL,
      init: {
        method: string;
        headers: Record<string, string>;
        body?: string | ArrayBuffer;
        signal: AbortSignal;
      },
    ) =>
      fetch(url.toString(), {
        method: init.method,
        headers: init.headers,
        ...(init.body === undefined ? {} : { body: init.body }),
        redirect: "manual",
        signal: init.signal,
      }),
  ),
}));
