import { describe, expect, it } from "vitest";
import { fixture } from "./testing";
import { importWordPress, wordpressSchema } from "./wordpress";

const xml = fixture("wordpress.xml");

describe("WordPress importer", () => {
  it("maps posts, pages, authors, categories and tags to models", () => {
    const { schema } = wordpressSchema(xml);
    expect(schema.models.map((model) => model.apiId)).toEqual([
      "Author",
      "Category",
      "Tag",
      "Post",
      "Page",
    ]);
    const post = schema.models.find((model) => model.apiId === "Post");
    expect(
      post?.fields.map((field) => `${field.apiId}:${field.type}${field.list ? "[]" : ""}`),
    ).toEqual([
      "title:string",
      "slug:slug",
      "content:richText",
      "excerpt:text",
      "date:datetime",
      "author:reference",
      "featuredImage:asset",
      "categories:reference[]",
      "tags:reference[]",
      "sticky:boolean",
    ]);
  });

  it("converts the export's content, statuses and attachments", () => {
    const { bundle, warnings } = importWordPress(xml);
    expect(bundle.manifest.source).toEqual({
      kind: "wordpress",
      id: "wordpress:https://fieldnotes.example",
    });
    const byId = Object.fromEntries(bundle.entries.map((entry) => [entry.id, entry]));
    expect(Object.keys(byId)).toEqual([
      "author:jane",
      "author:sam",
      "category:travel",
      "category:hiking",
      "tag:alps",
      "post:20",
      "post:21",
      "page:30",
      "page:31",
    ]);
    expect(byId["author:sam"]?.documents.DRAFT?.["*"]).toEqual({ name: "Sam", login: "sam" });
    expect(byId["category:hiking"]?.documents.PUBLISHED?.["*"]).toEqual({
      name: "Hiking",
      slug: "hiking",
      parent: "category:travel",
    });

    const post = byId["post:20"];
    expect(Object.keys(post?.documents ?? {})).toEqual(["DRAFT", "PUBLISHED"]);
    const neutral = post?.documents.DRAFT?.["*"];
    expect(neutral).toMatchObject({
      title: "Crossing the Alps",
      slug: "crossing-the-alps",
      excerpt: "A long walk over the pass.",
      date: "2026-03-02T10:00:00.000Z",
      author: "author:jane",
      featuredImage: "12",
      categories: ["category:hiking"],
      tags: ["tag:alps"],
      sticky: true,
    });
    expect(neutral?.content).toEqual({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "We left " },
            { type: "text", text: "before dawn", marks: [{ type: "bold" }] },
            { type: "text", text: " & walked " },
            {
              type: "text",
              text: "the old route",
              marks: [{ type: "link", attrs: { href: "https://maps.example/route" } }],
            },
            { type: "text", text: "." },
          ],
        },
        { type: "paragraph", content: [{ type: "text", text: "First light" }] },
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Packing list" }] },
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [{ type: "paragraph", content: [{ type: "text", text: "Boots" }] }],
            },
            {
              type: "listItem",
              content: [
                { type: "paragraph", content: [{ type: "text", text: "Water" }] },
                {
                  type: "bulletList",
                  content: [
                    {
                      type: "listItem",
                      content: [
                        { type: "paragraph", content: [{ type: "text", text: "Two litres" }] },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: "blockquote",
          content: [
            { type: "paragraph", content: [{ type: "text", text: "The mountains are calling." }] },
          ],
        },
        {
          type: "codeBlock",
          attrs: { language: "bash" },
          content: [{ type: "text", text: "tar -czf trip.tgz photos/\nls" }],
        },
        { type: "paragraph", content: [{ type: "text", text: "Call us: now" }] },
      ],
    });

    const draft = byId["post:21"];
    expect(Object.keys(draft?.documents ?? {})).toEqual(["DRAFT"]);
    expect(draft?.documents.DRAFT?.["*"]).toEqual({
      title: "Notes for next time",
      author: "author:sam",
      sticky: false,
      content: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Bring more socks." }] },
          {
            type: "paragraph",
            content: [
              { type: "text", text: "Check the weather" },
              { type: "hardBreak" },
              { type: "text", text: "twice." },
            ],
          },
        ],
      },
    });
    expect(byId["page:31"]?.documents.PUBLISHED?.["*"]).toMatchObject({
      parent: "page:30",
      menuOrder: 1,
      content: {
        type: "doc",
        content: [
          {
            type: "table",
            content: [
              {
                type: "tableRow",
                content: [
                  {
                    type: "tableHeader",
                    content: [{ type: "paragraph", content: [{ type: "text", text: "Name" }] }],
                  },
                  {
                    type: "tableHeader",
                    content: [{ type: "paragraph", content: [{ type: "text", text: "Role" }] }],
                  },
                ],
              },
              {
                type: "tableRow",
                content: [
                  {
                    type: "tableCell",
                    content: [{ type: "paragraph", content: [{ type: "text", text: "Jane" }] }],
                  },
                  {
                    type: "tableCell",
                    content: [{ type: "paragraph", content: [{ type: "text", text: "Editor" }] }],
                  },
                ],
              },
            ],
          },
        ],
      },
    });
    expect(bundle.assets).toEqual([
      {
        id: "12",
        fileName: "sunrise.jpg",
        mimeType: "image/jpeg",
        url: "https://fieldnotes.example/wp-content/uploads/2026/03/sunrise.jpg",
        title: { en: "sunrise.jpg" },
        alt: { en: "The sun rising over a mountain ridge" },
      },
    ]);
    expect(warnings).toEqual([
      "Dropped an image in rich text",
      'Skipped 1 item(s) of post type "nav_menu_item"',
    ]);
  });

  it("can map categories and tags to enumerations", () => {
    const { bundle } = importWordPress(xml, { taxonomies: "enum", locale: "en-GB" });
    expect(bundle.schema.enumerations.map((enumeration) => enumeration.apiId)).toEqual([
      "Category",
      "Tag",
    ]);
    const post = bundle.entries.find((entry) => entry.id === "post:20");
    expect(post?.documents.DRAFT?.["*"]).toMatchObject({ categories: ["hiking"], tags: ["alps"] });
    expect(bundle.environment.defaultLocale).toBe("en-GB");
  });
});
