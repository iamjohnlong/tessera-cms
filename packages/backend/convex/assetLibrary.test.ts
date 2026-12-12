import { mockModel } from "@convex-dev/agent";
import type { ModelDef } from "@tessera-cms/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addMember,
  changeSchema,
  errorCode,
  field,
  newBackend,
  postModel,
  setupProject,
} from "../test/setup";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

let model = mockModel({ content: [{ type: "text", text: "unused" }] });
vi.mock("./lib/ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./lib/ai")>()),
  aiModel: () => model,
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A PNG header for a width × height image: enough for the size reader. */
const png = (width: number, height: number, salt = 0) =>
  new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    0,
    0,
    0,
    13,
    0x49,
    0x48,
    0x44,
    0x52,
    0,
    0,
    width >> 8,
    width & 0xff,
    0,
    0,
    height >> 8,
    height & 0xff,
    8,
    6,
    0,
    0,
    salt,
  ]);

const seoModel: ModelDef = {
  id: "mdl_seo",
  apiId: "Seo",
  pluralApiId: "Seos",
  displayName: "SEO",
  kind: "component",
  fields: [field({ id: "fld_ogimage", apiId: "ogImage", displayName: "OG image", type: "asset" })],
};

const pageModel: ModelDef = {
  id: "mdl_page",
  apiId: "Page",
  pluralApiId: "Pages",
  displayName: "Page",
  kind: "model",
  titleFieldId: "fld_name",
  fields: [
    field({ id: "fld_name", apiId: "name", type: "string" }),
    field({
      id: "fld_content",
      apiId: "content",
      displayName: "Content",
      type: "richText",
      config: { allowedModelIds: ["mdl_post"] },
    }),
  ],
};

async function setup() {
  vi.useFakeTimers();
  const t = newBackend();
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(owner, environmentId, [
    { op: "createModel", model: seoModel },
    { op: "createModel", model: postModel },
    {
      op: "addField",
      modelId: postModel.id,
      field: field({ id: "fld_cover", apiId: "cover", displayName: "Cover", type: "asset" }),
    },
    {
      op: "addField",
      modelId: postModel.id,
      field: field({
        id: "fld_seo",
        apiId: "seo",
        displayName: "SEO",
        type: "component",
        config: { allowedComponentIds: ["mdl_seo"] },
      }),
    },
    { op: "createModel", model: pageModel },
  ]);
  const upload = async (bytes: Uint8Array<ArrayBuffer>, fileName: string, type = "image/png") => {
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob([bytes], { type })));
    return (await owner.mutation(api.assets.create, { environmentId, storageId, fileName }))
      .assetId;
  };
  const list = (args: Record<string, unknown> = {}) =>
    owner.query(api.assets.list, {
      environmentId,
      paginationOpts: { numItems: 50, cursor: null },
      ...args,
    });
  return { t, ...project, upload, list };
}

describe("asset folders", () => {
  it("creates, renames, moves and deletes folders, keeping the tree valid", async () => {
    const { owner, environmentId, upload, list } = await setup();
    const marketing = await owner.mutation(api.assetFolders.create, {
      environmentId,
      name: "Marketing",
    });
    const banners = await owner.mutation(api.assetFolders.create, {
      environmentId,
      name: " Banners ",
      parentId: marketing,
    });
    expect(
      await errorCode(
        owner.mutation(api.assetFolders.create, { environmentId, name: "marketing" }),
      ),
    ).toBe("CONFLICT");
    expect(
      await errorCode(owner.mutation(api.assetFolders.create, { environmentId, name: "a/b" })),
    ).toBe("VALIDATION_FAILED");
    await owner.mutation(api.assetFolders.rename, { folderId: banners, name: "Heroes" });

    // A folder can't move into itself or its own subfolder.
    expect(
      await errorCode(
        owner.mutation(api.assetFolders.move, { folderId: marketing, parentId: banners }),
      ),
    ).toBe("VALIDATION_FAILED");
    await owner.mutation(api.assetFolders.move, { folderId: banners, parentId: null });
    await owner.mutation(api.assetFolders.move, { folderId: marketing, parentId: banners });
    expect(await owner.query(api.assetFolders.list, { environmentId })).toMatchObject([
      { name: "Heroes" },
      { name: "Marketing", parentId: banners },
    ]);

    // Assets go into folders and are listed by folder.
    const hero = await upload(png(10, 10), "hero.png");
    const loose = await upload(png(20, 20), "loose.png");
    await owner.mutation(api.assets.moveMany, { assetIds: [hero], folderId: marketing });
    expect((await list({ folderId: marketing })).page.map((a) => a._id)).toEqual([hero]);
    expect((await list({ folderId: "root" })).page.map((a) => a._id)).toEqual([loose]);

    // Non-empty folders are only deleted by moving their contents up.
    expect(await errorCode(owner.mutation(api.assetFolders.remove, { folderId: banners }))).toBe(
      "CONFLICT",
    );
    await owner.mutation(api.assetFolders.remove, { folderId: marketing, moveContentsUp: true });
    expect((await list({ folderId: banners })).page.map((a) => a._id)).toEqual([hero]);
    await owner.mutation(api.assetFolders.remove, { folderId: banners, moveContentsUp: true });
    expect(await owner.query(api.assetFolders.list, { environmentId })).toEqual([]);
    expect((await list({ folderId: "root" })).page).toHaveLength(2);
  });
});

describe("asset tags and saved searches", () => {
  it("normalizes tags, filters and autocompletes by them, and edits them in bulk", async () => {
    const { owner, environmentId, upload, list } = await setup();
    const sky = await upload(png(10, 10), "sky.png");
    const sea = await upload(png(20, 20), "sea.png");
    await owner.mutation(api.assets.update, { assetId: sky, tags: ["Blue  Sky", "nature"] });
    await owner.mutation(api.assets.tagMany, { assetIds: [sky, sea], add: ["Nature", "hero"] });
    expect((await owner.query(api.assets.get, { assetId: sky }))?.tags).toEqual([
      "blue sky",
      "hero",
      "nature",
    ]);
    expect(await owner.query(api.assetTags.list, { environmentId })).toEqual([
      { tag: "hero", count: 2 },
      { tag: "nature", count: 2 },
      { tag: "blue sky", count: 1 },
    ]);
    expect(await owner.query(api.assetTags.list, { environmentId, prefix: "bl" })).toEqual([
      { tag: "blue sky", count: 1 },
    ]);
    expect((await list({ tags: ["Blue Sky"] })).page.map((a) => a._id)).toEqual([sky]);
    expect((await list({ search: "blue" })).page.map((a) => a._id)).toEqual([sky]);

    await owner.mutation(api.assets.tagMany, { assetIds: [sea], remove: ["hero"] });
    await owner.mutation(api.assetTags.remove, { environmentId, tag: "nature" });
    expect((await list({ tags: ["nature", "hero"] })).page.map((a) => a._id)).toEqual([sky]);
    expect((await owner.query(api.assets.get, { assetId: sea }))?.tags).toEqual([]);
  });

  it("keeps personal saved searches private and shares shared ones", async () => {
    const { t, owner, projectId, environmentId } = await setup();
    const editor = await addMember(t, projectId, "editor", "editor");
    const viewer = await addMember(t, projectId, "viewer", "viewer");
    const mine = await editor.mutation(api.assetSearches.create, {
      environmentId,
      name: "My heroes",
      shared: false,
      filters: { tags: ["Hero"], kind: "image", text: "  launch " },
    });
    await owner.mutation(api.assetSearches.create, {
      environmentId,
      name: "Team images",
      shared: true,
      filters: { kind: "image", folderId: "root" },
    });
    expect(await editor.query(api.assetSearches.list, { environmentId })).toMatchObject([
      { name: "My heroes", mine: true, filters: { tags: ["hero"], text: "launch" } },
      { name: "Team images", mine: false, shared: true },
    ]);
    expect(
      (await viewer.query(api.assetSearches.list, { environmentId })).map((s) => s.name),
    ).toEqual(["Team images"]);
    // Viewers may keep searches for themselves but not share them.
    expect(
      await errorCode(
        viewer.mutation(api.assetSearches.create, {
          environmentId,
          name: "Mine",
          shared: true,
          filters: {},
        }),
      ),
    ).toBe("FORBIDDEN");
    expect(await errorCode(owner.mutation(api.assetSearches.remove, { searchId: mine }))).toBe(
      "NOT_FOUND",
    );
    await editor.mutation(api.assetSearches.remove, { searchId: mine });
    expect(await editor.query(api.assetSearches.list, { environmentId })).toHaveLength(1);
  });
});

describe("asset usage", () => {
  it("finds assets in asset fields, components and through rich text embeds, per stage", async () => {
    const { owner, environmentId, upload } = await setup();
    const cover = await upload(png(10, 10), "cover.png");
    const og = await upload(png(20, 20), "og.png");
    const postId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: {
        title: "Launch",
        cover,
        seo: { component: "Seo", data: { ogImage: og } },
      },
    });
    const pageId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Page",
      data: {
        name: "Home",
        content: {
          type: "doc",
          content: [{ type: "embed", attrs: { entryId: postId } }],
        },
      },
    });
    const usage = (assetId: Id<"assets">) => owner.query(api.assetUsages.usage, { assetId });

    expect(await usage(cover)).toEqual({
      entries: [
        {
          entryId: postId,
          modelApiId: "Post",
          modelName: "Post",
          title: "Launch",
          stages: ["DRAFT"],
          locales: ["*"],
          fields: ["Cover"],
        },
      ],
      embeddedIn: [
        {
          entryId: pageId,
          modelApiId: "Page",
          modelName: "Page",
          title: "Home",
          via: { entryId: postId, modelApiId: "Post", modelName: "Post", title: "Launch" },
          field: "Content",
        },
      ],
      hidden: 0,
    });
    expect((await usage(og)).entries[0]?.fields).toEqual(["SEO › OG image"]);

    await owner.mutation(api.entries.publish, { entryId: postId });
    expect((await usage(cover)).entries[0]?.stages.sort()).toEqual(["DRAFT", "PUBLISHED"]);

    // Taking the asset out of the draft leaves the published usage.
    await owner.mutation(api.entries.update, {
      entryId: postId,
      locale: "en",
      data: { cover: null },
    });
    expect((await usage(cover)).entries[0]?.stages).toEqual(["PUBLISHED"]);
    await owner.mutation(api.entries.unpublish, { entryId: postId });
    expect((await usage(cover)).entries).toEqual([]);
  });

  it("backfills usage rows for documents written before tracking", async () => {
    const { t, owner, environmentId, upload } = await setup();
    const cover = await upload(png(10, 10), "cover.png");
    await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "Old", cover },
    });
    await t.run(async (ctx) => {
      for (const row of await ctx.db.query("assetUsages").collect()) await ctx.db.delete(row._id);
    });
    expect((await owner.query(api.assetUsages.usage, { assetId: cover })).entries).toEqual([]);
    await t.mutation(internal.assetUsages.backfill, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect((await owner.query(api.assetUsages.usage, { assetId: cover })).entries).toHaveLength(1);
  });
});

describe("replacing files", () => {
  it("keeps the id and URL, recomputes metadata and keeps the old file as history", async () => {
    const { t, owner, environmentId, upload } = await setup();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("ok")),
    );
    await owner.mutation(api.webhooks.create, {
      environmentId,
      name: "Asset sync",
      url: "https://hooks.example.com/assets",
      enabled: true,
      events: ["asset.replace"],
      modelIds: [],
      stages: [],
      includePayload: false,
    });
    const assetId = await upload(png(640, 480), "hero.png");
    await owner.mutation(api.assets.update, {
      assetId,
      tags: ["hero"],
      alt: "A hill",
      locale: "en",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const before = await owner.query(api.assets.get, { assetId });

    const replacement = await t.run((ctx) =>
      ctx.storage.store(new Blob([png(1200, 800, 7)], { type: "image/png" })),
    );
    await owner.mutation(api.assets.replaceFile, {
      assetId,
      storageId: replacement,
      fileName: "hero-v2.png",
      focalPoint: { x: 0.3, y: 0.4 },
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    // The `asset.replace` webhook carries both files' hashes.
    const deliveries = await t.run((ctx) => ctx.db.query("webhookDeliveries").collect());
    expect(deliveries.map((delivery) => delivery.event)).toEqual(["asset.replace"]);
    expect(JSON.parse(deliveries[0]?.body ?? "{}")).toMatchObject({
      type: "asset.replace",
      asset: {
        id: assetId,
        fileName: "hero-v2.png",
        previousFileName: "hero.png",
        sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
        previousSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      },
    });
    const after = await owner.query(api.assets.get, { assetId });
    expect(after).toMatchObject({
      _id: assetId,
      fileName: "hero-v2.png",
      width: 1200,
      height: 800,
      tags: ["hero"],
      alt: { en: "A hill" },
      focalPoint: { x: 0.3, y: 0.4 },
      focalPointAuto: true,
      previousFiles: [{ fileName: "hero.png", size: before?.size }],
    });
    expect(after?.url).not.toBe(before?.url);
    // The stable URL only depends on the id and file name.
    expect(after?.publicUrl).toMatch(new RegExp(`/assets/${assetId}/hero-v2\\.png$`));
    expect(await t.run((ctx) => ctx.db.system.query("_storage").collect())).toHaveLength(2);

    // The same file again, or another kind of file, is refused.
    const same = await t.run((ctx) =>
      ctx.storage.store(new Blob([png(1200, 800, 7)], { type: "image/png" })),
    );
    expect(
      await errorCode(owner.mutation(api.assets.replaceFile, { assetId, storageId: same })),
    ).toBe("VALIDATION_FAILED");
    const pdf = await t.run((ctx) =>
      ctx.storage.store(new Blob(["%PDF-1.7"], { type: "application/pdf" })),
    );
    expect(
      await errorCode(owner.mutation(api.assets.replaceFile, { assetId, storageId: pdf })),
    ).toBe("VALIDATION_FAILED");

    // Deleting the asset deletes its history too.
    await owner.mutation(api.assets.remove, { assetId });
    await t.run(async (ctx) => {
      for (const file of await ctx.db.system.query("_storage").collect()) {
        if (file._id === same || file._id === pdf) await ctx.storage.delete(file._id);
      }
    });
    expect(await t.run((ctx) => ctx.db.system.query("_storage").collect())).toHaveLength(0);
  });
});

describe("private assets", () => {
  async function privateSetup() {
    const base = await setup();
    const { t, owner, environmentId, upload } = base;
    const assetId = await upload(png(10, 10), "secret.png");
    // Images are served once the location check has run (docs/ASSETS.md).
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const postId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "Launch", cover: assetId },
    });
    await owner.mutation(api.entries.publish, { entryId: postId });
    await owner.mutation(api.publicAccess.update, {
      environmentId,
      models: [{ modelId: postModel.id, stages: ["PUBLISHED"] }],
    });
    const { token } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "Site",
      permissions: ["content:read"],
      stages: ["PUBLISHED"],
    });
    const graphql = async (withToken: boolean) => {
      const response = await t.fetch("/graphql?project=demo", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(withToken ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          query: "{ posts { title cover { url private tags folder } } }",
        }),
      });
      return (await response.json()).data.posts[0];
    };
    return { ...base, assetId, postId, graphql };
  }

  it("is never exposed to tokenless reads, and tokens get signed URLs", async () => {
    const { owner, assetId, graphql } = await privateSetup();
    const open = await graphql(false);
    expect(open.cover.url).toMatch(new RegExp(`/assets/${assetId}/secret\\.png$`));
    expect(open.cover.private).toBe(false);

    await owner.mutation(api.assets.update, { assetId, visibility: "private" });
    expect((await graphql(false)).cover).toBeNull();
    const signed = await graphql(true);
    expect(signed.cover.private).toBe(true);
    expect(signed.cover.url).toContain(`/assets/signed/${assetId}/secret.png?exp=`);
    expect((await owner.query(api.assets.get, { assetId }))?.publicUrl).toBeNull();

    // "Private until published": public once a published entry uses it.
    await owner.mutation(api.assets.update, { assetId, visibility: "draft" });
    expect((await graphql(false)).cover.private).toBe(false);
  });

  it("needs content:publish to change visibility", async () => {
    const { t, projectId, assetId } = await privateSetup();
    const contributor = await addMember(t, projectId, "writer", "contributor");
    expect(
      await errorCode(contributor.mutation(api.assets.update, { assetId, visibility: "private" })),
    ).toBe("FORBIDDEN");
  });

  it("serves signed URLs until they expire, and refuses tampered ones", async () => {
    const { t, owner, assetId } = await privateSetup();
    await owner.mutation(api.assets.update, { assetId, visibility: "private" });
    // The lifetime counts from the mutation's own clock, which is no earlier than `before`.
    const before = Date.now();
    const { url, expiresAt } = await owner.mutation(api.assets.createSignedUrl, { assetId });
    const path = url.slice(url.indexOf("/assets/"));
    expect(expiresAt - before).toBeGreaterThanOrEqual(15 * 60 * 1000);
    expect(expiresAt - Date.now()).toBeLessThanOrEqual(16 * 60 * 1000);

    const ok = await t.fetch(path);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Content-Type")).toBe("image/png");
    expect(ok.headers.get("Cache-Control")).toBe("private, no-store");
    expect(new Uint8Array(await ok.arrayBuffer())).toEqual(png(10, 10));

    expect((await t.fetch(path.replace(/sig=[^&]+/, "sig=forged"))).status).toBe(403);
    const otherExpiry = path.replace(/exp=(\d+)/, (_, exp) => `exp=${Number(exp) + 600}`);
    expect((await t.fetch(otherExpiry)).status).toBe(403);
    // The stable URL doesn't serve private assets.
    expect((await t.fetch(`/assets/${assetId}/secret.png`)).status).toBe(404);

    vi.setSystemTime(expiresAt + 1000);
    expect((await t.fetch(path)).status).toBe(403);
  });

  it("serves only safe types inline, with nosniff and a sandbox CSP", async () => {
    const { t, owner, upload } = await privateSetup();
    const served = async (bytes: string, fileName: string, type: string) => {
      const assetId = await upload(new TextEncoder().encode(bytes), fileName, type);
      await t.finishAllScheduledFunctions(vi.runAllTimers);
      const { url } = await owner.mutation(api.assets.createSignedUrl, { assetId });
      return (await t.fetch(url.slice(url.indexOf("/assets/")))).headers;
    };
    const html = await served("<script>alert(1)</script>", "x.html", "text/html");
    expect(html.get("Content-Disposition")).toBe("attachment; filename*=UTF-8''x.html");
    expect(html.get("X-Content-Type-Options")).toBe("nosniff");
    expect(html.get("Content-Security-Policy")).toBe("sandbox; default-src 'none'");
    const svg = await served("<svg xmlns='http://www.w3.org/2000/svg'/>", "x.svg", "image/svg+xml");
    expect(svg.get("Content-Disposition")).toMatch(/^attachment;/);
    // Still typed as SVG, so the Studio's <img> previews show it.
    expect(svg.get("Content-Type")).toBe("image/svg+xml");
    const pdf = await served("%PDF-1.4", "x.pdf", "application/pdf");
    expect(pdf.get("Content-Disposition")).toMatch(/^inline;/);
    expect(pdf.get("X-Content-Type-Options")).toBe("nosniff");
  });
});

describe("AI for assets", () => {
  it("suggests new, normalized tags from the image without saving them", async () => {
    const { owner, upload } = await setup();
    const assetId = await upload(png(10, 10), "beach.png");
    await owner.mutation(api.assets.update, { assetId, tags: ["beach"] });
    model = mockModel({
      content: [
        {
          type: "text",
          text: JSON.stringify({ tags: ["Beach", "Summer  Sun", "summer sun", "ocean, waves"] }),
        },
      ],
    });
    expect(await owner.action(api.assetAi.suggestTags, { assetId })).toEqual([
      "summer sun",
      "ocean waves",
    ]);
    expect((await owner.query(api.assets.get, { assetId }))?.tags).toEqual(["beach"]);
    const prompt = JSON.stringify("doGenerateCalls" in model ? model.doGenerateCalls : null);
    expect(prompt).toContain("Prefer these existing tags where they fit: beach");

    model = mockModel({
      content: [{ type: "text", text: JSON.stringify({ x: 1.4, y: 0.25 }) }],
    });
    expect(await owner.action(api.assetAi.suggestFocalPoint, { assetId })).toEqual({
      x: 1,
      y: 0.25,
    });
  });
});
