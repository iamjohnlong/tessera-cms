import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addMember, changeSchema, newBackend, postModel, setupProject } from "../test/setup";
import { api } from "./_generated/api";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const MINUTE = 60 * 1000;

describe("draft history", () => {
  it("keeps one snapshot per author per 5 minutes, holding their latest save", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId } = await setupProject(t);
    await changeSchema(owner, environmentId, [{ op: "createModel", model: postModel }]);
    const editor = await addMember(t, projectId, "editor", "editor");
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "One" },
    });
    const save = (client: typeof owner, title: string) =>
      client.mutation(api.entries.update, { entryId, locale: "en", data: { title } });

    vi.advanceTimersByTime(MINUTE);
    await save(owner, "Two");
    vi.advanceTimersByTime(3 * MINUTE);
    await save(owner, "Three");
    await save(editor, "Four");
    vi.advanceTimersByTime(2 * MINUTE);
    await save(owner, "Five");

    const history = await owner.query(api.entries.draftHistory, { entryId });
    expect(history.map((row) => row.author)).toEqual(["owner", "editor", "owner"]);
    const titles = await t.run(async (ctx) => {
      const rows = await ctx.db
        .query("draftHistory")
        .withIndex("by_entry", (q) => q.eq("entryId", entryId))
        .order("desc")
        .collect();
      return rows.map((row) => row.data.fld_title);
    });
    expect(titles).toEqual(["Five", "Four", "Three"]);

    // Deleting moves the entry to the trash; its history goes when it's purged.
    await owner.mutation(api.entries.remove, { entryId });
    await owner.mutation(api.trash.purge, { entryId });
    const left = await t.run((ctx) => ctx.db.query("draftHistory").collect());
    expect(left).toEqual([]);
  });
});

describe("favorites", () => {
  it("are per member, toggle, and go with the entry", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId } = await setupProject(t);
    await changeSchema(owner, environmentId, [{ op: "createModel", model: postModel }]);
    const viewer = await addMember(t, projectId, "viewer", "viewer");
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "Starred" },
    });
    expect(await viewer.mutation(api.favorites.toggle, { entryId })).toBe(true);
    expect(await viewer.query(api.favorites.list, { environmentId })).toEqual([entryId]);
    expect(await owner.query(api.favorites.list, { environmentId })).toEqual([]);
    expect(await viewer.mutation(api.favorites.toggle, { entryId })).toBe(false);
    expect(await viewer.query(api.favorites.list, { environmentId })).toEqual([]);

    await viewer.mutation(api.favorites.toggle, { entryId });
    await owner.mutation(api.entries.remove, { entryId });
    expect(await viewer.query(api.favorites.list, { environmentId })).toEqual([]);
  });
});
