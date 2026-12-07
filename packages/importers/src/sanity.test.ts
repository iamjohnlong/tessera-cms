import { describe, expect, it } from "vitest";
import { importSanity, sanitySchema } from "./sanity";
import { fixture } from "./testing";

const ndjson = fixture("sanity.ndjson");

describe("Sanity importer", () => {
  it("infers models and components from the documents", () => {
    const { schema } = sanitySchema(ndjson);
    const byApiId = Object.fromEntries(schema.models.map((model) => [model.apiId, model]));
    expect(Object.keys(byApiId)).toEqual(["Author", "Post", "Seo", "Quote", "Cta", "Category"]);
    const types = (apiId: string) =>
      byApiId[apiId]?.fields.map(
        (field) => `${field.apiId}:${field.type}${field.list ? "[]" : ""}`,
      );
    expect(types("Author")).toEqual(["name:string", "slug:slug", "email:email", "image:asset"]);
    expect(types("Post")).toEqual([
      "title:string",
      "slug:slug",
      "sourcePublishedAt:datetime",
      "author:reference",
      "categories:reference[]",
      "rating:float",
      "featured:boolean",
      "location:location",
      "seo:component",
      "body:richText",
      "blocks:component[]",
    ]);
    expect(types("Category")).toEqual(["title:string", "description:text"]);
    expect(byApiId.Seo?.kind).toBe("component");
    const post = byApiId.Post;
    const field = (apiId: string) => post?.fields.find((candidate) => candidate.apiId === apiId);
    expect(field("author")?.config?.allowedModelIds).toEqual([byApiId.Author?.id]);
    expect(field("categories")?.config?.allowedModelIds).toEqual([byApiId.Category?.id]);
    expect(field("blocks")?.config?.allowedComponentIds).toEqual([
      byApiId.Quote?.id,
      byApiId.Cta?.id,
    ]);
    expect(post?.titleFieldId).toBe(field("title")?.id);
  });

  it("converts drafts, published documents, Portable Text and assets", () => {
    const { bundle, warnings } = importSanity(ndjson, { sourceId: "sanity:p1/production" });
    const byId = Object.fromEntries(bundle.entries.map((entry) => [entry.id, entry]));
    expect(Object.keys(byId).sort()).toEqual(["author-ada", "cat-history", "post-1", "post-2"]);
    const post = byId["post-1"];
    expect(post?.documents.DRAFT?.["*"]).toEqual({
      title: "Analytical engines (revised)",
      slug: "analytical-engines",
      author: "author-ada",
      rating: 4.5,
    });
    const published = post?.documents.PUBLISHED?.["*"];
    expect(published).toMatchObject({
      title: "Analytical engines",
      sourcePublishedAt: "2026-02-03T09:00:00.000Z",
      categories: ["cat-history"],
      location: { lat: 51.5, lng: -0.12 },
      seo: { component: "Seo", data: { metaTitle: "Engines", noIndex: false } },
      blocks: [
        {
          component: "Quote",
          data: { text: "Imagination is the discovering faculty.", cite: "Ada" },
        },
        { component: "Cta", data: { label: "Read more", url: "https://example.com" } },
      ],
    });
    expect(published?.body).toEqual({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Notes" }] },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "The " },
            {
              type: "text",
              text: "engine",
              marks: [
                { type: "bold" },
                { type: "link", attrs: { href: "https://example.com/engine" } },
              ],
            },
            { type: "text", text: " weaves.", marks: [{ type: "italic" }] },
          ],
        },
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [
                { type: "paragraph", content: [{ type: "text", text: "Cards" }] },
                {
                  type: "orderedList",
                  content: [
                    {
                      type: "listItem",
                      content: [
                        { type: "paragraph", content: [{ type: "text", text: "Punched" }] },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        { type: "embed", attrs: { entryId: "author-ada" } },
      ],
    });
    expect(Object.keys(byId["post-2"]?.documents ?? {})).toEqual(["DRAFT"]);
    expect(byId["post-2"]?.documents.DRAFT?.["*"]?.slug).toBe("unfinished-thoughts");
    expect(byId["author-ada"]?.documents.PUBLISHED?.["*"]?.image).toBe(
      "image-9f86d081884c7d659a2feaa0c55ad015a3bf4f1b-800x600-jpg",
    );
    expect(bundle.assets).toEqual([
      {
        id: "image-9f86d081884c7d659a2feaa0c55ad015a3bf4f1b-800x600-jpg",
        fileName: "ada.jpg",
        mimeType: "image/jpeg",
        url: "https://cdn.sanity.io/images/p1/production/9f86d081884c7d659a2feaa0c55ad015a3bf4f1b-800x600.jpg",
        size: 48213,
        width: 800,
        height: 600,
        title: {},
        alt: {},
      },
    ]);
    expect(warnings).toEqual(['Dropped a "image" object in rich text']);
  });

  it("takes asset files from a tarball export", () => {
    const ndjson = `${JSON.stringify({
      _id: "a1",
      _type: "author",
      name: "Grace",
      photo: { _type: "image", _sanityAsset: "image@file://./images/abc-10x10.png" },
    })}\n`;
    const bytes = new Uint8Array([137, 80, 78, 71]);
    const { bundle } = importSanity(ndjson, { files: { "images/abc-10x10.png": bytes } });
    expect(bundle.entries[0]?.documents.PUBLISHED?.["*"]).toEqual({
      name: "Grace",
      photo: "images/abc-10x10.png",
    });
    expect(bundle.assets).toEqual([
      {
        id: "images/abc-10x10.png",
        fileName: "abc-10x10.png",
        mimeType: "image/png",
        file: "assets/sanity/images/abc-10x10.png",
        size: 4,
        title: {},
        alt: {},
      },
    ]);
    expect(bundle.files["assets/sanity/images/abc-10x10.png"]).toBe(bytes);
  });
});
