import { describe, expect, it, vi } from "vitest";
import { createContentApi } from "./content";
import { ApiError } from "./http";

const entry = (fields: Record<string, unknown>) => ({
  id: "j97",
  model: "Resume",
  stage: "DRAFT",
  locale: "en",
  createdAt: "2026-12-06T10:00:00.000Z",
  updatedAt: "2026-12-06T10:00:00.000Z",
  publishedAt: null,
  localizations: ["en"],
  documentInStages: ["DRAFT"],
  fields,
});

/** A content API whose `fetch` answers every request with `status` and `body` (none: empty). */
function contentApi(status: number, body?: unknown) {
  const fetch = vi.fn(
    async (_url: string | URL | Request, _init?: RequestInit) =>
      new Response(body === undefined ? null : JSON.stringify(body), { status }),
  );
  const content = createContentApi({ url: "https://demo.convex.site", token: "zlt_ci", fetch });
  const request = (index = 0) => {
    const [url, init] = fetch.mock.calls[index] ?? [];
    return {
      url: String(url),
      method: init?.method ?? "GET",
      body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
      auth: new Headers(init?.headers).get("Authorization"),
    };
  };
  return { content, request };
}

describe("content API", () => {
  it("reads an entry with its query, URL-encoding path segments", async () => {
    const { content, request } = contentApi(200, { data: entry({ title: "Hello" }) });
    const read = await content.get<{ title: string }>("posts", "a/b", {
      stage: "PUBLISHED",
      locale: ["de", "en"],
      select: ["title", "slug"],
      populate: 1,
    });
    expect(read?.fields.title).toBe("Hello");
    expect(request()).toMatchObject({
      url: "https://demo.convex.site/rest/v1/posts/a%2Fb?stage=PUBLISHED&locale=de%2Cen&select=title%2Cslug&populate=1",
      method: "GET",
      auth: "Bearer zlt_ci",
    });
  });

  it("reads a singleton at its own path and answers null when there's none", async () => {
    const { content, request } = contentApi(404, {
      error: { code: "NOT_FOUND", message: "No Resume entry" },
    });
    expect(await content.get("resume", { stage: "DRAFT" })).toBeNull();
    expect(request().url).toBe("https://demo.convex.site/rest/v1/resume?stage=DRAFT");
  });

  it("lists with filters and paging", async () => {
    const page = {
      data: [entry({ title: "Hello" })],
      meta: {
        first: 10,
        skip: 0,
        pageInfo: {
          hasNextPage: true,
          hasPreviousPage: false,
          startCursor: "c1",
          endCursor: "c2",
        },
      },
    };
    const { content, request } = contentApi(200, page);
    const listed = await content.list("posts", {
      where: { title_starts_with: "H" },
      orderBy: "publishedAt_DESC",
      first: 10,
      after: "c0",
      count: true,
    });
    expect(listed.meta.pageInfo.endCursor).toBe("c2");
    const url = new URL(request().url);
    expect(url.pathname).toBe("/rest/v1/posts");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      where: '{"title_starts_with":"H"}',
      orderBy: "publishedAt_DESC",
      first: "10",
      after: "c0",
      count: "true",
    });
  });

  it("sends the fields themselves as the body of each write", async () => {
    const created = contentApi(201, { data: entry({ title: "New" }) });
    expect(
      (await created.content.create("posts", { title: "New" }, { locale: "de" })).fields,
    ).toEqual({ title: "New" });
    expect(created.request()).toMatchObject({
      url: "https://demo.convex.site/rest/v1/posts?locale=de",
      method: "POST",
      body: { title: "New" },
    });

    const updated = contentApi(200, { data: entry({ title: "Changed" }) });
    await updated.content.update("posts", "j97", { title: "Changed" });
    expect(updated.request()).toMatchObject({
      url: "https://demo.convex.site/rest/v1/posts/j97",
      method: "PATCH",
      body: { title: "Changed" },
    });

    const upserted = contentApi(200, { data: entry({ name: "Ada" }) });
    await upserted.content.upsert("resume", { name: "Ada" });
    expect(upserted.request()).toMatchObject({
      url: "https://demo.convex.site/rest/v1/resume",
      method: "PUT",
      body: { name: "Ada" },
    });
  });

  it("publishes and unpublishes entries and singletons with their options", async () => {
    const published = contentApi(200, { data: entry({ name: "Ada" }), unchanged: true });
    const result = await published.content.publish("resume", { locales: ["en"] });
    expect(result.unchanged).toBe(true);
    expect(result.data.fields).toEqual({ name: "Ada" });
    expect(published.request()).toMatchObject({
      url: "https://demo.convex.site/rest/v1/resume/publish",
      method: "POST",
      body: { locales: ["en"] },
    });

    const toStage = contentApi(200, { data: entry({}), unchanged: false });
    await toStage.content.publish("posts", "j97", { to: "QA" });
    expect(toStage.request()).toMatchObject({
      url: "https://demo.convex.site/rest/v1/posts/j97/publish",
      body: { to: "QA" },
    });

    const unpublished = contentApi(200, { data: entry({}) });
    await unpublished.content.unpublish("posts", "j97", { from: "PUBLISHED" });
    expect(unpublished.request()).toMatchObject({
      url: "https://demo.convex.site/rest/v1/posts/j97/unpublish",
      method: "POST",
      body: { from: "PUBLISHED" },
    });
    const singleton = contentApi(200, { data: entry({}) });
    await singleton.content.unpublish("resume");
    expect(singleton.request()).toMatchObject({
      url: "https://demo.convex.site/rest/v1/resume/unpublish",
      body: {},
    });
  });

  it("deletes with an empty 204", async () => {
    const { content, request } = contentApi(204);
    await expect(content.delete("posts", "j97")).resolves.toBeUndefined();
    expect(request()).toMatchObject({
      url: "https://demo.convex.site/rest/v1/posts/j97",
      method: "DELETE",
    });
    const singleton = contentApi(204);
    await singleton.content.delete("resume");
    expect(singleton.request().url).toBe("https://demo.convex.site/rest/v1/resume");
  });

  it("throws refusals as ApiErrors with their code, reads included", async () => {
    const { content } = contentApi(403, {
      error: { code: "FORBIDDEN", message: "This token can't publish" },
    });
    const error = await content.publish("resume").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 403, code: "FORBIDDEN" });
    await expect(content.get("resume")).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
