import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addMember,
  type Backend,
  changeSchema,
  errorCode,
  field,
  newBackend,
  postModel,
  setupProject,
} from "../test/setup";
import { api, internal } from "./_generated/api";

/** Posts that reference authors, and a token that reads drafts and published content. */
async function setup(t: Backend) {
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(owner, environmentId, [
    {
      op: "createModel",
      model: {
        id: "mdl_author",
        apiId: "Author",
        pluralApiId: "Authors",
        displayName: "Author",
        kind: "model",
        titleFieldId: "fld_name",
        fields: [field({ id: "fld_name", apiId: "name", type: "string", searchable: true })],
      },
    },
    { op: "createModel", model: postModel },
    {
      op: "addField",
      modelId: postModel.id,
      field: field({
        id: "fld_author",
        apiId: "author",
        type: "reference",
        config: { allowedModelIds: ["mdl_author"] },
      }),
    },
  ]);
  const { token } = await owner.mutation(api.apiTokens.create, {
    environmentId,
    name: "Site",
    permissions: ["content:read"],
    stages: ["DRAFT", "PUBLISHED"],
  });
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const graphql = async (query: string) => {
    const response = await t.fetch("/graphql", {
      method: "POST",
      headers,
      body: JSON.stringify({ query }),
    });
    return await response.json();
  };
  const rest = async (path: string) => {
    const response = await t.fetch(`/rest/v1/${path}`, { headers });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
  const create = async (modelApiId: string, data: Record<string, unknown>, publish = true) => {
    const entryId = await owner.mutation(api.entries.create, { environmentId, modelApiId, data });
    if (publish) await owner.mutation(api.entries.publish, { entryId });
    return entryId;
  };
  const list = async (modelApiId: string, stage: string) =>
    (
      await owner.query(api.entries.list, {
        environmentId,
        modelApiId,
        stage,
        locale: "en",
        paginationOpts: { numItems: 10, cursor: null },
      })
    ).page.map((view) => view.id);
  return { ...project, graphql, rest, create, list };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("trash", () => {
  it("hides a deleted entry from every read, and restores it under the same id", async () => {
    const t = newBackend();
    const { owner, environmentId, graphql, rest, create, list } = await setup(t);
    const ada = await create("Author", { name: "Ada" });
    await create("Post", { title: "Hello", author: ada });

    await owner.mutation(api.entries.remove, { entryId: ada });
    expect(await list("Author", "PUBLISHED")).toEqual([]);
    expect(await list("Author", "DRAFT")).toEqual([]);
    expect(
      await owner.query(api.entries.search, {
        environmentId,
        modelApiId: "Author",
        stage: "DRAFT",
        locale: "en",
        text: "Ada",
      }),
    ).toEqual([]);
    expect(
      await owner.query(api.entries.get, { entryId: ada, stage: "DRAFT", locale: "en" }),
    ).toBeNull();
    expect(await graphql("{ authors { name } }")).toEqual({ data: { authors: [] } });
    expect(await graphql("{ posts { title author { name } } }")).toEqual({
      data: { posts: [{ title: "Hello", author: null }] },
    });
    expect((await rest("authors")).body.data).toEqual([]);
    expect((await rest(`authors/${ada}`)).status).toBe(404);
    // Nothing writes to it, and nothing new can reference it.
    expect(
      await errorCode(
        owner.mutation(api.entries.update, { entryId: ada, locale: "en", data: { name: "X" } }),
      ),
    ).toBe("NOT_FOUND");
    expect(
      await errorCode(
        owner.mutation(api.entries.create, {
          environmentId,
          modelApiId: "Post",
          data: { title: "Other", author: ada },
        }),
      ),
    ).toBe("VALIDATION_FAILED");

    const trash = await owner.query(api.trash.list, { environmentId });
    expect(trash.retentionDays).toBe(30);
    expect(trash.items).toMatchObject([
      {
        entryId: ada,
        modelApiId: "Author",
        title: "Ada",
        stages: ["PUBLISHED"],
        deletedBy: "owner",
      },
    ]);

    const restored = await owner.mutation(api.trash.restore, { entryId: ada, published: true });
    expect(restored).toEqual({ conflicts: [], droppedLocales: [], stages: ["DRAFT", "PUBLISHED"] });
    expect(await list("Author", "PUBLISHED")).toEqual([ada]);
    expect(await graphql("{ posts { title author { name } } }")).toEqual({
      data: { posts: [{ title: "Hello", author: { name: "Ada" } }] },
    });
    expect((await rest(`authors/${ada}`)).body.data.fields).toEqual({ name: "Ada" });
    expect((await owner.query(api.trash.list, { environmentId })).items).toEqual([]);
    // Versions stayed, and publishing goes on from the old revision.
    expect(await owner.query(api.entries.versions, { entryId: ada })).toHaveLength(2);
    await owner.mutation(api.entries.update, {
      entryId: ada,
      locale: "en",
      data: { name: "Ada L" },
    });
    expect(await owner.mutation(api.entries.publish, { entryId: ada })).toEqual({ revision: 2 });
  });

  it("frees unique values, and restores as draft only when one was taken meanwhile", async () => {
    const t = newBackend();
    const { owner, create, list } = await setup(t);
    const first = await create("Post", { title: "Hello" });
    await owner.mutation(api.entries.remove, { entryId: first });
    // The trashed entry's slug no longer blocks publishing.
    const second = await create("Post", { title: "Hello" });
    expect(await list("Post", "PUBLISHED")).toEqual([second]);

    expect(
      await errorCode(owner.mutation(api.trash.restore, { entryId: first, published: true })),
    ).toBe("UNIQUE_VIOLATION");
    expect(await owner.mutation(api.trash.restore, { entryId: first, published: false })).toEqual({
      conflicts: [{ field: "slug", value: "hello" }],
      droppedLocales: [],
      stages: ["DRAFT"],
    });
    expect(await list("Post", "DRAFT")).toContain(first);
    expect(await list("Post", "PUBLISHED")).toEqual([second]);
  });

  it("purges entries past the restore window, and deletes forever on request", async () => {
    vi.useFakeTimers();
    const t = newBackend();
    const { owner, projectId, environmentId, create } = await setup(t);
    const old = await create("Author", { name: "Old" });
    const recent = await create("Author", { name: "Recent" }, false);
    await owner.mutation(api.entries.remove, { entryId: old });
    vi.advanceTimersByTime(20 * 24 * 60 * 60 * 1000);
    await owner.mutation(api.entries.remove, { entryId: recent });

    vi.advanceTimersByTime(9 * 24 * 60 * 60 * 1000);
    await t.mutation(internal.trash.purgeExpired, {});
    expect((await owner.query(api.trash.list, { environmentId })).items).toHaveLength(2);

    vi.advanceTimersByTime(2 * 24 * 60 * 60 * 1000);
    await t.mutation(internal.trash.purgeExpired, {});
    const left = await owner.query(api.trash.list, { environmentId });
    expect(left.items.map((item) => item.entryId)).toEqual([recent]);
    const gone = await t.run(async (ctx) => ({
      entry: await ctx.db.get(old),
      versions: await ctx.db
        .query("entryVersions")
        .withIndex("by_entry_revision", (q) => q.eq("entryId", old))
        .collect(),
      documents: await ctx.db
        .query("trashedDocuments")
        .withIndex("by_entry", (q) => q.eq("entryId", old))
        .collect(),
    }));
    expect(gone).toEqual({ entry: null, versions: [], documents: [] });

    const viewer = await addMember(t, projectId, "viewer", "viewer");
    expect(await errorCode(viewer.mutation(api.trash.purge, { entryId: recent }))).toBe(
      "FORBIDDEN",
    );
    expect(
      await errorCode(viewer.mutation(api.trash.restore, { entryId: recent, published: false })),
    ).toBe("FORBIDDEN");
    await owner.mutation(api.trash.purge, { entryId: recent });
    expect((await owner.query(api.trash.list, { environmentId })).items).toEqual([]);
    expect(
      await errorCode(owner.mutation(api.trash.restore, { entryId: recent, published: false })),
    ).toBe("NOT_FOUND");
  });

  it("is what bulk delete does too", async () => {
    const t = newBackend();
    const { owner, environmentId, create } = await setup(t);
    const ada = await create("Author", { name: "Ada" });
    await owner.mutation(api.entries.bulk, { entryIds: [ada], action: { type: "delete" } });
    expect((await owner.query(api.trash.list, { environmentId })).items).toHaveLength(1);
  });
});
