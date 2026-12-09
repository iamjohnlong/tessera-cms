import { describe, expect, it } from "vitest";
import { entries, introspection } from "./__fixtures__/hygraph";
import { hygraphSchema, importHygraph } from "./hygraph";

/**
 * Answers introspection and `items: <query>(stage, first, skip, locales)` from the fixture: the
 * default locale's entries, or another locale's reading.
 */
function fakeHygraph() {
  const queries: string[] = [];
  const fetch = async (_input: string, init?: RequestInit) => {
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer hyg-token");
    const { query } = JSON.parse(String(init?.body)) as { query: string };
    queries.push(query);
    if (query.includes("__schema")) return Response.json(introspection);
    const match =
      /items: (\w+)\(stage: (\w+), first: (\d+), skip: (\d+)(?:, locales: \[(\w+)\])?/.exec(query);
    if (!match) return Response.json({ errors: [{ message: "Unknown query" }] }, { status: 400 });
    const [, name, stage, first, skip, locale] = match;
    const key = locale && locale !== "en" ? `${name}:${stage}:${locale}` : `${name}:${stage}`;
    const items = (entries[key] ?? []).slice(Number(skip), Number(skip) + Number(first));
    return Response.json({ data: { items } });
  };
  return { fetch, queries };
}

const item = (id: string, component: string, data: Record<string, unknown>) => ({
  id,
  component,
  data,
});

describe("Hygraph importer", () => {
  it("maps Node types to models and the rest to components", () => {
    const { schema, warnings } = hygraphSchema(introspection);
    const byApiId = Object.fromEntries(schema.models.map((model) => [model.apiId, model]));
    expect(Object.values(byApiId).map((model) => `${model.apiId}:${model.kind}`)).toEqual([
      "Post:model",
      "Author:model",
      "Seo:component",
      "Callout:component",
      "Quote:component",
    ]);
    expect(
      byApiId.Post?.fields.map(
        (field) =>
          `${field.apiId}:${field.type}${field.list ? "[]" : ""}${field.localized ? "@" : ""}${field.required ? "!" : ""}`,
      ),
    ).toEqual([
      "title:string@!",
      "slug:slug",
      "body:richText@",
      "category:enum",
      "author:reference",
      "seo:component",
      "blocks:component[]",
      "cover:asset",
      "accent:color",
      "venue:location",
      "tags:string[]",
      "rating:int",
      // Localized in Hygraph: blocks of their own per locale.
      "sidebar:component[]@",
    ]);
    // A component's localized field: translated inside shared blocks.
    expect(byApiId.Callout?.fields.map((field) => [field.apiId, field.localized])).toEqual([
      ["text", true],
    ]);
    expect(
      byApiId.Author?.fields.find((field) => field.apiId === "posts")?.config?.allowedModelIds,
    ).toEqual([byApiId.Post?.id]);
    expect(
      schema.enumerations.map((enumeration) => enumeration.values.map((value) => value.apiId)),
    ).toEqual([["NEWS", "HOW_TO"]]);
    expect(warnings).toEqual([]);
  });

  it("pages every model in both stages, with localizations and assets", async () => {
    const { fetch, queries } = fakeHygraph();
    const { bundle, warnings } = await importHygraph({
      endpoint: "https://eu-central-1.cdn.hygraph.com/content/abc/master",
      token: "hyg-token",
      fetch,
      pageSize: 1,
    });
    expect(queries).toContain(
      "{ items: posts(stage: DRAFT, first: 1, skip: 1, locales: [en]) { id createdAt updatedAt slug category author { __typename ... on Author { id } } seo { __typename ... on Seo { id metaTitle } } blocks { __typename ... on Callout { id text } ... on Quote { id quote by { __typename ... on Author { id } } } } cover { id } accent { hex } venue { latitude longitude } tags rating localizations(includeCurrent: true) { locale title body { raw } sidebar { __typename ... on Callout { id text } ... on Quote { id quote by { __typename ... on Author { id } } } } } } }",
    );
    // The callout's text is translated, so German reads the shared blocks again.
    expect(queries).toContain(
      "{ items: posts(stage: DRAFT, first: 1, skip: 0, locales: [de_CH]) { id blocks { __typename ... on Callout { id text } ... on Quote { id quote by { __typename ... on Author { id } } } } } }",
    );
    expect(bundle.environment.locales.map((locale) => locale.code)).toEqual(["en", "de-CH"]);
    const byId = Object.fromEntries(bundle.entries.map((entry) => [entry.id, entry]));
    const post = byId.post1;
    expect(post?.documents.DRAFT?.["*"]).toEqual({
      slug: "hello-hygraph",
      category: "HOW_TO",
      author: "author1",
      seo: item("seo1", "Seo", { metaTitle: "Hello SEO" }),
      // Shared blocks keep Hygraph's ids; the callout's text is in each locale.
      blocks: [
        item("cal1", "Callout", {}),
        item("quo1", "Quote", { quote: "Content is king", by: "author1" }),
      ],
      cover: "asset1",
      accent: "#ff6600",
      venue: { lat: 47.37, lng: 8.54 },
      tags: ["graphql", "cms"],
      rating: 5,
    });
    expect(post?.documents.DRAFT?.en).toEqual({
      title: "Hello Hygraph",
      body: {
        type: "doc",
        content: [
          { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Hello" }] },
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Some " },
              { type: "text", text: "bold", marks: [{ type: "bold" }] },
              { type: "text", text: " text, " },
              {
                type: "text",
                text: "a link",
                marks: [{ type: "link", attrs: { href: "https://hygraph.com" } }],
              },
            ],
          },
          {
            type: "bulletList",
            content: [
              {
                type: "listItem",
                content: [{ type: "paragraph", content: [{ type: "text", text: "Item" }] }],
              },
            ],
          },
          { type: "embed", attrs: { entryId: "author1" } },
        ],
      },
      blocks: [item("cal1", "Callout", { text: "Careful" }), item("quo1", "Quote", {})],
      sidebar: [item("cal2", "Callout", { text: "Hi" })],
    });
    expect(post?.documents.DRAFT?.["de-CH"]).toEqual({
      title: "Grüezi Hygraph",
      blocks: [item("cal1", "Callout", { text: "Achtung" }), item("quo1", "Quote", {})],
      sidebar: [
        item("cal3", "Callout", { text: "Hoi" }),
        item("cal4", "Callout", { text: "Zäme" }),
      ],
    });
    expect(post?.documents.PUBLISHED?.["*"]?.rating).toBe(4);
    // German has no text of its own in the published callout: it falls back.
    expect(Object.keys(post?.documents.PUBLISHED ?? {})).toEqual(["*", "en"]);
    expect(Object.keys(byId.post2?.documents ?? {})).toEqual(["DRAFT"]);
    expect(byId.post2?.documents.DRAFT).toEqual({ "*": {}, en: { title: "Draft only" } });
    expect(byId.author1?.documents.PUBLISHED?.["*"]).toEqual({ name: "Grace", posts: ["post1"] });
    expect(bundle.assets).toEqual([
      {
        id: "asset1",
        fileName: "cover.png",
        mimeType: "image/png",
        url: "https://eu-central-1.graphassets.com/abc/cover.png",
        size: 2048,
        width: 640,
        height: 480,
        alt: {},
        title: {},
      },
    ]);
    expect(warnings).toEqual(["Dropped an image in rich text"]);
  });
});
