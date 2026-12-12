import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type Backend,
  changeSchema,
  errorCode,
  newBackend,
  postModel,
  type SessionClient,
  setupProject,
  signUp,
} from "../test/setup";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

afterEach(() => {
  vi.useRealTimers();
});

async function setup(t: Backend) {
  const project = await setupProject(t);
  await changeSchema(project.owner, project.environmentId, [
    { op: "createModel", model: postModel },
  ]);
  return project;
}

/** Joins the project with a system role. */
async function member(t: Backend, projectId: Id<"projects">, username: string, roleKey: string) {
  const client = await signUp(t, username);
  await client.mutation(api.instance.ensureMember, {});
  await t.run(async (ctx) => {
    const role = await ctx.db
      .query("roles")
      .withIndex("by_project_key", (q) => q.eq("projectId", projectId).eq("key", roleKey))
      .unique();
    if (!role) throw new Error(`no ${roleKey} role`);
    await ctx.db.insert("projectMembers", { projectId, userId: client.userId, roleId: role._id });
  });
  return client;
}

/** Runs a GraphQL query with a token, the way `@tessera-cms/client` does. */
async function read(client: Backend | SessionClient, token: string, query: string) {
  return JSON.parse(await client.query(api.graphql.live, { token, query }));
}

describe("preview URLs", () => {
  it("checks templates against the model and requires settings access", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId } = await setup(t);
    const urlArgs = { environmentId, modelId: postModel.id, name: "Website" };

    await owner.mutation(api.previews.createUrl, {
      ...urlArgs,
      template: "https://example.com/blog/{slug}?preview={token}",
    });
    expect(await owner.query(api.previews.listUrls, { environmentId })).toMatchObject([
      {
        modelId: postModel.id,
        name: "Website",
        template: "https://example.com/blog/{slug}?preview={token}",
      },
    ]);

    await expect(
      owner.mutation(api.previews.createUrl, { ...urlArgs, template: "https://x.dev/{nope}" }),
    ).rejects.toMatchObject({
      data: { code: "VALIDATION_FAILED", details: { field: "template" } },
    });

    const editor = await member(t, projectId, "editor", "editor");
    expect(
      await errorCode(
        editor.mutation(api.previews.createUrl, { ...urlArgs, template: "https://x.dev/{slug}" }),
      ),
    ).toBe("FORBIDDEN");
  });
});

describe("preview tokens", () => {
  it("read drafts by default and stay out of the API token list", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId } = await setup(t);
    await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "Work in progress" },
    });

    const { token } = await owner.mutation(api.previews.startSession, { environmentId });
    expect(await read(t, token, "{ posts { title stage } }")).toEqual({
      data: { posts: [{ title: "Work in progress", stage: "DRAFT" }] },
    });
    expect(await read(t, token, "{ posts(stage: PUBLISHED) { title } }")).toEqual({
      data: { posts: [] },
    });
    expect(await owner.query(api.apiTokens.list, { projectId })).toEqual([]);
  });

  it("share links that expire, can be revoked by their creator, and are purged", async () => {
    vi.useFakeTimers();
    const t = newBackend();
    const { owner, projectId, environmentId } = await setup(t);
    const editor = await member(t, projectId, "editor", "editor");
    const other = await member(t, projectId, "other", "editor");

    expect(
      await errorCode(
        editor.mutation(api.previews.shareLink, {
          environmentId,
          name: "Review",
          expiresInHours: 200,
        }),
      ),
    ).toBe("VALIDATION_FAILED");
    const link = await editor.mutation(api.previews.shareLink, {
      environmentId,
      name: "Review",
      expiresInHours: 1,
    });
    expect(await read(t, link.token, "{ posts { title } }")).toEqual({ data: { posts: [] } });
    expect(await other.query(api.previews.listLinks, { environmentId })).toMatchObject([
      { name: "Review", createdByMe: false },
    ]);
    expect(
      await errorCode(other.mutation(api.previews.revokeLink, { tokenId: link.tokenId })),
    ).toBe("FORBIDDEN");

    const second = await editor.mutation(api.previews.shareLink, {
      environmentId,
      name: "Second",
      expiresInHours: 1,
    });
    await owner.mutation(api.previews.revokeLink, { tokenId: second.tokenId });
    expect(await read(t, second.token, "{ posts { title } }")).toMatchObject({
      errors: [{ extensions: { code: "UNAUTHENTICATED" } }],
    });

    vi.advanceTimersByTime(2 * 60 * 60 * 1000);
    expect(await read(t, link.token, "{ posts { title } }")).toMatchObject({
      errors: [{ extensions: { code: "UNAUTHENTICATED" } }],
    });
    expect(await editor.query(api.previews.listLinks, { environmentId })).toEqual([]);
    await t.mutation(internal.previews.purgeExpired, {});
    expect(await t.run((ctx) => ctx.db.query("apiTokens").collect())).toEqual([]);
  });
});
