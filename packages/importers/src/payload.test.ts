import { describe, expect, it } from "vitest";
import { importPayload, payloadSchema } from "./payload";
import { fixture } from "./testing";

const { config, routes } = JSON.parse(fixture("payload.json")) as {
  config: unknown;
  routes: Record<string, unknown>;
};

/** Answers from the fixture by path and the params that pick documents. */
async function fakePayload(input: string, init?: RequestInit) {
  const url = new URL(input);
  expect(new Headers(init?.headers).get("Authorization")).toBe("users API-Key k3y");
  const params = [...url.searchParams]
    .filter(([name]) => name !== "depth" && name !== "limit")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => `${name}=${value}`)
    .join("&");
  const body = routes[`${url.pathname}?${params}`];
  return body === undefined ? new Response("Not found", { status: 404 }) : Response.json(body);
}

describe("Payload importer", () => {
  it("maps collections, globals, layout fields, groups and blocks", () => {
    const { schema, warnings } = payloadSchema(config);
    const byApiId = Object.fromEntries(schema.models.map((model) => [model.apiId, model]));
    expect(Object.values(byApiId).map((model) => `${model.apiId}:${model.kind}`)).toEqual([
      "Posts:model",
      "Authors:model",
      "Pages:model",
      "Header:singleton",
      "Callout:component",
      "Gallery:component",
      "PostsMeta:component",
      "PostsFaq:component",
      "PostsHighlights:component",
      "HeaderNavItems:component",
    ]);
    expect(
      byApiId.Posts?.fields.map(
        (field) =>
          `${field.apiId}:${field.type}${field.list ? "[]" : ""}${field.localized ? "@" : ""}`,
      ),
    ).toEqual([
      "title:string@",
      "slug:slug",
      "content:richText@",
      "layout:component[]",
      "meta:component",
      "publishedDate:datetime",
      "readTime:float",
      "authors:reference[]",
      "related:reference",
      "tags:enum[]",
      "location:location",
      "faq:component[]",
      // Payload's localized array: rows per locale.
      "highlights:component[]@",
    ]);
    const related = byApiId.Posts?.fields.find((field) => field.apiId === "related");
    expect(related?.config?.allowedModelIds).toEqual([byApiId.Posts?.id, byApiId.Pages?.id]);
    expect(byApiId.Posts?.fields.find((field) => field.apiId === "faq")?.validations).toEqual({
      minItems: 1,
    });
    expect(warnings).toEqual([
      'Skipped auth collection "users"',
      "Skipped relationship Posts.createdByUser to users",
    ]);
  });

  it("reads drafts, published versions, locales and uploads from the REST API", async () => {
    const { bundle } = await importPayload({
      config,
      url: "https://payload.example.com",
      token: "users API-Key k3y",
      fetch: fakePayload,
    });
    expect(bundle.environment).toMatchObject({
      defaultLocale: "en",
      locales: [
        { code: "en", displayName: "English", fallbacks: [] },
        { code: "de", displayName: "Deutsch", fallbacks: ["en"] },
      ],
    });
    const byId = Object.fromEntries(bundle.entries.map((entry) => [entry.id, entry]));
    expect(Object.keys(byId)).toEqual([
      "posts:6650a1",
      "posts:6650a2",
      "authors:a1",
      "authors:a2",
      "pages:p1",
      "global:header",
    ]);
    const post = byId["posts:6650a1"];
    expect(post?.documents.DRAFT?.["*"]).toEqual({
      slug: "hello-payload",
      // Shared blocks keep Payload's row ids; their translated text is in the locales.
      layout: [
        { id: "b1", component: "Callout", data: { style: "warning" } },
        { id: "b2", component: "Gallery", data: { images: ["media:m1"] } },
      ],
      meta: {
        id: expect.stringMatching(/^cmp_[a-z0-9]{12}$/),
        component: "PostsMeta",
        data: { title: "Hello SEO", image: "media:m1" },
      },
      publishedDate: "2026-03-04T12:00:00.000Z",
      readTime: 3,
      authors: ["authors:a1"],
      related: "pages:p1",
      tags: ["payload", "how_to"],
      location: { lat: 52.52, lng: 13.4 },
      faq: [{ id: "f1", component: "PostsFaq", data: { question: "Why?", answer: "Because." } }],
    });
    expect(post?.documents.DRAFT?.de).toEqual({
      title: "Hallo Payload",
      layout: [
        { id: "b1", component: "Callout", data: { text: "Achtung" } },
        { id: "b2", component: "Gallery", data: {} },
      ],
      highlights: [
        { id: "h2", component: "PostsHighlights", data: { label: "Schnell" } },
        { id: "h3", component: "PostsHighlights", data: { label: "Leicht" } },
      ],
    });
    expect(post?.documents.DRAFT?.en?.layout).toEqual([
      { id: "b1", component: "Callout", data: { text: "Heads up" } },
      { id: "b2", component: "Gallery", data: {} },
    ]);
    expect(post?.documents.DRAFT?.en?.highlights).toEqual([
      { id: "h1", component: "PostsHighlights", data: { label: "Fast" } },
    ]);
    expect(post?.documents.DRAFT?.en?.content).toEqual({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Intro" }] },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Bold", marks: [{ type: "bold" }] },
            { type: "text", text: " and " },
            {
              type: "text",
              text: "link",
              marks: [
                { type: "link", attrs: { href: "https://payloadcms.com" } },
                { type: "italic" },
              ],
            },
          ],
        },
        {
          type: "orderedList",
          content: [
            {
              type: "listItem",
              content: [{ type: "paragraph", content: [{ type: "text", text: "Step" }] }],
            },
          ],
        },
        { type: "embed", attrs: { entryId: "pages:p1" } },
      ],
    });
    expect(post?.documents.PUBLISHED).toEqual({
      "*": { slug: "hello-payload", authors: ["authors:a1"] },
      en: { title: "Hello Payload (live)" },
    });
    expect(Object.keys(byId["posts:6650a2"]?.documents ?? {})).toEqual(["DRAFT"]);
    expect(byId["authors:a1"]?.documents.PUBLISHED).toEqual({
      "*": { name: "Mo", email: "mo@example.com" },
      en: { bio: "Writes things." },
      de: { bio: "Schreibt Dinge." },
    });
    expect(byId["authors:a2"]?.documents.DRAFT?.["*"]).toEqual({ name: "Lu" });
    expect(byId["global:header"]?.documents.PUBLISHED?.["*"]).toEqual({
      navItems: [
        {
          id: "n1",
          component: "HeaderNavItems",
          data: { label: "About us", link: "pages:p1" },
        },
      ],
    });
    expect(bundle.assets).toEqual([
      {
        id: "media:m1",
        fileName: "harbour.webp",
        mimeType: "image/webp",
        url: "https://payload.example.com/api/media/file/harbour.webp",
        size: 30123,
        width: 1024,
        height: 768,
        alt: { en: "A harbour" },
        title: {},
      },
    ]);
  });

  it("reads a JSON dump", async () => {
    const draft = routes["/api/posts?draft=true&locale=all&page=1"] as { docs: unknown[] };
    const { bundle } = await importPayload({
      config,
      dump: {
        collections: {
          posts: [{ ...(draft.docs[0] as object), _status: "published" }, draft.docs[1]],
          pages: [{ id: "p1", title: "About" }],
        },
      },
    });
    expect(bundle.manifest.source).toEqual({ kind: "payload", id: "payload:dump" });
    expect(bundle.entries.map((entry) => [entry.id, Object.keys(entry.documents)])).toEqual([
      ["posts:6650a1", ["DRAFT", "PUBLISHED"]],
      ["posts:6650a2", ["DRAFT"]],
      ["pages:p1", ["DRAFT", "PUBLISHED"]],
    ]);
  });
});
