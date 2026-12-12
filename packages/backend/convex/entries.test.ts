import type { ModelDef } from "@tessera-cms/core";
import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import {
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

const settingsModel: ModelDef = {
  id: "mdl_settings",
  apiId: "Settings",
  pluralApiId: "SettingsEntries",
  displayName: "Settings",
  kind: "singleton",
  fields: [field({ id: "fld_site_name", apiId: "siteName", type: "string" })],
};

async function setupBlog(t: Backend) {
  const project = await setupProject(t);
  await changeSchema(project.owner, project.environmentId, [
    { op: "createModel", model: postModel },
    { op: "createModel", model: settingsModel },
  ]);
  const createPost = (data: Record<string, unknown>, locale?: string) =>
    project.owner.mutation(api.entries.create, {
      environmentId: project.environmentId,
      modelApiId: "Post",
      data,
      ...(locale ? { locale } : {}),
    });
  const listPosts = (stage: string, where?: { field: string; op: "eq"; value: string }) =>
    project.owner.query(api.entries.list, {
      environmentId: project.environmentId,
      modelApiId: "Post",
      stage,
      locale: "en",
      paginationOpts: { numItems: 25, cursor: null },
      ...(where ? { where } : {}),
    });
  return { ...project, createPost, listPosts };
}

async function addGerman(owner: SessionClient, environmentId: Id<"environments">) {
  await owner.mutation(api.environments.updateLocales, {
    environmentId,
    defaultLocale: "en",
    locales: [
      { code: "en", displayName: "English", fallbacks: [] },
      { code: "de", displayName: "German", fallbacks: ["en"] },
    ],
  });
}

describe("entries", () => {
  it("creates a draft that is readable by apiId and absent from PUBLISHED", async () => {
    const t = newBackend();
    const { owner, createPost } = await setupBlog(t);
    const entryId = await createPost({ title: "Hello World", rating: 4 });
    const draft = await owner.query(api.entries.get, { entryId, stage: "DRAFT", locale: "en" });
    expect(draft).toMatchObject({
      modelApiId: "Post",
      localizations: ["en"],
      documentInStages: ["DRAFT"],
      // The slug is generated from the title.
      data: { title: "Hello World", slug: "hello-world", rating: 4 },
    });
    expect(
      await owner.query(api.entries.get, { entryId, stage: "PUBLISHED", locale: "en" }),
    ).toBeNull();
  });

  it("falls back to the en title when the de document has none", async () => {
    const t = newBackend();
    const { owner, environmentId, createPost } = await setupBlog(t);
    await addGerman(owner, environmentId);
    const entryId = await createPost({ title: "Hello", slug: "hello" });
    await owner.mutation(api.entries.update, { entryId, locale: "de", data: { body: "Hallo" } });
    const german = await owner.query(api.entries.get, { entryId, stage: "DRAFT", locale: "de" });
    expect(german?.data).toMatchObject({ title: "Hello", body: "Hallo" });
    expect(german?.localizations.sort()).toEqual(["de", "en"]);
  });

  it("refuses to publish an entry missing a required field", async () => {
    const t = newBackend();
    const { owner, createPost } = await setupBlog(t);
    const entryId = await createPost({ slug: "no-title" });
    const error = await owner.mutation(api.entries.publish, { entryId }).catch((e: unknown) => e);
    expect(error instanceof ConvexError ? error.data : error).toMatchObject({
      code: "VALIDATION_FAILED",
      details: { locale: "en", errors: [{ path: "title", code: "required" }] },
    });
  });

  it("enforces unique slugs per stage on publish and filters by slug", async () => {
    const t = newBackend();
    const { owner, createPost, listPosts } = await setupBlog(t);
    const first = await createPost({ title: "One", slug: "same" });
    const second = await createPost({ title: "Two", slug: "same" });
    await owner.mutation(api.entries.publish, { entryId: first });
    const taken = await owner.mutation(api.entries.publish, { entryId: second }).catch((e) => e);
    expect(taken instanceof ConvexError ? taken.data : taken).toMatchObject({
      code: "VALIDATION_FAILED",
      details: { errors: [{ path: "slug", code: "unique" }] },
    });

    const filtered = await listPosts("PUBLISHED", { field: "slug", op: "eq", value: "same" });
    expect(filtered.page.map((item) => item.id)).toEqual([first]);
    expect(await errorCode(listPosts("PUBLISHED", { field: "body", op: "eq", value: "x" }))).toBe(
      "VALIDATION_FAILED",
    );

    await owner.mutation(api.entries.unpublish, { entryId: first });
    expect((await listPosts("PUBLISHED")).page).toEqual([]);
  });

  it("records one version per published document", async () => {
    const t = newBackend();
    const { owner, createPost } = await setupBlog(t);
    const entryId = await createPost({ title: "Hello" });
    await owner.mutation(api.entries.publish, { entryId });
    const versions = await owner.query(api.entries.versions, { entryId });
    expect(versions.map((version) => [version.revision, version.locale]).sort()).toEqual([
      [1, "*"],
      [1, "en"],
    ]);
  });

  it("allows only one entry for a singleton", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setupBlog(t);
    const create = () =>
      owner.mutation(api.entries.create, {
        environmentId,
        modelApiId: "Settings",
        data: { siteName: "Demo" },
      });
    await create();
    expect(await errorCode(create())).toBe("SINGLETON_EXISTS");
  });

  it("refuses to remove a locale that still has content", async () => {
    const t = newBackend();
    const { owner, environmentId, createPost } = await setupBlog(t);
    await addGerman(owner, environmentId);
    await createPost({ title: "Hallo" }, "de");
    expect(
      await errorCode(
        owner.mutation(api.environments.updateLocales, {
          environmentId,
          defaultLocale: "en",
          locales: [{ code: "en", displayName: "English", fallbacks: [] }],
        }),
      ),
    ).toBe("LOCALE_IN_USE");
  });

  it("forbids viewers from creating entries", async () => {
    const t = newBackend();
    const { projectId, environmentId } = await setupBlog(t);
    const viewer = await signUp(t, "viewer");
    await viewer.mutation(api.instance.ensureMember, {});
    await t.run(async (ctx) => {
      const role = await ctx.db
        .query("roles")
        .withIndex("by_project_key", (q) => q.eq("projectId", projectId).eq("key", "viewer"))
        .unique();
      if (!role) throw new Error("no viewer role");
      await ctx.db.insert("projectMembers", { projectId, userId: viewer.userId, roleId: role._id });
    });
    expect(
      await errorCode(
        viewer.mutation(api.entries.create, {
          environmentId,
          modelApiId: "Post",
          data: { title: "x" },
        }),
      ),
    ).toBe("FORBIDDEN");
  });
});
