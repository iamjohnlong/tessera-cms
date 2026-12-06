import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addMember,
  changeSchema,
  errorCode,
  newBackend,
  postModel,
  setupProject,
} from "../test/setup";
import { api } from "./_generated/api";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("dashboard", () => {
  it("counts entries by status and lists the latest edits with their editor", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setupProject(t);
    await changeSchema(owner, environmentId, [{ op: "createModel", model: postModel }]);
    const create = (title: string) =>
      owner.mutation(api.entries.create, { environmentId, modelApiId: "Post", data: { title } });

    const draftId = await create("Only a draft");
    vi.advanceTimersByTime(1000);
    const liveId = await create("Live");
    vi.advanceTimersByTime(1000);
    const changedId = await create("Changed since");
    await owner.mutation(api.entries.publish, { entryId: liveId });
    await owner.mutation(api.entries.publish, { entryId: changedId });
    vi.advanceTimersByTime(1000);
    await owner.mutation(api.entries.update, {
      entryId: changedId,
      locale: "en",
      data: { title: "Changed since publishing" },
    });

    const overview = await owner.query(api.dashboard.overview, { environmentId });
    expect(overview.models).toEqual([
      {
        apiId: "Post",
        displayName: "Post",
        kind: "model",
        total: 3,
        published: 1,
        changed: 1,
        draft: 1,
      },
    ]);
    expect(overview.recent.map((entry) => [entry.id, entry.title])).toEqual([
      [changedId, "Changed since publishing"],
      [liveId, "Live"],
      [draftId, "Only a draft"],
    ]);
    expect(overview.recent[0]).toMatchObject({ modelName: "Post", editor: "owner" });
    expect(overview).toMatchObject({ assets: 0, members: 1, proposals: 0, tokens: 0 });
  });

  it("hides schema and token counts from roles that can't manage them", async () => {
    const t = newBackend();
    const { projectId, environmentId } = await setupProject(t);
    const viewer = await addMember(t, projectId, "viewer", "viewer");
    const overview = await viewer.query(api.dashboard.overview, { environmentId });
    expect(overview).toMatchObject({ proposals: null, tokens: null, members: 2 });
  });

  it("describes the projects a member can open, and only those", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId } = await setupProject(t);
    await owner.mutation(api.projects.create, { name: "Other", slug: "other" });
    await changeSchema(owner, environmentId, [{ op: "createModel", model: postModel }]);
    await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "Hello" },
    });
    const editor = await addMember(t, projectId, "editor", "editor");

    expect(await editor.query(api.dashboard.projectCards, {})).toEqual([
      {
        slug: "demo",
        environments: 1,
        locales: 1,
        models: 1,
        entries: 1,
        members: 2,
        updatedAt: expect.any(Number),
      },
    ]);
    expect((await owner.query(api.dashboard.projectCards, {})).map((card) => card.slug)).toEqual([
      "demo",
      "other",
    ]);
    const outsider = await addMember(t, projectId, "outsider", "viewer");
    await t.run(async (ctx) => {
      const membership = await ctx.db
        .query("projectMembers")
        .withIndex("by_project_user", (q) =>
          q.eq("projectId", projectId).eq("userId", outsider.userId),
        )
        .unique();
      if (membership) await ctx.db.delete(membership._id);
    });
    expect(await errorCode(outsider.query(api.dashboard.overview, { environmentId }))).toBe(
      "NOT_FOUND",
    );
  });
});
