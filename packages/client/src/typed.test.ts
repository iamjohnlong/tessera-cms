import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  createRestClient,
  type RestEntryJson,
  type ResultOf,
  type TesseraClient,
  TesseraError,
  type VariablesOf,
} from "./client";

/** What `tessera typegen` writes for a document (see packages/cli/src/typegenOperations.ts). */
class TypedDocumentString<TResult, TVariables> extends String {
  declare readonly __apiType?: (variables: TVariables) => TResult;
}
type PostQuery = { post: { title: string | null; tags: string[] | null } | null };
type PostQueryVariables = { slug: string; locales?: ("en" | "de")[] | null };
const PostDocument = new TypedDocumentString<PostQuery, PostQueryVariables>(
  "query Post($slug: String!, $locales: [Locale!]) { post(where: { slug: $slug }, locales: $locales) { title tags } }",
);
type MenuQuery = { pages: { title: string | null }[] };
const MenuDocument = new TypedDocumentString<MenuQuery, Record<string, never>>(
  "query Menu { pages { title } }",
);

/** Checked by the type checker only: these calls never run. */
function typedCalls(client: TesseraClient) {
  expectTypeOf(client.request(PostDocument, { slug: "hello" })).resolves.toEqualTypeOf<PostQuery>();
  expectTypeOf(client.request(MenuDocument)).resolves.toEqualTypeOf<MenuQuery>();
  // @ts-expect-error: the operation's required variable is missing
  void client.request(PostDocument);
  // @ts-expect-error: a variable of the wrong type
  void client.request(PostDocument, { slug: 1 });
  // @ts-expect-error: a variable the operation doesn't have
  void client.request(PostDocument, { slug: "a", first: 3 });
  client.subscribe(PostDocument, { slug: "hello" }, (data) => {
    expectTypeOf(data).toEqualTypeOf<PostQuery>();
  });
  client.subscribe(MenuDocument, undefined, (data) => {
    expectTypeOf(data).toEqualTypeOf<MenuQuery>();
  });
  // Plain strings work as before, typed by hand or unknown.
  expectTypeOf(client.request<{ posts: [] }>("{ posts { id } }")).resolves.toEqualTypeOf<{
    posts: [];
  }>();
  expectTypeOf(client.request("{ posts { id } }")).resolves.toEqualTypeOf<unknown>();
  expectTypeOf<ResultOf<typeof PostDocument>>().toEqualTypeOf<PostQuery>();
  expectTypeOf<VariablesOf<typeof PostDocument>>().toEqualTypeOf<PostQueryVariables>();
}

type Post<D extends 0 | 1 | 2> = RestEntryJson & {
  model: "Post";
  fields: { title: string | null; author: D extends 0 ? string : string | { id: string } };
};
type Collections = { posts: [Post<0>, Post<1>, Post<2>] };

describe("typed documents", () => {
  it("are typed by their result and variables, and sent as their text", () => {
    expect(typedCalls).toBeTypeOf("function");
    expect(String(PostDocument)).toContain("query Post(");
    expect(JSON.stringify({ query: String(MenuDocument) })).toBe(
      JSON.stringify({ query: "query Menu { pages { title } }" }),
    );
  });
});

describe("createRestClient", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads typed entries with the read options as parameters", async () => {
    const requests: string[] = [];
    vi.stubGlobal("fetch", async (url: URL) => {
      requests.push(url.toString());
      return new Response(
        JSON.stringify({ data: [{ id: "p1", fields: { author: { id: "a1" } } }], meta: {} }),
      );
    });
    const rest = createRestClient<Collections>({ url: "https://x.convex.site", token: "tsr_x" });
    const page = await rest.list("posts", {
      populate: 1,
      locale: ["de", "en"],
      where: { title_starts_with: "H" },
      first: 5,
    });
    expectTypeOf(page.data).toEqualTypeOf<Post<1>[]>();
    expectTypeOf(await rest.get("posts", "p1")).toEqualTypeOf<Post<0> | null>();
    expect(page.data[0]?.id).toBe("p1");
    const url = new URL(requests[0] ?? "");
    expect(url.pathname).toBe("/rest/v1/posts");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      populate: "1",
      locale: "de,en",
      where: '{"title_starts_with":"H"}',
      first: "5",
    });
  });

  it("answers null for an entry that isn't there, and rejects other errors", async () => {
    vi.stubGlobal("fetch", async (url: URL) =>
      url.pathname.endsWith("/missing")
        ? new Response(JSON.stringify({ error: { code: "NOT_FOUND", message: "No entry" } }), {
            status: 404,
          })
        : new Response(JSON.stringify({ error: { code: "FORBIDDEN", message: "Nope" } }), {
            status: 403,
          }),
    );
    const rest = createRestClient({ url: "https://x.convex.site", project: "demo" });
    expect(await rest.get("posts", "missing")).toBeNull();
    const failure = rest.list("posts");
    await expect(failure).rejects.toBeInstanceOf(TesseraError);
    await expect(failure).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
