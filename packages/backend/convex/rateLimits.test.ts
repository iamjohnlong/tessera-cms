import { afterEach, describe, expect, it, vi } from "vitest";
import { type Backend, changeSchema, newBackend, postModel, setupProject } from "../test/setup";
import { api } from "./_generated/api";

async function setup(t: Backend) {
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(owner, environmentId, [{ op: "createModel", model: postModel }]);
  const { token } = await owner.mutation(api.apiTokens.create, {
    environmentId,
    name: "Website",
    permissions: ["content:read"],
    stages: ["PUBLISHED"],
  });
  const graphql = (query: string, headers: Record<string, string>, path = "/graphql") =>
    t.fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ query }),
    });
  return { ...project, token, graphql };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Content API limits", () => {
  it("answers 429 with Retry-After once a token's requests run out", async () => {
    vi.stubEnv("TESSERA_RATE_LIMIT_TOKEN", "2");
    const t = newBackend();
    const { token, graphql } = await setup(t);
    const auth = { Authorization: `Bearer ${token}` };
    expect((await graphql("{ posts { title } }", auth)).status).toBe(200);
    expect((await graphql("{ posts { title } }", auth)).status).toBe(200);
    const limited = await graphql("{ posts { title } }", auth);
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect((await limited.json()).errors[0].extensions.code).toBe("RATE_LIMITED");

    // REST and MCP share the token's budget.
    const rest = await t.fetch("/rest/v1/posts", { headers: auth });
    expect(rest.status).toBe(429);
    expect((await rest.json()).error.code).toBe("RATE_LIMITED");
    const mcp = await t.fetch("/mcp", {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(mcp.status).toBe(429);
  });

  it("limits requests without a token per client IP", async () => {
    vi.stubEnv("TESSERA_RATE_LIMIT_PUBLIC", "1");
    // One trusted proxy in front (lib/tokenIp.ts): its X-Forwarded-For entry names the client.
    vi.stubEnv("TESSERA_TRUSTED_PROXY_HOPS", "1");
    const t = newBackend();
    const { owner, environmentId, graphql } = await setup(t);
    await owner.mutation(api.publicAccess.update, {
      environmentId,
      models: [{ modelId: postModel.id, stages: ["PUBLISHED"] }],
    });
    // The proxy appends the client's address; an entry the client sent itself doesn't count.
    const from = (ip: string) => ({ "X-Forwarded-For": `203.0.113.9, ${ip}` });
    const path = "/graphql?project=demo";
    expect((await graphql("{ posts { title } }", from("1.1.1.1"), path)).status).toBe(200);
    expect((await graphql("{ posts { title } }", from("1.1.1.1"), path)).status).toBe(429);
    expect((await graphql("{ posts { title } }", from("2.2.2.2"), path)).status).toBe(200);
  });

  it("turns a limit off at 0", async () => {
    vi.stubEnv("TESSERA_RATE_LIMIT_TOKEN", "0");
    const t = newBackend();
    const { token, graphql } = await setup(t);
    for (let i = 0; i < 3; i++) {
      expect(
        (await graphql("{ posts { title } }", { Authorization: `Bearer ${token}` })).status,
      ).toBe(200);
    }
  });

  it("rejects GraphQL requests that are too large or nest too deeply", async () => {
    vi.stubEnv("TESSERA_MAX_REQUEST_BYTES", "200");
    vi.stubEnv("TESSERA_GRAPHQL_MAX_DEPTH", "1");
    const t = newBackend();
    const { token, graphql } = await setup(t);
    const auth = { Authorization: `Bearer ${token}` };

    const large = await graphql(`{ posts { title ${" ".repeat(300)} } }`, auth);
    expect(large.status).toBe(413);
    expect((await large.json()).errors[0].extensions.code).toBe("REQUEST_TOO_LARGE");

    // `posts { title }` nests two levels, also through fragments; introspection doesn't count.
    for (const query of [
      "{ posts { title } }",
      "{ posts { ... on Post { title } } }",
      "query { ...P } fragment P on Query { posts { title } }",
    ]) {
      const deep = await graphql(query, auth);
      expect(deep.status).toBe(400);
      expect((await deep.json()).errors[0].extensions.code).toBe("QUERY_TOO_DEEP");
    }
    expect((await graphql("{ __schema { types { fields { name } } } }", auth)).status).toBe(200);
  });
});

describe("Rate limit keys", () => {
  it("charges made-up tokens to the client IP's bucket, and keys valid ones by token", async () => {
    vi.stubEnv("TESSERA_RATE_LIMIT_PUBLIC", "2");
    vi.stubEnv("TESSERA_RATE_LIMIT_TOKEN", "100");
    vi.stubEnv("TESSERA_TRUSTED_PROXY_HOPS", "1");
    const t = newBackend();
    const { token, graphql } = await setup(t);
    const from = (ip: string, bearer: string) => ({
      "X-Forwarded-For": ip,
      Authorization: `Bearer ${bearer}`,
    });
    const statuses = [];
    for (const bearer of ["random-1", "random-2", "random-3"]) {
      statuses.push((await graphql("{ posts { title } }", from("203.0.113.9", bearer))).status);
    }
    expect(statuses.slice(0, 2)).not.toContain(429);
    expect(statuses[2]).toBe(429);
    // The valid token from the same address has its own bucket.
    expect((await graphql("{ posts { title } }", from("203.0.113.9", token))).status).toBe(200);
    // Management and SCIM charge bad tokens to the same IP bucket.
    const management = await t.fetch("/management/v1/schedules", {
      headers: from("203.0.113.9", "random-4"),
    });
    expect(management.status).toBe(429);
  });

  it("limits email links, OAuth token and revoke, and asset routes per IP", async () => {
    vi.stubEnv("TESSERA_RATE_LIMIT_PUBLIC", "1");
    vi.stubEnv("TESSERA_RATE_LIMIT_ASSETS", "1");
    vi.stubEnv("TESSERA_TRUSTED_PROXY_HOPS", "1");
    const t = newBackend();
    const { owner, environmentId } = await setup(t);
    const headers = { "X-Forwarded-For": "198.51.100.7" };
    for (const path of ["/email/unsubscribe?token=x", "/email/confirm?token=x"]) {
      expect((await t.fetch(path, { headers })).status).toBe(400);
      expect((await t.fetch(path, { headers })).status).toBe(429);
    }
    for (const path of ["/oauth/token", "/oauth/revoke"]) {
      const post = () =>
        t.fetch(path, {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/x-www-form-urlencoded" },
          body: "token=x&client_id=x",
        });
      expect((await post()).status).not.toBe(429);
      expect((await post()).status).toBe(429);
    }
    const storageId = await t.run((ctx) =>
      ctx.storage.store(new Blob(["hello"], { type: "text/plain" })),
    );
    const { assetId } = await owner.mutation(api.assets.create, {
      environmentId,
      storageId,
      fileName: "a.txt",
    });
    const asset = () => t.fetch(`/assets/${assetId}/a.txt`, { headers });
    expect((await asset()).status).toBe(302);
    expect((await asset()).status).toBe(429);
  });
});
