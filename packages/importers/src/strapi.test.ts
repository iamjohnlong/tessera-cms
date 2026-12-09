import { describe, expect, it } from "vitest";
import { importStrapi, strapiSchema } from "./strapi";
import { fixture } from "./testing";

const routes: Record<string, unknown> = JSON.parse(fixture("strapi.json"));

/** Answers from the fixture by path, status, locale and page; records the requests. */
function fakeStrapi() {
  const requests: string[] = [];
  const fetch = async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer strapi-token");
    requests.push(`${url.pathname}${url.search}`);
    const params = url.searchParams;
    const key = [
      ["status", params.get("status")],
      ["locale", params.get("locale")],
      ["page", params.get("pagination[page]")],
    ]
      .filter(([, value]) => value)
      .map(([name, value]) => `${name}=${value}`)
      .join("&");
    const body = routes[key ? `${url.pathname}?${key}` : url.pathname];
    return body === undefined ? new Response("Not found", { status: 404 }) : Response.json(body);
  };
  return { fetch, requests };
}

describe("Strapi importer", () => {
  it("maps content types and components, skipping plugins and passwords", () => {
    const { schema, warnings } = strapiSchema(
      routes["/api/content-type-builder/content-types"],
      routes["/api/content-type-builder/components"],
    );
    const byApiId = Object.fromEntries(schema.models.map((model) => [model.apiId, model]));
    expect(Object.entries(byApiId).map(([apiId, model]) => `${apiId}:${model.kind}`)).toEqual([
      "Article:model",
      "Author:model",
      "Global:singleton",
      "Seo:component",
      "Quote:component",
      "RichTextComponent:component",
    ]);
    expect(
      byApiId.Article?.fields.map(
        (field) =>
          `${field.apiId}:${field.type}${field.list ? "[]" : ""}${field.localized ? "@" : ""}`,
      ),
    ).toEqual([
      "title:string@",
      "slug:slug",
      "body:richText@",
      "cover:asset",
      "author:reference",
      "category:enum",
      // A localized content type's components are per locale, as in Strapi.
      "seo:component@",
      "blocks:component[]@",
      "views:int",
    ]);
    const slug = byApiId.Article?.fields.find((field) => field.apiId === "slug");
    expect(slug).toMatchObject({ unique: true, filterable: true });
    expect(slug?.config?.slugSourceFieldId).toBe(byApiId.Article?.fields[0]?.id);
    expect(byApiId.Author?.fields.find((field) => field.apiId === "articles")).toMatchObject({
      type: "reference",
      list: true,
      config: { allowedModelIds: [byApiId.Article?.id] },
    });
    expect(byApiId.RichTextComponent?.fields[0]?.type).toBe("markdown");
    expect(schema.enumerations[0]?.values.map((value) => value.apiId)).toEqual(["news", "how_to"]);
    expect(warnings).toEqual(["Skipped relation Article.createdBy to admin::user"]);
  });

  it("reads every document in each status and locale", async () => {
    const { fetch, requests } = fakeStrapi();
    const { bundle } = await importStrapi({
      url: "https://cms.example.com/",
      token: "strapi-token",
      fetch,
    });
    expect(requests).toContain(
      "/api/articles?status=draft&populate=*&locale=fr&pagination%5Bpage%5D=1&pagination%5BpageSize%5D=100",
    );
    expect(bundle.manifest.source).toEqual({
      kind: "strapi",
      id: "strapi:https://cms.example.com",
    });
    expect(bundle.environment).toMatchObject({
      defaultLocale: "en",
      locales: [
        { code: "en", displayName: "English (en)" },
        { code: "fr", displayName: "French (fr)" },
      ],
    });
    const byId = Object.fromEntries(bundle.entries.map((entry) => [entry.id, entry]));
    const article = byId.art1docid;
    expect(article?.documents.DRAFT).toEqual({
      "*": {
        slug: "getting-started",
        cover: "media:med1",
        author: "auth1docid",
        category: "how_to",
        views: 42,
      },
      en: {
        title: "Getting started",
        body: {
          type: "doc",
          content: [
            { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Install" }] },
            {
              type: "paragraph",
              content: [
                { type: "text", text: "Run " },
                { type: "text", text: "npm i", marks: [{ type: "code" }] },
                { type: "text", text: " and see " },
                {
                  type: "text",
                  text: "the docs",
                  marks: [{ type: "link", attrs: { href: "https://docs.strapi.io" } }],
                },
              ],
            },
            {
              type: "orderedList",
              content: [
                {
                  type: "listItem",
                  content: [{ type: "paragraph", content: [{ type: "text", text: "First" }] }],
                },
              ],
            },
          ],
        },
        seo: { component: "Seo", data: { metaTitle: "Start here" } },
        blocks: [
          { component: "Quote", data: { title: "Tip", body: "Read the docs." } },
          { component: "RichTextComponent", data: { body: "**Bold** move" } },
        ],
      },
      fr: {
        title: "Pour commencer",
        seo: { component: "Seo", data: { metaTitle: "Commencez ici" } },
      },
    });
    expect(article?.documents.PUBLISHED).toEqual({
      "*": { slug: "getting-started", author: "auth1docid", category: "news", views: 7 },
      en: { title: "Getting started (v1)" },
    });
    expect(Object.keys(byId.art2docid?.documents ?? {})).toEqual(["DRAFT"]);
    expect(byId.art2docid?.documents.DRAFT?.["*"]).toEqual({ slug: "draft-only" });
    expect(byId.auth1docid?.documents).toEqual({
      DRAFT: {
        "*": { name: "Kai", email: "kai@example.com", articles: ["art1docid", "art2docid"] },
      },
      PUBLISHED: {
        "*": { name: "Kai", email: "kai@example.com", articles: ["art1docid", "art2docid"] },
      },
    });
    expect(byId.glob1?.documents.DRAFT?.["*"]).toEqual({
      siteName: "Strapi Blog (next)",
      favicon: "media:med2",
    });
    expect(byId.glob1?.documents.PUBLISHED?.["*"]).toEqual({ siteName: "Strapi Blog" });
    expect(bundle.assets).toEqual([
      {
        id: "media:med1",
        fileName: "cover.png",
        mimeType: "image/png",
        url: "https://cms.example.com/uploads/cover_abc.png",
        size: 52429,
        width: 1200,
        height: 630,
        alt: { en: "A cover" },
        title: {},
      },
      {
        id: "media:med2",
        fileName: "favicon.ico",
        mimeType: "image/x-icon",
        url: "https://cdn.example.com/favicon.ico",
        size: 1126,
        alt: {},
        title: {},
      },
    ]);
  });
});
