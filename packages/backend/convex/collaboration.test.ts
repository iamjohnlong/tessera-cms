import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addMember,
  changeSchema,
  errorCode,
  newBackend,
  postModel,
  setupProject,
  signUp,
} from "../test/setup";
import { api } from "./_generated/api";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

async function setup() {
  const t = newBackend();
  const project = await setupProject(t);
  const { owner, projectId, environmentId } = project;
  await changeSchema(owner, environmentId, [{ op: "createModel", model: postModel }]);
  const editor = await addMember(t, projectId, "editor", "editor");
  const stranger = await signUp(t, "stranger");
  await stranger.mutation(api.instance.ensureMember, {});
  const entryId = await owner.mutation(api.entries.create, {
    environmentId,
    modelApiId: "Post",
    data: { title: "Hello" },
  });
  return { t, ...project, editor, stranger, entryId };
}

describe("comments", () => {
  it("thread on fields, notify mentioned members and repliers, and resolve", async () => {
    const { owner, editor, stranger, entryId } = await setup();
    const threadId = await owner.mutation(api.comments.add, {
      entryId,
      field: "title",
      body: "@editor can you shorten this? cc @stranger",
    });
    // Only project members can be mentioned.
    expect(await stranger.query(api.notifications.unreadCount, {})).toBe(0);
    expect(await editor.query(api.notifications.unreadCount, {})).toBe(1);
    expect(await editor.query(api.notifications.list, {})).toMatchObject([
      { kind: "mention", actor: "owner", projectSlug: "demo", modelApiId: "Post", entryId },
    ]);

    await owner.mutation(api.comments.resolve, { commentId: threadId, resolved: true });
    await editor.mutation(api.comments.add, { entryId, parentId: threadId, body: "Done." });
    expect(await owner.query(api.notifications.list, {})).toMatchObject([
      { kind: "reply", actor: "editor", excerpt: "Done." },
    ]);
    const [thread] = await owner.query(api.comments.list, { entryId });
    // Replying reopened the thread; the reply belongs to the thread's field.
    expect(thread).toMatchObject({
      field: "title",
      author: "owner",
      resolvedAt: null,
      replies: [{ body: "Done.", author: "editor" }],
    });
    expect(await owner.query(api.comments.mentionable, { entryId })).toEqual(["editor", "owner"]);

    await editor.mutation(api.notifications.markRead, {});
    expect(await editor.query(api.notifications.unreadCount, {})).toBe(0);

    expect(await errorCode(editor.mutation(api.comments.remove, { commentId: threadId }))).toBe(
      "FORBIDDEN",
    );
    expect(await errorCode(stranger.query(api.comments.list, { entryId }))).toBe("NOT_FOUND");
    await owner.mutation(api.comments.remove, { commentId: threadId });
    expect(await owner.query(api.comments.list, { entryId })).toEqual([]);
    expect(await owner.query(api.notifications.list, {})).toEqual([]);
  });

  it("go with their entry once it's purged from the trash", async () => {
    const { t, owner, entryId } = await setup();
    await owner.mutation(api.comments.add, { entryId, body: "@editor look" });
    await owner.mutation(api.entries.remove, { entryId });
    await owner.mutation(api.trash.purge, { entryId });
    const left = await t.run(async (ctx) => [
      ...(await ctx.db.query("comments").collect()),
      ...(await ctx.db.query("notifications").collect()),
    ]);
    expect(left).toEqual([]);
  });
});

describe("presence", () => {
  it("shows who else has an entry open, and where, until they leave or go quiet", async () => {
    const { owner, editor, entryId } = await setup();
    await owner.mutation(api.presence.heartbeat, { entryId, session: "a", field: "title" });
    vi.advanceTimersByTime(1000);
    // A second tab: the newest session shows.
    await owner.mutation(api.presence.heartbeat, { entryId, session: "b" });
    expect(await editor.query(api.presence.list, { entryId })).toEqual([
      { userId: owner.userId, username: "owner", field: null },
    ]);
    expect(await owner.query(api.presence.list, { entryId })).toEqual([]);

    await owner.mutation(api.presence.leave, { session: "b" });
    expect(await editor.query(api.presence.list, { entryId })).toMatchObject([{ field: "title" }]);
    vi.advanceTimersByTime(31_000);
    expect(await editor.query(api.presence.list, { entryId })).toEqual([]);
  });
});
