import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ManagementClient } from "./client";
import { ApiError, type RetryOptions } from "./http";

const limited = (retryAfter?: string) =>
  new Response(JSON.stringify({ error: { code: "RATE_LIMITED", message: "Too many requests" } }), {
    status: 429,
    headers: retryAfter ? { "Retry-After": retryAfter } : {},
  });
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

/** A client whose `fetch` answers with `replies` in order, recording the requests. */
function clientWith(replies: Response[], retry?: RetryOptions | false) {
  const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    const reply = replies.shift();
    if (!reply) throw new Error("no more replies");
    return reply;
  });
  const client = new ManagementClient({
    url: "https://demo.convex.site",
    token: "tsr_ci",
    fetch,
    ...(retry === undefined ? {} : { retry }),
  });
  return { client, fetch };
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 9, 12) });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("retrying rate-limited calls", () => {
  it("waits Retry-After seconds, then sends the same request again", async () => {
    const { client, fetch } = clientWith([limited("2"), ok({ token: "tsr_new", apiToken: {} })]);
    const created = client.tokens.create({
      name: "Site",
      permissions: ["content:read"],
      stages: ["PUBLISHED"],
    });
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect((await created).token).toBe("tsr_new");
    expect(fetch).toHaveBeenCalledTimes(2);
    // A POST too: the limiter refuses before the route runs, so nothing was created.
    const [first, second] = fetch.mock.calls;
    expect(second?.[1]?.method).toBe("POST");
    expect(second?.[1]?.body).toBe(first?.[1]?.body);
  });

  it("reads Retry-After as an HTTP date, and backs off without one", async () => {
    const at = new Date(Date.now() + 5000).toUTCString();
    const { client, fetch } = clientWith([limited(at), limited(), ok({ releases: [] })]);
    const releases = client.releases.list();
    await vi.advanceTimersByTimeAsync(4999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    // No Retry-After on the second refusal (attempt 1): 2 seconds.
    await vi.advanceTimersByTimeAsync(2000);
    expect(await releases).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("gives up after the retries, or at once when the wait is too long or retrying is off", async () => {
    const exhausted = clientWith([limited("1"), limited("1"), limited("1")], { retries: 2 });
    const settled = exhausted.client.schema.get().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await settled).toMatchObject({ status: 429, code: "RATE_LIMITED" });
    expect(exhausted.fetch).toHaveBeenCalledTimes(3);

    const tooLong = clientWith([limited("120")], { maxWaitMs: 60_000 });
    await expect(tooLong.client.viewer()).rejects.toBeInstanceOf(ApiError);
    expect(tooLong.fetch).toHaveBeenCalledTimes(1);

    const off = clientWith([limited("1")], false);
    await expect(off.client.viewer()).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect(off.fetch).toHaveBeenCalledTimes(1);
  });

  it("retries GraphQL operations the same way", async () => {
    const refused = new Response(
      JSON.stringify({
        errors: [{ message: "Too many requests", extensions: { code: "RATE_LIMITED" } }],
      }),
      { status: 429, headers: { "Retry-After": "1" } },
    );
    const { client, fetch } = clientWith([refused, ok({ data: { viewer: { project: "demo" } } })]);
    const data = client.graphql("{ viewer { project } }");
    await vi.advanceTimersByTimeAsync(1000);
    expect(await data).toEqual({ viewer: { project: "demo" } });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
