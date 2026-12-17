import { describe, expect, it } from "vitest";
import { onContentChange, TesseraError } from "./client";
import { cacheTagsOf, createHttpClient } from "./http";

/** A `fetch` that answers every request with `response` and keeps what it was asked. */
function recorder(response: () => Response) {
  const calls: { url: URL; init: RequestInit & Record<string, unknown> }[] = [];
  const fetcher = (async (input: URL | RequestInfo, init?: RequestInit) => {
    calls.push({ url: new URL(String(input)), init: { ...init } });
    return response();
  }) as typeof fetch;
  return { calls, fetcher };
}

describe("createHttpClient", () => {
  it("sends a cacheable GET with the token, and returns the response's cache tags", async () => {
    const { calls, fetcher } = recorder(
      () =>
        new Response('{"data":{"posts":[{"id":"e1"}]}}', {
          headers: {
            "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=300",
            "Surrogate-Key": "p:1 e:2 m:mdl_post entry:e1",
            ETag: '"abc"',
          },
        }),
    );
    const client = createHttpClient({
      url: "https://x.convex.site",
      token: "tsr_secret",
      fetch: fetcher,
      fetchOptions: { next: { revalidate: 60 }, headers: { "X-Trace": "1" } },
    });
    const result = await client.query(
      "query Posts($first: Int) { posts(first: $first) { id } }",
      { first: 3 },
      { fetchOptions: { cache: "force-cache" } },
    );
    expect(result).toEqual({
      data: { posts: [{ id: "e1" }] },
      cacheTags: ["p:1", "e:2", "m:mdl_post", "entry:e1"],
      maxAge: 60,
      etag: '"abc"',
    });
    const [call] = calls;
    expect(call?.url.pathname).toBe("/graphql");
    expect(call?.url.searchParams.get("variables")).toBe('{"first":3}');
    // The framework's options reach fetch untouched, the request's over the client's.
    expect(call?.init).toMatchObject({
      method: "GET",
      next: { revalidate: 60 },
      cache: "force-cache",
    });
    const headers = new Headers(call?.init.headers);
    expect(headers.get("Authorization")).toBe("Bearer tsr_secret");
    expect(headers.get("X-Trace")).toBe("1");
    expect(headers.get("X-Tessera-Stega")).toBeNull();
  });

  it("reads publicly by project, asks for stega, and reports private reads as such", async () => {
    const { calls, fetcher } = recorder(
      () =>
        new Response('{"data":{}}', {
          headers: { "Cache-Control": "private, max-age=0", "Surrogate-Key": "m:mdl_post" },
        }),
    );
    const client = createHttpClient({
      url: "https://x.convex.site",
      project: "demo",
      environment: "main",
      stega: true,
      fetch: fetcher,
    });
    const result = await client.query("{ posts { id } }");
    // Private to the reader, but still tagged for the reader's own cache.
    expect(result.maxAge).toBeNull();
    expect(result.cacheTags).toEqual(["m:mdl_post"]);
    const headers = new Headers(calls[0]?.init.headers);
    expect(headers.get("X-Tessera-Project")).toBe("demo");
    expect(headers.get("X-Tessera-Environment")).toBe("main");
    expect(headers.get("X-Tessera-Stega")).toBe("1");
    expect(headers.get("Authorization")).toBeNull();
  });

  it("rejects with the API's error code, or HTTP_ERROR for a body that isn't GraphQL", async () => {
    const denied = createHttpClient({
      url: "https://x.convex.site",
      fetch: recorder(
        () =>
          new Response('{"errors":[{"message":"no","extensions":{"code":"UNAUTHENTICATED"}}]}', {
            status: 401,
          }),
      ).fetcher,
    });
    await expect(denied.request("{ posts { id } }")).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
    const broken = createHttpClient({
      url: "https://x.convex.site",
      fetch: recorder(() => new Response("<html>Bad gateway</html>", { status: 502 })).fetcher,
    });
    const error = await broken.request("{ posts { id } }").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(TesseraError);
    expect(error instanceof TesseraError && error.code).toBe("HTTP_ERROR");
  });

  it("sends a query too long for a URL as a POST", async () => {
    const { calls, fetcher } = recorder(() => new Response('{"data":{"ok":true}}'));
    const client = createHttpClient({ url: "https://x.convex.site", fetch: fetcher });
    const query = `{ posts(where: { title: "${"x".repeat(7000)}" }) { id } }`;
    expect(await client.request(query, { a: 1 })).toEqual({ ok: true });
    expect(calls[0]?.url.search).toBe("");
    expect(calls[0]?.init.method).toBe("POST");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ query, variables: { a: 1 } });
  });

  it("sends a mutation as a POST with a JSON body and the token", async () => {
    const { calls, fetcher } = recorder(() => new Response('{"data":{"createPost":{"id":"e1"}}}'));
    const client = createHttpClient({
      url: "https://x.convex.site",
      token: "tsr_secret",
      fetch: fetcher,
    });
    const mutation = "mutation ($title: String!) { createPost(data: { title: $title }) { id } }";
    expect(await client.request(mutation, { title: "Hi" })).toEqual({ createPost: { id: "e1" } });
    const [call] = calls;
    expect(call?.init.method).toBe("POST");
    expect(call?.url.search).toBe("");
    expect(JSON.parse(String(call?.init.body))).toEqual({
      query: mutation,
      variables: { title: "Hi" },
    });
    const headers = new Headers(call?.init.headers);
    expect(headers.get("Authorization")).toBe("Bearer tsr_secret");
    expect(headers.get("Content-Type")).toBe("application/json");
  });

  it("tells mutations from queries that only mention the word", async () => {
    const { calls, fetcher } = recorder(() => new Response('{"data":{}}'));
    const client = createHttpClient({ url: "https://x.convex.site", fetch: fetcher });
    const queries = [
      "{ posts { id } }",
      "query Posts { posts { id } }",
      "query { mutation: posts { id } }",
      "{ mutation { id } }",
      'query Q($mutation: String = "mutation") { posts(where: { title: $mutation }) { id } }',
      "fragment mutation on Post { id }\nquery { posts { ...mutation } }",
      "fragment F on mutation { id } { posts { ...F } }",
      "# mutation\n{ posts { id } }",
      '{ posts(where: { title: "} mutation {" }) { id } }',
      '{ posts(where: { title: """\n} mutation \\""" {\n""" }) { id } }',
    ];
    for (const query of queries) await client.request(query);
    expect(calls.map((call) => call.init.method)).toEqual(queries.map(() => "GET"));

    calls.length = 0;
    const mutations = [
      "# Creates a post\nmutation { createPost(data: {}) { id } }",
      'query A { posts { id } }\nmutation B { deletePost(where: { id: "e1" }) { id } }',
      "fragment F on Post { id }\nmutation{ createPost(data: {}) { ...F } }",
    ];
    for (const mutation of mutations) await client.request(mutation);
    expect(calls.map((call) => call.init.method)).toEqual(mutations.map(() => "POST"));
  });
});

describe("cacheTagsOf", () => {
  it("reads Surrogate-Key, else Cache-Tag", () => {
    expect(cacheTagsOf(new Response("", { headers: { "Cache-Tag": "a:1, m:2" } }))).toEqual([
      "a:1",
      "m:2",
    ]);
    expect(cacheTagsOf(new Response(""))).toEqual([]);
  });
});

describe("onContentChange", () => {
  it("fires when the result changes after the first answer, not for the same result", () => {
    let push: (data: unknown) => void = () => undefined;
    let changes = 0;
    let stopped = false;
    const subscription = onContentChange(
      {
        subscribe: (_query: unknown, _variables: unknown, onData: (data: never) => void) => {
          push = onData as (data: unknown) => void;
          return {
            unsubscribe: () => {
              stopped = true;
            },
          };
        },
      },
      "{ posts { title } }",
      undefined,
      () => changes++,
    );
    push({ posts: [{ title: "A" }] });
    push({ posts: [{ title: "A" }] });
    expect(changes).toBe(0);
    push({ posts: [{ title: "B" }] });
    expect(changes).toBe(1);
    subscription.unsubscribe();
    expect(stopped).toBe(true);
  });
});
