import { applyOps, type ModelDef, type SchemaSnapshot } from "@tessera/core";
import { describe, expect, it } from "vitest";
import {
  type Bundle,
  BundleError,
  bundleFiles,
  finalizeAssetFiles,
  readBundle,
  sha256Hex,
} from "./bundle";
import { importContentful } from "./contentful";
import { inferSchemaFromJson, inferSchemaFromJsonLd } from "./infer";
import { collectLinks, mapLinks } from "./links";
import { mergeSchemas } from "./mergeSchema";
import { inspectHtml } from "./page";
import { schemaFromExport } from "./sources";
import { fixture } from "./testing";
import { unzipFiles, zipFiles } from "./zip";

const contentful = importContentful(JSON.parse(fixture("contentful-export.json"))).bundle;

describe("bundles", () => {
  it("survive a zip round trip, asset files included", async () => {
    const bundle: Bundle = structuredClone(contentful);
    const bytes = new TextEncoder().encode("not really a jpeg");
    bundle.files["assets/upload/sunrise.jpg"] = bytes;
    const [asset] = bundle.assets;
    if (!asset) throw new Error("fixture has an asset");
    asset.file = "assets/upload/sunrise.jpg";
    await finalizeAssetFiles(bundle);
    const sha = await sha256Hex(bytes);
    expect(asset).toMatchObject({ file: `assets/${sha}`, sha256: sha, size: bytes.byteLength });

    const read = readBundle(unzipFiles(zipFiles(bundleFiles(bundle))));
    expect(read.schema).toEqual(bundle.schema);
    expect(read.entries).toEqual(bundle.entries);
    expect(read.assets).toEqual(bundle.assets);
    expect(read.files).toEqual({ [`assets/${sha}`]: bytes });
    expect(read.manifest).toMatchObject({
      format: "tessera-bundle",
      version: 1,
      counts: { models: 2, enumerations: 1, entries: 3, assets: 1 },
    });
  });

  it("are read from a zipped folder, and refused when from a newer format", () => {
    const files = bundleFiles(contentful);
    const nested = Object.fromEntries(
      Object.entries(files).map(([path, file]) => [`export/${path}`, file]),
    );
    expect(readBundle(unzipFiles(zipFiles(nested))).entries).toHaveLength(3);
    const manifest = JSON.parse(new TextDecoder().decode(files["manifest.json"]));
    const newer = {
      ...files,
      "manifest.json": new TextEncoder().encode(JSON.stringify({ ...manifest, version: 2 })),
    };
    expect(() => readBundle(newer)).toThrow(BundleError);
    expect(() => readBundle({ ...files, "schema.json": new TextEncoder().encode("{}") })).toThrow(
      "schema.json isn't a Tessera schema snapshot",
    );
  });
});

const field = (id: string, apiId: string, type: ModelDef["fields"][number]["type"]) => ({
  id,
  apiId,
  displayName: apiId,
  type,
  list: false,
  required: false,
  unique: false,
  localized: false,
  visibility: "readWrite" as const,
  filterable: false,
  searchable: false,
});

describe("mergeSchemas", () => {
  const live: SchemaSnapshot = {
    models: [
      {
        id: "mdl_live_post",
        apiId: "BlogPost",
        pluralApiId: "BlogPosts",
        displayName: "Post",
        kind: "model",
        fields: [
          field("fld_live_title", "title", "string"),
          field("fld_live_extra", "extra", "int"),
        ],
      },
    ],
    enumerations: [
      {
        id: "enm_live_tags",
        apiId: "BlogPostTags",
        displayName: "Tags",
        values: [{ id: "val_live_news", apiId: "news", displayName: "News" }],
      },
    ],
  };

  it("adds what's missing, matched by apiId, and keeps what's there", () => {
    const { desired, ops, conflicts } = mergeSchemas(live, contentful.schema);
    expect(conflicts).toEqual([]);
    expect(
      ops.every((op) =>
        ["createModel", "addField", "updateEnumeration", "createEnumeration"].includes(op.op),
      ),
    ).toBe(true);
    expect(applyOps(live, ops)).toEqual(desired);
    const post = desired.models.find((model) => model.apiId === "BlogPost");
    expect(post?.id).toBe("mdl_live_post");
    expect(post?.fields.map((candidate) => candidate.apiId)).toEqual([
      "title",
      "extra",
      "slug",
      "body",
      "author",
      "heroImage",
      "tags",
      "publishDate",
      "readingTime",
      "related",
    ]);
    // References into the live model now point at its id.
    const person = desired.models.find((model) => model.apiId === "Person");
    expect(
      post?.fields.find((candidate) => candidate.apiId === "related")?.config?.allowedModelIds,
    ).toEqual(["mdl_live_post"]);
    expect(
      post?.fields.find((candidate) => candidate.apiId === "body")?.config?.allowedModelIds,
    ).toEqual(["mdl_live_post", person?.id]);
    expect(desired.enumerations[0]?.values.map((value) => value.apiId)).toEqual([
      "news",
      "how_to",
      "release_notes",
    ]);
    // Merging again changes nothing.
    expect(mergeSchemas(desired, contentful.schema).ops).toEqual([]);
  });

  it("reports fields whose types differ", () => {
    const clash: SchemaSnapshot = {
      ...live,
      models: [{ ...live.models[0], fields: [field("fld_x", "title", "text")] } as ModelDef],
    };
    expect(mergeSchemas(clash, contentful.schema).conflicts).toEqual([
      "BlogPost.title is a text here, but a string in the import",
    ]);
  });
});

describe("links", () => {
  it("maps references, embeds and assets, inside components too, and drops the unmapped", () => {
    const schema: SchemaSnapshot = {
      models: [
        {
          id: "mdl_page",
          apiId: "Page",
          pluralApiId: "Pages",
          displayName: "Page",
          kind: "model",
          fields: [
            { ...field("f1", "parent", "reference"), config: { allowedModelIds: ["mdl_page"] } },
            {
              ...field("f2", "related", "reference"),
              list: true,
              config: { allowedModelIds: ["mdl_page"] },
            },
            { ...field("f3", "body", "richText"), config: { allowedModelIds: ["mdl_page"] } },
            field("f4", "image", "asset"),
            { ...field("f5", "hero", "component"), config: { allowedComponentIds: ["mdl_hero"] } },
          ],
        },
        {
          id: "mdl_hero",
          apiId: "Hero",
          pluralApiId: "Heroes",
          displayName: "Hero",
          kind: "component",
          fields: [
            { ...field("f6", "link", "reference"), config: { allowedModelIds: ["mdl_page"] } },
          ],
        },
      ],
      enumerations: [],
    };
    const [page] = schema.models;
    if (!page) throw new Error("schema has Page");
    const data = {
      parent: "a",
      related: ["a", "gone"],
      body: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Hi" }] },
          { type: "embed", attrs: { entryId: "gone" } },
        ],
      },
      image: "img",
      hero: { component: "Hero", data: { link: "a" } },
    };
    expect(collectLinks(page, schema, data)).toEqual({
      entries: ["a", "a", "gone", "gone", "a"],
      assets: ["img"],
    });
    const ids: Record<string, string> = { a: "new_a", img: "new_img" };
    expect(
      mapLinks(page, schema, data, { entry: (id) => ids[id], asset: (id) => ids[id] }),
    ).toEqual({
      parent: "new_a",
      related: ["new_a"],
      body: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "Hi" }] }],
      },
      image: "new_img",
      hero: { component: "Hero", data: { link: "new_a" } },
    });
  });
});

describe("schema inference", () => {
  it("infers models from a JSON sample", () => {
    const { schema } = inferSchemaFromJson({
      products: [
        {
          sku: "A-1",
          name: "Lamp",
          price: 20,
          inStock: true,
          launched: "2026-01-04",
          tags: ["home"],
          dimensions: { width: 10.5, height: 30 },
        },
        {
          sku: "B-2",
          name: "Desk",
          price: 120.5,
          inStock: false,
          url: "https://shop.example/desk",
          description: "A desk.\nSturdy.",
        },
      ],
    });
    const product = schema.models.find((model) => model.apiId === "Product");
    expect(
      product?.fields.map(
        (candidate) => `${candidate.apiId}:${candidate.type}${candidate.list ? "[]" : ""}`,
      ),
    ).toEqual([
      "sku:string",
      "name:string",
      "price:float",
      "inStock:boolean",
      "launched:date",
      "tags:string[]",
      "dimensions:component",
      "url:url",
      "description:text",
    ]);
    expect(product?.titleFieldId).toBe(product?.fields[1]?.id);
    expect(schema.models.find((model) => model.apiId === "ProductDimensions")?.kind).toBe(
      "component",
    );
  });

  it("reads a page's structured data and infers models from it", () => {
    const page = inspectHtml(`<!doctype html><html><head><title>Bread &amp; butter</title>
      <meta name="description" content="A recipe"><meta property="og:type" content="article">
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"Recipe","name":"Bread","datePublished":"2026-02-01T08:00:00Z","author":{"@type":"Person","name":"Ana"},"recipeIngredient":["flour","water"]}</script>
      <style>body{}</style></head><body><h1>Bread</h1><p>Knead   well.</p><script>track()</script></body></html>`);
    expect(page).toMatchObject({
      title: "Bread & butter",
      meta: { description: "A recipe", "og:type": "article" },
      headings: ["Bread"],
      text: "Bread Knead well.",
    });
    const { schema } = inferSchemaFromJsonLd(page.jsonLd);
    expect(schema.models.map((model) => `${model.apiId}:${model.kind}`)).toEqual([
      "Recipe:model",
      "Person:component",
    ]);
    expect(
      schema.models[0]?.fields.map((candidate) => `${candidate.apiId}:${candidate.type}`),
    ).toEqual([
      "name:string",
      "datePublished:datetime",
      "author:component",
      "recipeIngredient:string",
    ]);
  });

  it("maps every source's pasted export to a schema", () => {
    expect(
      schemaFromExport("contentful", fixture("contentful-export.json")).schema.models,
    ).toHaveLength(2);
    expect(schemaFromExport("wordpress", fixture("wordpress.xml")).schema.models).toHaveLength(5);
    expect(schemaFromExport("sanity", fixture("sanity.ndjson")).schema.models).toHaveLength(6);
    const strapi = JSON.parse(fixture("strapi.json"));
    expect(
      schemaFromExport(
        "strapi",
        JSON.stringify({
          contentTypes: strapi["/api/content-type-builder/content-types"],
          components: strapi["/api/content-type-builder/components"],
        }),
      ).schema.models,
    ).toHaveLength(6);
    expect(
      schemaFromExport("payload", JSON.stringify(JSON.parse(fixture("payload.json")).config)).schema
        .models,
    ).toHaveLength(9);
    expect(() => schemaFromExport("contentful", "{nope")).toThrow(
      "The Contentful export isn't valid JSON",
    );
  });
});
