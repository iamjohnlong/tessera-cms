import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type Backend,
  changeSchema,
  errorCode,
  newBackend,
  postModel,
  setupProject,
} from "../test/setup";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

/**
 * Cursor pagination (API-01 connections, API-05 REST cursors), entries' versions in the APIs and
 * version retention (PUB-03), the documented REST path and the `tessera-locales` header (L10N-02).
 */

async function setup(t: Backend, stages = ["DRAFT", "PUBLISHED"]) {
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(owner, environmentId, [{ op: "createModel", model: postModel }]);
  await owner.mutation(api.environments.updateLocales, {
    environmentId,
    defaultLocale: "en",
    locales: [
      { code: "en", displayName: "English", fallbacks: [] },
      { code: "de", displayName: "German", fallbacks: ["en"] },
    ],
  });
  const post = async (data: Record<string, unknown>, publish = true) => {
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data,
    });
    if (publish) await owner.mutation(api.entries.publish, { entryId });
    return entryId;
  };
  const { token } = await owner.mutation(api.apiTokens.create, {
    environmentId,
    name: "Website",
    permissions: ["content:read"],
    stages,
  });
  const graphql = async (
    query: string,
    variables?: Record<string, unknown>,
    headers: Record<string, string> = {},
  ) => {
    const response = await t.fetch("/graphql", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ query, variables }),
    });
    return { status: response.status, body: await response.json() };
  };
  const rest = async (path: string, headers: Record<string, string> = {}) => {
    const response = await t.fetch(path, {
      headers: { Authorization: `Bearer ${token}`, ...headers },
    });
    return { status: response.status, body: await response.json() };
  };
  return { ...project, post, graphql, rest, token };
}

const CONNECTION = `query ($first: Int, $last: Int, $after: String, $before: String, $skip: Int, $where: PostWhereInput, $orderBy: PostOrderByInput) {
  postsConnection(first: $first, last: $last, after: $after, before: $before, skip: $skip, where: $where, orderBy: $orderBy) {
    edges { cursor node { id title } }
    pageInfo { hasNextPage hasPreviousPage startCursor endCursor pageSize }
    aggregate { count capped }
  }
}`;

interface Connection {
  edges: { cursor: string; node: { id: string; title: string } }[];
  pageInfo: {
    hasNextPage: boolean;
    hasPreviousPage: boolean;
    startCursor: string | null;
    endCursor: string | null;
    pageSize: number;
  };
  aggregate: { count: number; capped: boolean };
}

type Graphql = Awaited<ReturnType<typeof setup>>["graphql"];

async function connection(graphql: Graphql, variables: Record<string, unknown>) {
  const { body } = await graphql(CONNECTION, variables);
  if (body.errors) throw new Error(JSON.stringify(body.errors));
  return body.data.postsConnection as Connection;
}

/** Every title, a page of `size` at a time forwards (after endCursor) or backwards (before startCursor). */
async function walk(
  graphql: Graphql,
  query: Record<string, unknown>,
  size: number,
  backward: boolean,
) {
  const pages: string[][] = [];
  let cursor: string | null = null;
  for (let guard = 0; guard < 20; guard++) {
    const page = await connection(graphql, {
      ...query,
      ...(backward ? { last: size, before: cursor } : { first: size, after: cursor }),
    });
    pages.push(page.edges.map((edge) => edge.node.title));
    // A page knows what lies behind it: nothing before the first one read.
    expect(backward ? page.pageInfo.hasNextPage : page.pageInfo.hasPreviousPage).toBe(guard > 0);
    if (!(backward ? page.pageInfo.hasPreviousPage : page.pageInfo.hasNextPage)) break;
    cursor = backward ? page.pageInfo.startCursor : page.pageInfo.endCursor;
  }
  return (backward ? pages.reverse() : pages).flat();
}

afterEach(() => {
  vi.useRealTimers();
});

describe("connections and cursor paging", () => {
  it("pages forwards and backwards in each driver's order", async () => {
    const t = newBackend();
    const { post, graphql } = await setup(t);
    const days = [5, 2, 7, 1, 4, 6, 3];
    for (const [index, day] of days.entries()) {
      await post({ title: `Post ${"ABCDEFG"[index]}`, publishedOn: `2026-01-0${day}` });
    }
    const queries = [
      // The updatedAt index, the publishedOn index, then filters (every match sorted).
      {},
      { orderBy: "publishedOn_ASC" },
      { orderBy: "publishedOn_DESC" },
      { orderBy: "title_ASC", where: { publishedOn_gte: "2026-01-03" } },
      { orderBy: "title_DESC", where: { title_starts_with: "Post" } },
    ];
    for (const query of queries) {
      const { body } = await graphql(
        "query ($where: PostWhereInput, $orderBy: PostOrderByInput) { posts(where: $where, orderBy: $orderBy, first: 100) { title } }",
        query,
      );
      const all = body.data.posts.map((item: { title: string }) => item.title);
      expect(all.length).toBeGreaterThan(3);
      expect(await walk(graphql, query, 2, false)).toEqual(all);
      expect(await walk(graphql, query, 3, true)).toEqual(all);
      const page = await connection(graphql, { ...query, first: 2 });
      expect(page.aggregate).toEqual({ count: all.length, capped: false });
      expect(page.pageInfo.pageSize).toBe(2);
      // Cursors belong to their query.
      const other = await graphql(CONNECTION, {
        ...query,
        orderBy: "createdAt_ASC",
        after: page.pageInfo.endCursor,
      });
      expect(other.body.errors?.[0]?.extensions.code).toBe("BAD_REQUEST");
    }
    // List fields take the cursors too, and skip counts from the cursor.
    const first = await connection(graphql, { orderBy: "publishedOn_ASC", first: 2 });
    const { body } = await graphql(
      `query ($after: String) { posts(orderBy: publishedOn_ASC, after: $after, skip: 1, first: 2) { title } last: posts(orderBy: publishedOn_ASC, last: 2) { title } }`,
      { after: first.pageInfo.endCursor },
    );
    expect(body.data.posts).toEqual([{ title: "Post E" }, { title: "Post A" }]);
    expect(body.data.last).toEqual([{ title: "Post F" }, { title: "Post C" }]);
  });

  it("answers empty and last pages, and keeps its place when entries go", async () => {
    const t = newBackend();
    const { owner, post, graphql } = await setup(t);
    const ids: Id<"entries">[] = [];
    for (const [index, day] of [1, 2, 3, 4, 5, 6].entries()) {
      ids.push(await post({ title: `Post ${"ABCDEF"[index]}`, publishedOn: `2026-02-0${day}` }));
    }
    const none = await connection(graphql, { where: { title: "Nothing" } });
    expect(none).toEqual({
      edges: [],
      pageInfo: {
        hasNextPage: false,
        hasPreviousPage: false,
        startCursor: null,
        endCursor: null,
        pageSize: 0,
      },
      aggregate: { count: 0, capped: false },
    });
    const whole = await connection(graphql, { orderBy: "publishedOn_ASC", first: 100 });
    expect(whole.edges).toHaveLength(6);
    expect(whole.pageInfo).toMatchObject({ hasNextPage: false, hasPreviousPage: false });
    const past = await connection(graphql, {
      orderBy: "publishedOn_ASC",
      after: whole.pageInfo.endCursor,
    });
    expect(past.edges).toEqual([]);
    expect(past.pageInfo).toMatchObject({ hasNextPage: false, hasPreviousPage: true });

    // The entry a cursor points at goes, and the one after it too: the next page starts after.
    for (const query of [
      { orderBy: "publishedOn_ASC" },
      { orderBy: "title_ASC", where: { title_starts_with: "Post" } },
    ]) {
      const page = await connection(graphql, { ...query, first: 2 });
      expect(page.edges.map((edge) => edge.node.title)).toEqual(["Post A", "Post B"]);
      await owner.mutation(api.entries.unpublish, { entryId: ids[1] as Id<"entries"> });
      await owner.mutation(api.entries.unpublish, { entryId: ids[2] as Id<"entries"> });
      const next = await connection(graphql, {
        ...query,
        first: 2,
        after: page.pageInfo.endCursor,
      });
      expect(next.edges.map((edge) => edge.node.title)).toEqual(["Post D", "Post E"]);
      const back = await connection(graphql, {
        ...query,
        last: 5,
        before: next.pageInfo.startCursor,
      });
      expect(back.edges.map((edge) => edge.node.title)).toEqual(["Post A"]);
      expect(back.pageInfo.hasPreviousPage).toBe(false);
      await owner.mutation(api.entries.publish, { entryId: ids[1] as Id<"entries"> });
      await owner.mutation(api.entries.publish, { entryId: ids[2] as Id<"entries"> });
    }

    const bad = await graphql(CONNECTION, { after: "not-a-cursor" });
    expect(bad.body.errors[0].extensions.code).toBe("BAD_REQUEST");
    const both = await graphql(CONNECTION, { first: 1, last: 1 });
    expect(both.body.errors[0].extensions.code).toBe("BAD_REQUEST");
  });
});

describe("versions in the APIs", () => {
  it("lists history and reads a version in the requested locales", async () => {
    const t = newBackend();
    const { owner, post, graphql, rest } = await setup(t);
    const entryId = await post({ title: "Hello" }, false);
    await owner.mutation(api.entries.update, { entryId, locale: "de", data: { title: "Hallo" } });
    await owner.mutation(api.entries.publish, { entryId });
    await owner.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: { title: "Hello again" },
    });
    await owner.mutation(api.entries.publish, { entryId, locales: ["en"] });

    const query = `query ($locales: [Locale!]) {
      post(where: { slug: "hello" }, locales: $locales) {
        history { revision stage locales }
        one: version(revision: 1) { revision stage locale locales data }
        two: version(revision: 2) { data }
        none: version(revision: 9) { revision }
      }
    }`;
    const german = (await graphql(query, { locales: ["de"] })).body.data.post;
    expect(german.history.map((item: { revision: number }) => item.revision)).toEqual([2, 1]);
    expect(german.history[0]).toMatchObject({ stage: "PUBLISHED", locales: ["en"] });
    expect([...german.history[1].locales].sort()).toEqual(["de", "en"]);
    expect(german.one).toMatchObject({ revision: 1, stage: "PUBLISHED", locale: "de" });
    expect(german.one.data).toMatchObject({ title: "Hallo", slug: "hello" });
    // Revision 2 published English only: German keeps revision 1's text.
    expect(german.two.data.title).toBe("Hallo");
    expect(german.none).toBeNull();
    const english = (await graphql(query, { locales: ["en"] })).body.data.post;
    expect(english.one.data.title).toBe("Hello");
    expect(english.two.data.title).toBe("Hello again");

    const list = await rest(`/rest/v1/posts/${entryId}/versions`);
    expect(list.status).toBe(200);
    expect(list.body.data.map((item: { revision: number }) => item.revision)).toEqual([2, 1]);
    const one = await rest(`/rest/v1/posts/${entryId}/versions/1?locale=de`);
    expect(one.body.data).toMatchObject({ revision: 1, locale: "de", fields: { title: "Hallo" } });
    expect((await rest(`/rest/v1/posts/${entryId}/versions/9`)).status).toBe(404);
    expect((await rest(`/rest/v1/posts/${entryId}/versions/1/extra`)).status).toBe(404);
  });

  it("hides versions of stages the token can't read, and isn't public", async () => {
    const t = newBackend();
    const { owner, environmentId, post } = await setup(t);
    const entryId = await post({ title: "Hello" });
    const { token } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "Drafts only",
      permissions: ["content:read"],
      stages: ["DRAFT"],
    });
    const response = await t.fetch("/graphql", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        query: `{ post(where: { slug: "hello" }, stage: DRAFT) { history { revision } version(revision: 1) { revision } } }`,
      }),
    });
    expect((await response.json()).data.post).toEqual({ history: [], version: null });
    expect(entryId).toBeTruthy();
  });

  it("prunes versions past the environment's retention", async () => {
    vi.useFakeTimers();
    const t = newBackend();
    const { owner, environmentId, post } = await setup(t);
    await post({ title: "Old" });
    const versions = () =>
      t.run(async (ctx) => (await ctx.db.query("entryVersions").collect()).length);
    expect(await versions()).toBe(2);
    expect(await owner.query(api.versionRetention.get, { environmentId })).toEqual({ days: null });
    expect(
      await errorCode(owner.mutation(api.versionRetention.set, { environmentId, days: 0 })),
    ).toBe("VALIDATION_FAILED");

    vi.setSystemTime(Date.now() + 3 * 24 * 60 * 60 * 1000);
    await post({ title: "New" });
    await owner.mutation(api.versionRetention.set, { environmentId, days: 2 });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await versions()).toBe(2);
    const titles = await t.run(async (ctx) =>
      (await ctx.db.query("entryVersions").collect()).map((row) => row.data),
    );
    expect(JSON.stringify(titles)).toContain("New");
    expect(JSON.stringify(titles)).not.toContain("Old");

    // The cron prunes every environment with a retention; without one, nothing goes.
    vi.setSystemTime(Date.now() + 3 * 24 * 60 * 60 * 1000);
    await owner.mutation(api.versionRetention.set, { environmentId, days: null });
    await t.mutation(internal.versionRetention.prune, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await versions()).toBe(2);
    await owner.mutation(api.versionRetention.set, { environmentId, days: 1 });
    await t.mutation(internal.versionRetention.prune, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await versions()).toBe(0);
  });
});

describe("REST cursors, the environment path and the tessera-locales header", () => {
  it("pages by cursor on the token's path and the documented path, aliases included", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId, post, rest } = await setup(t);
    for (const name of ["A", "B", "C", "D", "E"]) await post({ title: `Post ${name}` });
    await owner.mutation(api.environments.promote, { name: "production", environmentId });

    for (const base of ["/rest/v1", "/api/rest/v1/main", "/api/rest/v1/production"]) {
      const titles: string[] = [];
      let after = "";
      for (let guard = 0; guard < 10; guard++) {
        const page = await rest(
          `${base}/posts?orderBy=title_ASC&first=2&count=true${after ? `&after=${encodeURIComponent(after)}` : ""}`,
        );
        expect(page.status).toBe(200);
        expect(page.body.meta).toMatchObject({ first: 2, count: 5, countCapped: false });
        titles.push(
          ...page.body.data.map((entry: { fields: { title: string } }) => entry.fields.title),
        );
        if (!page.body.meta.pageInfo.hasNextPage) break;
        after = page.body.meta.pageInfo.endCursor;
      }
      expect(titles).toEqual(["Post A", "Post B", "Post C", "Post D", "Post E"]);
    }
    const last = await rest("/api/rest/v1/main/posts?orderBy=title_ASC&last=2");
    expect(
      last.body.data.map((entry: { fields: { title: string } }) => entry.fields.title),
    ).toEqual(["Post D", "Post E"]);
    expect(last.body.meta.pageInfo).toMatchObject({ hasPreviousPage: true, hasNextPage: false });

    // Another environment of the project isn't this token's; an unknown one isn't there.
    await owner.mutation(api.environments.create, {
      projectId,
      apiId: "staging",
      displayName: "Staging",
    });
    expect((await rest("/api/rest/v1/staging/posts")).status).toBe(403);
    expect((await rest("/api/rest/v1/nowhere/posts")).status).toBe(404);

    const spec = await rest("/api/rest/v1/production/openapi.json");
    expect(spec.body.servers[0].url).toMatch(/\/api\/rest\/v1\/production$/);
    const list = spec.body.paths["/posts"].get.parameters.map(
      (param: { name: string }) => param.name,
    );
    expect(list).toEqual(expect.arrayContaining(["after", "before", "last", "count"]));
    expect(spec.body.paths["/posts/{id}/versions/{revision}"]).toBeDefined();
  });

  it("reads the locale chain from the tessera-locales header", async () => {
    const t = newBackend();
    const { owner, post, graphql, rest } = await setup(t);
    const entryId = await post({ title: "Hello" }, false);
    await owner.mutation(api.entries.update, { entryId, locale: "de", data: { title: "Hallo" } });
    await owner.mutation(api.entries.publish, { entryId });
    await post({ title: "Only English" });

    const titles = async (
      headers: Record<string, string>,
      query = "{ posts(orderBy: title_ASC) { title locale } }",
    ) => (await graphql(query, undefined, headers)).body;
    expect((await titles({ "Tessera-Locales": "de, en" })).data.posts).toEqual([
      { title: "Hallo", locale: "de" },
      { title: "Only English", locale: "de" },
    ]);
    // Only German: nothing to fall back to (missing values sort last).
    expect((await titles({ "tessera-locales": "de" })).data.posts).toEqual([
      { title: "Hallo", locale: "de" },
      { title: null, locale: "de" },
    ]);
    // The argument wins over the header.
    expect(
      (
        await titles(
          { "Tessera-Locales": "de" },
          "{ posts(locales: [en], orderBy: title_ASC) { title } }",
        )
      ).data.posts,
    ).toEqual([{ title: "Hello" }, { title: "Only English" }]);
    const unknown = await graphql("{ posts { title } }", undefined, { "Tessera-Locales": "fr" });
    expect(unknown.status).toBe(400);
    expect(unknown.body.errors[0].extensions.code).toBe("BAD_REQUEST");

    const german = await rest(`/rest/v1/posts/${entryId}`, { "Tessera-Locales": "de,en" });
    expect(german.body.data).toMatchObject({ locale: "de", fields: { title: "Hallo" } });
    const param = await rest(`/rest/v1/posts/${entryId}?locale=en`, { "Tessera-Locales": "de" });
    expect(param.body.data.fields.title).toBe("Hello");
    expect((await rest("/rest/v1/posts", { "Tessera-Locales": "fr" })).status).toBe(400);

    // Caches key responses on it.
    const response = await t.fetch("/rest/v1/posts", {
      headers: { Authorization: "Bearer x", Origin: "https://site.example" },
      method: "OPTIONS",
    });
    expect(response.headers.get("Access-Control-Allow-Headers")).toContain("Tessera-Locales");
  });
});
