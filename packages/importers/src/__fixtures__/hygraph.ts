/**
 * A Hygraph project as its Content API answers: the introspection result (the parts the importer
 * reads) and entries per model and stage.
 */

const named = (kind: string, name: string) => ({ kind, name, ofType: null });
const nonNull = (ofType: object) => ({ kind: "NON_NULL", name: null, ofType });
const list = (ofType: object) => nonNull({ kind: "LIST", name: null, ofType: nonNull(ofType) });
const field = (name: string, type: object) => ({ name, args: [], type });
const object = (name: string, fields: object[], interfaces: string[] = []) => ({
  kind: "OBJECT",
  name,
  fields,
  inputFields: null,
  interfaces: interfaces.map((iface) => ({ name: iface })),
  enumValues: null,
  possibleTypes: null,
});
const system = [
  field("id", nonNull(named("SCALAR", "ID"))),
  field("stage", nonNull(named("ENUM", "Stage"))),
  field("createdAt", nonNull(named("SCALAR", "DateTime"))),
  field("updatedAt", nonNull(named("SCALAR", "DateTime"))),
  field("publishedAt", named("SCALAR", "DateTime")),
  field("createdBy", named("OBJECT", "User")),
  field("documentInStages", list(named("OBJECT", "Post"))),
];

export const introspection = {
  data: {
    __schema: {
      queryType: { name: "Query" },
      types: [
        object("Query", [
          field("node", named("INTERFACE", "Node")),
          field("posts", list(named("OBJECT", "Post"))),
          field("post", named("OBJECT", "Post")),
          field("postsConnection", nonNull(named("OBJECT", "PostConnection"))),
          field("authors", list(named("OBJECT", "Author"))),
          field("assets", list(named("OBJECT", "Asset"))),
          field("users", list(named("OBJECT", "User"))),
        ]),
        {
          kind: "INTERFACE",
          name: "Node",
          fields: [field("id", nonNull(named("SCALAR", "ID")))],
          inputFields: null,
          interfaces: [],
          enumValues: null,
          possibleTypes: [
            { name: "Post" },
            { name: "Author" },
            { name: "Asset" },
            { name: "User" },
          ],
        },
        object(
          "Post",
          [
            ...system,
            field("title", nonNull(named("SCALAR", "String"))),
            field("slug", named("SCALAR", "String")),
            field("body", named("OBJECT", "RichText")),
            field("category", named("ENUM", "Category")),
            field("author", named("OBJECT", "Author")),
            field("seo", named("OBJECT", "Seo")),
            field("blocks", list(named("UNION", "PostBlocks"))),
            field("cover", named("OBJECT", "Asset")),
            field("accent", named("OBJECT", "Color")),
            field("venue", named("OBJECT", "Location")),
            field("tags", list(named("SCALAR", "String"))),
            field("rating", named("SCALAR", "Int")),
            field("sidebar", list(named("UNION", "PostBlocks"))),
            field("localizations", list(named("OBJECT", "Post"))),
            field("history", list(named("OBJECT", "Version"))),
          ],
          ["Node"],
        ),
        object(
          "Author",
          [
            ...system,
            field("name", nonNull(named("SCALAR", "String"))),
            field("posts", list(named("OBJECT", "Post"))),
          ],
          ["Node"],
        ),
        object("Seo", [
          field("id", nonNull(named("SCALAR", "ID"))),
          field("stage", nonNull(named("ENUM", "Stage"))),
          field("metaTitle", named("SCALAR", "String")),
        ]),
        object("Callout", [
          field("id", nonNull(named("SCALAR", "ID"))),
          field("text", named("SCALAR", "String")),
        ]),
        object("Quote", [
          field("id", nonNull(named("SCALAR", "ID"))),
          field("quote", named("SCALAR", "String")),
          field("by", named("OBJECT", "Author")),
        ]),
        {
          kind: "UNION",
          name: "PostBlocks",
          fields: null,
          inputFields: null,
          interfaces: null,
          enumValues: null,
          possibleTypes: [{ name: "Callout" }, { name: "Quote" }],
        },
        object(
          "Asset",
          [
            ...system,
            field("fileName", nonNull(named("SCALAR", "String"))),
            field("url", nonNull(named("SCALAR", "String"))),
          ],
          ["Node"],
        ),
        object(
          "User",
          [
            field("id", nonNull(named("SCALAR", "ID"))),
            field("name", nonNull(named("SCALAR", "String"))),
          ],
          ["Node"],
        ),
        object("RichText", [
          field("raw", nonNull(named("SCALAR", "RichTextAST"))),
          field("html", nonNull(named("SCALAR", "String"))),
        ]),
        object("Color", [field("hex", nonNull(named("SCALAR", "Hex")))]),
        object("Location", [
          field("latitude", nonNull(named("SCALAR", "Float"))),
          field("longitude", nonNull(named("SCALAR", "Float"))),
        ]),
        object("Version", [field("id", nonNull(named("SCALAR", "ID")))]),
        object("PostConnection", [field("pageInfo", nonNull(named("OBJECT", "PageInfo")))]),
        {
          kind: "ENUM",
          name: "Category",
          fields: null,
          inputFields: null,
          interfaces: null,
          enumValues: [{ name: "NEWS" }, { name: "HOW_TO" }],
          possibleTypes: null,
        },
        {
          kind: "ENUM",
          name: "Stage",
          fields: null,
          inputFields: null,
          interfaces: null,
          enumValues: [{ name: "DRAFT" }, { name: "PUBLISHED" }],
          possibleTypes: null,
        },
        {
          kind: "ENUM",
          name: "Locale",
          fields: null,
          inputFields: null,
          interfaces: null,
          enumValues: [{ name: "en" }, { name: "de_CH" }],
          possibleTypes: null,
        },
        {
          kind: "INPUT_OBJECT",
          name: "PostCreateLocalizationDataInput",
          fields: null,
          inputFields: [
            { name: "title", type: named("SCALAR", "String") },
            { name: "body", type: named("SCALAR", "RichTextAST") },
            { name: "sidebar", type: list(named("UNION", "PostBlocks")) },
          ],
          interfaces: null,
          enumValues: null,
          possibleTypes: null,
        },
        {
          kind: "INPUT_OBJECT",
          name: "CalloutCreateLocalizationDataInput",
          fields: null,
          inputFields: [{ name: "text", type: named("SCALAR", "String") }],
          interfaces: null,
          enumValues: null,
          possibleTypes: null,
        },
      ],
    },
  },
};

const raw = {
  children: [
    { type: "heading-two", children: [{ text: "Hello" }] },
    {
      type: "paragraph",
      children: [
        { text: "Some " },
        { text: "bold", bold: true },
        { text: " text, " },
        { type: "link", href: "https://hygraph.com", children: [{ text: "a link" }] },
      ],
    },
    {
      type: "bulleted-list",
      children: [
        {
          type: "list-item",
          children: [{ type: "list-item-child", children: [{ text: "Item" }] }],
        },
      ],
    },
    { type: "embed", nodeId: "author1", nodeType: "Author", children: [{ text: "" }] },
    { type: "image", src: "https://media.graphassets.com/x", children: [{ text: "" }] },
  ],
};

const post = {
  id: "post1",
  createdAt: "2026-03-01T10:00:00.000Z",
  updatedAt: "2026-03-02T10:00:00.000Z",
  slug: "hello-hygraph",
  category: "HOW_TO",
  author: { __typename: "Author", id: "author1" },
  seo: { __typename: "Seo", id: "seo1", metaTitle: "Hello SEO" },
  blocks: [
    { __typename: "Callout", id: "cal1", text: "Careful" },
    {
      __typename: "Quote",
      id: "quo1",
      quote: "Content is king",
      by: { __typename: "Author", id: "author1" },
    },
  ],
  cover: { id: "asset1" },
  accent: { hex: "#ff6600" },
  venue: { latitude: 47.37, longitude: 8.54 },
  tags: ["graphql", "cms"],
  rating: 5,
};

/** The shared blocks as German reads them: the callout's own text, the quote untranslated. */
const germanBlocks = (text: string | null) => [
  { __typename: "Callout", id: "cal1", text },
  { __typename: "Quote", id: "quo1", quote: "Content is king" },
];

/** Entries by `<query field>:<stage>`, and `:<locale>` as other locales read them. */
export const entries: Record<string, unknown[]> = {
  "posts:DRAFT": [
    {
      ...post,
      localizations: [
        {
          locale: "en",
          title: "Hello Hygraph",
          body: { raw },
          sidebar: [{ __typename: "Callout", id: "cal2", text: "Hi" }],
        },
        {
          locale: "de_CH",
          title: "Grüezi Hygraph",
          body: null,
          sidebar: [
            { __typename: "Callout", id: "cal3", text: "Hoi" },
            { __typename: "Callout", id: "cal4", text: "Zäme" },
          ],
        },
      ],
    },
    {
      id: "post2",
      createdAt: "2026-03-03T10:00:00.000Z",
      updatedAt: "2026-03-03T10:00:00.000Z",
      slug: null,
      category: null,
      author: null,
      seo: null,
      blocks: [],
      cover: null,
      accent: null,
      venue: null,
      tags: [],
      rating: null,
      localizations: [{ locale: "en", title: "Draft only", body: null }],
    },
  ],
  "posts:DRAFT:de_CH": [{ id: "post1", blocks: germanBlocks("Achtung") }, { id: "post2" }],
  "posts:PUBLISHED": [
    { ...post, rating: 4, localizations: [{ locale: "en", title: "Hello Hygraph", body: null }] },
  ],
  "posts:PUBLISHED:de_CH": [{ id: "post1", blocks: germanBlocks(null) }],
  "authors:DRAFT": [
    {
      id: "author1",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      name: "Grace",
      posts: [{ __typename: "Post", id: "post1" }],
    },
  ],
  "authors:PUBLISHED": [
    { id: "author1", name: "Grace", posts: [{ __typename: "Post", id: "post1" }] },
  ],
  "assets:DRAFT": [
    {
      id: "asset1",
      fileName: "cover.png",
      mimeType: "image/png",
      size: 2048,
      width: 640,
      height: 480,
      url: "https://eu-central-1.graphassets.com/abc/cover.png",
    },
  ],
};
