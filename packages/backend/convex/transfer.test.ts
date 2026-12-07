import type { ModelDef } from "@tessera/core";
import { type BundleEntry, mergeSchemas } from "@tessera/importers";
import { describe, expect, it } from "vitest";
import {
  addMember,
  type Backend,
  changeSchema,
  errorCode,
  field,
  newBackend,
  postModel,
  type SessionClient,
  setupProject,
  signUp,
} from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

const authorModel: ModelDef = {
  id: "mdl_author",
  apiId: "Author",
  pluralApiId: "Authors",
  displayName: "Author",
  kind: "model",
  titleFieldId: "fld_name",
  fields: [field({ id: "fld_name", apiId: "name", type: "string", required: true })],
};

/** Post with an author reference, rich text that embeds entries, and a cover image. */
const linkedPost: ModelDef = {
  ...postModel,
  fields: [
    ...postModel.fields,
    field({
      id: "fld_author",
      apiId: "author",
      type: "reference",
      config: { allowedModelIds: ["mdl_author"] },
    }),
    field({
      id: "fld_content",
      apiId: "content",
      type: "richText",
      config: { allowedModelIds: ["mdl_author", "mdl_post"] },
    }),
    field({ id: "fld_cover", apiId: "cover", type: "asset" }),
  ],
};

async function token(
  owner: SessionClient,
  environmentId: Id<"environments">,
  permissions: string[],
) {
  const created = await owner.mutation(api.apiTokens.create, {
    environmentId,
    name: "transfer",
    permissions,
    stages: ["DRAFT", "PUBLISHED"],
  });
  return created.token;
}

/** Calls the management API with a token; the body is the parsed JSON answer. */
type Call = (
  method: string,
  path: string,
  body?: unknown,
  // biome-ignore lint/suspicious/noExplicitAny: test reads arbitrary JSON answers
) => Promise<{ status: number; body: any }>;

function client(t: Backend, secret: string): Call {
  return async (method, path, body) => {
    const response = await t.fetch(`/management/v1/${path}`, {
      method,
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() };
  };
}

const ALL = ["content:read", "content:create", "content:update", "content:publish", "schema:write"];

/** The demo project: an author, a published post linking to it, and a draft post. */
async function seed(t: Backend) {
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(owner, environmentId, [
    { op: "createModel", model: authorModel },
    { op: "createModel", model: linkedPost },
  ]);
  const storageId = await t.run((ctx) =>
    ctx.storage.store(new Blob(["cover bytes"], { type: "image/png" })),
  );
  const { assetId } = await owner.mutation(api.assets.create, {
    environmentId,
    storageId,
    fileName: "cover.png",
  });
  const authorId = await owner.mutation(api.entries.create, {
    environmentId,
    modelApiId: "Author",
    data: { name: "Ada" },
  });
  await owner.mutation(api.entries.publish, { entryId: authorId });
  const postId = await owner.mutation(api.entries.create, {
    environmentId,
    modelApiId: "Post",
    data: {
      title: "Engines",
      slug: "engines",
      author: authorId,
      cover: assetId,
      content: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "By" }] },
          { type: "embed", attrs: { entryId: authorId } },
        ],
      },
    },
  });
  await owner.mutation(api.entries.publish, { entryId: postId });
  // The draft moves on after publishing.
  await owner.mutation(api.entries.update, {
    entryId: postId,
    locale: "en",
    data: { title: "Engines, revised", rating: 5 },
  });
  await owner.mutation(api.entries.create, {
    environmentId,
    modelApiId: "Post",
    data: { title: "Draft only" },
  });
  return { ...project, authorId, postId, assetId };
}

/** Everything the management API exports, the way the CLI pages through it. */
async function exportAll(call: Call) {
  const header = await call("GET", "export");
  const entries: BundleEntry[] = [];
  for (let cursor: string | null = null; ; ) {
    const page = await call(
      "GET",
      `export/entries?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    entries.push(...page.body.entries);
    if (page.body.isDone) break;
    cursor = page.body.continueCursor;
  }
  const assets = await call("GET", "export/assets?limit=10");
  return { header: header.body, entries, assets: assets.body.assets };
}

// Signing up hashes passwords and seeding writes a lot; these take a few seconds.
describe("export", { timeout: 30_000 }, () => {
  it("pages entries with their documents by stage and locale, keyed by apiId", async () => {
    const t = newBackend();
    const { owner, environmentId, authorId, postId, assetId } = await seed(t);
    const call = client(t, await token(owner, environmentId, ["content:read"]));
    const { header, entries, assets } = await exportAll(call);
    expect(header).toMatchObject({
      project: "demo",
      environment: "main",
      stages: ["DRAFT", "PUBLISHED"],
      settings: { defaultLocale: "en", locales: [{ code: "en" }] },
    });
    expect(header.snapshot.models.map((model: ModelDef) => model.apiId)).toEqual([
      "Author",
      "Post",
    ]);
    expect(entries).toHaveLength(3);
    const post = entries.find((entry) => entry.id === postId);
    expect(post?.model).toBe("Post");
    expect(post?.documents.PUBLISHED?.en).toEqual({ title: "Engines" });
    expect(post?.documents.DRAFT?.en).toEqual({ title: "Engines, revised" });
    expect(post?.documents.DRAFT?.["*"]).toMatchObject({
      slug: "engines",
      author: authorId,
      cover: assetId,
    });
    expect(assets).toEqual([
      expect.objectContaining({
        id: assetId,
        fileName: "cover.png",
        mimeType: "image/png",
        size: 11,
      }),
    ]);
    expect(assets[0].sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(assets[0].url).toEqual(expect.any(String));

    // A token that reads only PUBLISHED exports only that stage.
    const published = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "published",
      permissions: ["content:read"],
      stages: ["PUBLISHED"],
    });
    const publishedOnly = await exportAll(client(t, published.token));
    expect(publishedOnly.entries.map((entry) => Object.keys(entry.documents))).toEqual([
      ["PUBLISHED"],
      ["PUBLISHED"],
    ]);
  });

  it("lets members export from the Studio, and hides projects from others", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId } = await seed(t);
    const page = await owner.query(api.transfer.exportEntriesPage, {
      environmentId,
      paginationOpts: { cursor: null, numItems: 10 },
    });
    expect(page.entries).toHaveLength(3);
    const viewer = await addMember(t, projectId, "viewer", "viewer");
    expect((await viewer.query(api.transfer.exportHeader, { environmentId })).stages).toEqual([
      "DRAFT",
      "PUBLISHED",
    ]);
    const stranger = await signUp(t, "stranger");
    expect(await errorCode(stranger.query(api.transfer.exportHeader, { environmentId }))).toBe(
      "NOT_FOUND",
    );
  });
});

describe("import", { timeout: 30_000 }, () => {
  it("copies a project into another: schema, assets, entries, links and stages, and resumes", async () => {
    const t = newBackend();
    const { owner, environmentId, postId, authorId } = await seed(t);
    const exported = await exportAll(
      client(t, await token(owner, environmentId, ["content:read"])),
    );

    const copyId = await owner.mutation(api.projects.create, { name: "Copy", slug: "copy" });
    const [copyEnvironment] = await owner.query(api.environments.listByProject, {
      projectId: copyId,
    });
    if (!copyEnvironment) throw new Error("copy has an environment");
    const call = client(t, await token(owner, copyEnvironment._id, ALL));
    const source = "tessera:demo/main";

    const live = await call("GET", "schema");
    const { ops, conflicts } = mergeSchemas(live.body.snapshot, exported.header.snapshot);
    expect(conflicts).toEqual([]);
    expect(
      (
        await call("POST", "schema/apply", {
          baseSchemaVersion: live.body.schemaVersion,
          ops,
          title: "Import",
        })
      ).status,
    ).toBe(200);

    // The file is uploaded (here: stored directly) and committed; the same file again is a duplicate.
    const [asset] = exported.assets;
    const lookup = await call("POST", "import/assets/lookup", {
      source,
      assets: [{ id: asset.id }],
    });
    expect(lookup.body).toEqual({});
    const storageId = await t.run((ctx) =>
      ctx.storage.store(new Blob(["cover bytes"], { type: "image/png" })),
    );
    const committed = await call("POST", "import/assets", {
      source,
      asset: { id: asset.id, fileName: asset.fileName, alt: { en: "Cover", fr: "ignored" } },
      storageId,
    });
    expect(committed).toMatchObject({ status: 200, body: { duplicate: false } });
    const again = await call("POST", "import/assets/lookup", {
      source,
      assets: [{ id: asset.id }],
    });
    expect(again.body).toEqual({ [asset.id]: committed.body.assetId });

    const run = async (pass: "create" | "link") =>
      (await call("POST", "import/entries", { source, pass, entries: exported.entries })).body;
    const created = await run("create");
    expect(created.map((result: { status: string }) => result.status)).toEqual([
      "created",
      "created",
      "created",
    ]);
    const linked = await run("link");
    expect(linked.map((result: { status: string }) => result.status)).toEqual([
      "linked",
      "linked",
      "skipped",
    ]);

    const newId = (oldId: string) =>
      created.find((result: { id: string }) => result.id === oldId).entryId as Id<"entries">;
    const newPost = newId(postId);
    const newAuthor = newId(authorId);
    const published = await owner.query(api.entries.get, {
      entryId: newPost,
      stage: "PUBLISHED",
      locale: "en",
    });
    expect(published?.data).toMatchObject({
      title: "Engines",
      slug: "engines",
      author: newAuthor,
      cover: committed.body.assetId,
      content: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "By" }] },
          { type: "embed", attrs: { entryId: newAuthor } },
        ],
      },
    });
    const draft = await owner.query(api.entries.get, {
      entryId: newPost,
      stage: "DRAFT",
      locale: "en",
    });
    expect(draft?.data).toMatchObject({ title: "Engines, revised", rating: 5 });
    // What was only drafted after publishing stays out of the published copy.
    expect(published?.data.rating ?? null).toBeNull();
    const asset2 = await owner.query(api.assets.get, { assetId: committed.body.assetId });
    expect(asset2?.alt).toEqual({ en: "Cover" });

    // Running the import again changes nothing.
    expect((await run("create")).map((result: { status: string }) => result.status)).toEqual([
      "skipped",
      "skipped",
      "skipped",
    ]);
    expect((await run("link")).map((result: { status: string }) => result.status)).toEqual([
      "skipped",
      "skipped",
      "skipped",
    ]);
    const posts = await owner.query(api.entries.list, {
      environmentId: copyEnvironment._id,
      modelApiId: "Post",
      stage: "DRAFT",
      locale: "en",
      paginationOpts: { cursor: null, numItems: 10 },
    });
    expect(posts.page).toHaveLength(2);
  });

  it("reports entries that fail and goes on with the rest", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setupProject(t);
    await changeSchema(owner, environmentId, [{ op: "createModel", model: postModel }]);
    const call = client(t, await token(owner, environmentId, ALL));
    const entries: BundleEntry[] = [
      {
        id: "a",
        model: "Post",
        documents: { DRAFT: { "*": { rating: "five" }, en: { title: "Bad" } } },
      },
      { id: "b", model: "Nope", documents: { DRAFT: { "*": {} } } },
      {
        id: "c",
        model: "Post",
        documents: { DRAFT: { "*": {}, en: { title: "Good" }, xx: { title: "Skipped locale" } } },
      },
      // Published without its required title: created as a draft, refused when linking.
      { id: "d", model: "Post", documents: { DRAFT: { "*": {} }, PUBLISHED: { "*": {} } } },
    ];
    const created = (
      await call("POST", "import/entries", { source: "test", pass: "create", entries })
    ).body;
    expect(
      created.map((result: { status: string; error?: string }) => [result.status, result.error]),
    ).toEqual([
      ["failed", "VALIDATION_FAILED: rating: rating must be an integer"],
      ["failed", 'NOT_FOUND: There\'s no model "Nope"'],
      ["created", undefined],
      ["created", undefined],
    ]);
    const linked = (await call("POST", "import/entries", { source: "test", pass: "link", entries }))
      .body;
    expect(linked.map((result: { status: string }) => result.status)).toEqual([
      "failed",
      "failed",
      "skipped",
      "failed",
    ]);
    expect(linked[3].error).toBe("VALIDATION_FAILED: title: title is required");
  });

  it("needs a token that may write content", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setupProject(t);
    const reader = client(t, await token(owner, environmentId, ["content:read"]));
    const response = await reader("POST", "import/entries", {
      source: "x",
      pass: "create",
      entries: [],
    });
    expect(response).toMatchObject({
      status: 403,
      body: {
        error: {
          code: "FORBIDDEN",
          message: "This token can't do this: give it content:create, content:update",
        },
      },
    });
    expect((await reader("POST", "import/entries", { source: "x" })).status).toBe(400);
    expect((await client(t, "tsr_nope")("GET", "export")).status).toBe(401);
  });
});
