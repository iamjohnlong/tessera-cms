import { describe, expect, it } from "vitest";
import { contentfulSchema, importContentful } from "./contentful";
import { fixture } from "./testing";

const data = JSON.parse(fixture("contentful-export.json"));

describe("Contentful importer", () => {
  it("maps content types, editor widgets and validations to models", () => {
    const { schema } = contentfulSchema(data);
    const post = schema.models.find((model) => model.apiId === "BlogPost");
    const person = schema.models.find((model) => model.apiId === "Person");
    expect(post?.displayName).toBe("Blog Post");
    expect(post?.fields.map((field) => [field.apiId, field.type, field.list])).toEqual([
      ["title", "string", false],
      ["slug", "slug", false],
      ["body", "richText", false],
      ["author", "reference", false],
      ["heroImage", "asset", false],
      ["tags", "enum", true],
      ["publishDate", "datetime", false],
      ["readingTime", "int", false],
      ["related", "reference", true],
    ]);
    const field = (apiId: string) => post?.fields.find((candidate) => candidate.apiId === apiId);
    expect(post?.titleFieldId).toBe(field("title")?.id);
    expect(field("title")).toMatchObject({
      localized: true,
      required: true,
      validations: { maxLength: 120 },
    });
    expect(field("slug")).toMatchObject({ unique: true, filterable: true });
    expect(field("author")?.config?.allowedModelIds).toEqual([person?.id]);
    expect(field("related")?.config?.allowedModelIds).toEqual([post?.id]);
    expect(field("heroImage")?.config?.allowedMimeTypes).toEqual(["image/*"]);
    expect(field("body")?.config?.allowedModelIds).toEqual([post?.id, person?.id]);
    expect(field("readingTime")?.validations).toEqual({ min: 1 });
    expect(schema.enumerations[0]?.values.map((value) => value.apiId)).toEqual([
      "news",
      "how_to",
      "release_notes",
    ]);
    expect(person?.fields.find((candidate) => candidate.apiId === "bio")?.type).toBe("markdown");
  });

  it("converts entries per locale and stage, and assets with their texts", () => {
    const { bundle, warnings } = importContentful(data);
    expect(bundle.manifest.source).toEqual({ kind: "contentful", id: "contentful:x7k2space" });
    expect(bundle.environment).toMatchObject({
      defaultLocale: "en-US",
      locales: [
        { code: "en-US", fallbacks: [] },
        { code: "de-DE", fallbacks: ["en-US"] },
      ],
    });
    expect(bundle.entries.map((entry) => entry.id)).toEqual([
      "4BqrajvA8E6qwgkieoqmqO",
      "1ZAiYp1Kp6m8QgqUc8k0oW",
      "6KLiKbW5DGI4WQSEQEWImK",
    ]);
    const [post, draft, person] = bundle.entries;
    expect(Object.keys(post?.documents ?? {})).toEqual(["DRAFT", "PUBLISHED"]);
    expect(Object.keys(draft?.documents ?? {})).toEqual(["DRAFT"]);
    const docs = post?.documents.DRAFT;
    expect(docs?.["en-US"]?.title).toBe("Hello, world");
    expect(docs?.["de-DE"]?.title).toBe("Hallo, Welt");
    expect(docs?.["*"]).toMatchObject({
      slug: "hello-world",
      author: "6KLiKbW5DGI4WQSEQEWImK",
      heroImage: "2pGxVZkxtuYAyoqOakkwQE",
      tags: ["news", "release_notes"],
      publishDate: "2026-03-03T08:00:00.000Z",
      readingTime: 4,
      related: ["1ZAiYp1Kp6m8QgqUc8k0oW"],
    });
    expect(docs?.["en-US"]?.body).toEqual({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Welcome" }] },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Read the " },
            {
              type: "text",
              text: "docs",
              marks: [
                { type: "link", attrs: { href: "https://example.com/docs" } },
                { type: "bold" },
              ],
            },
            { type: "text", text: " first." },
          ],
        },
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: "One", marks: [{ type: "italic" }] }],
                },
              ],
            },
            {
              type: "listItem",
              content: [{ type: "paragraph", content: [{ type: "text", text: "Two" }] }],
            },
          ],
        },
        { type: "embed", attrs: { entryId: "6KLiKbW5DGI4WQSEQEWImK" } },
      ],
    });
    expect(person?.documents.PUBLISHED?.["*"]).toEqual({
      name: "Ada Lovelace",
      location: { lat: 51.5072, lng: -0.1276 },
      isStaff: true,
      social: { twitter: "@ada" },
    });
    expect(bundle.assets).toEqual([
      {
        id: "2pGxVZkxtuYAyoqOakkwQE",
        fileName: "sunrise.jpg",
        mimeType: "image/jpeg",
        url: "https://images.ctfassets.net/x7k2space/2pGxVZkxtuYAyoqOakkwQE/abc/sunrise.jpg",
        size: 204800,
        width: 1600,
        height: 900,
        title: { "en-US": "Hero", "de-DE": "Titelbild" },
        alt: { "en-US": "A sunrise over the hills" },
      },
    ]);
    expect(warnings).toEqual([
      "Dropped an embedded asset in rich text",
      "Dropped a value that isn't in the enumeration of tags",
      "Skipped an archived entry",
    ]);
  });
});
