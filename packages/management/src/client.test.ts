import { describe, expect, it, vi } from "vitest";
import { ManagementClient } from "./client";
import { ApiError } from "./http";

/** A `fetch` answering every request with `status` and `body`, recording the requests. */
function fakeFetch(status: number, body: unknown) {
  return vi.fn(
    async (_url: string | URL | Request, _init?: RequestInit) =>
      new Response(JSON.stringify(body), { status }),
  );
}

describe("ManagementClient", () => {
  it("sends the token and body to the REST path and returns the answer", async () => {
    const fetch = fakeFetch(200, { token: "tsr_new", apiToken: { id: "t1", name: "Site" } });
    const client = new ManagementClient({
      url: "https://demo.convex.site",
      token: "tsr_ci",
      fetch,
    });
    const created = await client.tokens.create({
      name: "Site",
      permissions: ["content:read"],
      stages: ["PUBLISHED"],
      ipAllowlist: ["203.0.113.0/24"],
    });
    expect(created.token).toBe("tsr_new");
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(String(url)).toBe("https://demo.convex.site/management/v1/tokens");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer tsr_ci");
    expect(JSON.parse(String(init?.body))).toMatchObject({ ipAllowlist: ["203.0.113.0/24"] });
  });

  it("throws REST refusals as ApiErrors with the API's code", async () => {
    const fetch = fakeFetch(403, {
      error: { code: "IP_NOT_ALLOWED", message: "This token can't be used from 192.0.2.1" },
    });
    const client = new ManagementClient({
      url: "https://demo.convex.site",
      token: "tsr_ci",
      fetch,
    });
    const error = await client.schema.get().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 403, code: "IP_NOT_ALLOWED" });
  });

  it("throws GraphQL errors, refused requests included, with their code", async () => {
    const refused = new ManagementClient({
      url: "https://demo.convex.site",
      token: "tsr_bad",
      fetch: fakeFetch(401, {
        errors: [
          { message: "Invalid or expired API token", extensions: { code: "UNAUTHENTICATED" } },
        ],
      }),
    });
    await expect(refused.graphql("{ viewer { project } }")).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHENTICATED",
    });
    const partial = new ManagementClient({
      url: "https://demo.convex.site",
      token: "tsr_ci",
      fetch: fakeFetch(200, {
        data: null,
        errors: [
          {
            message: "The schema changed since this plan was made",
            extensions: { code: "STALE_CHANGESET", details: { schemaVersion: 3 } },
          },
        ],
      }),
    });
    await expect(partial.graphql("mutation { applySchema }")).rejects.toMatchObject({
      code: "STALE_CHANGESET",
      details: { schemaVersion: 3 },
    });
    const ok = new ManagementClient({
      url: "https://demo.convex.site",
      token: "tsr_ci",
      fetch: fakeFetch(200, { data: { viewer: { project: "demo" } } }),
    });
    expect(await ok.graphql("{ viewer { project } }")).toEqual({ viewer: { project: "demo" } });
  });
});
