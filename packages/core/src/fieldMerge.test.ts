import { describe, expect, it } from "vitest";
import { fieldPatch, mergeRemoteFields } from "./fieldMerge";

const notEditing = () => false;

describe("fieldPatch", () => {
  it("sends only the fields changed since the base", () => {
    const base = { title: "Hello", rating: 3, tags: ["a"] };
    expect(fieldPatch(base, { title: "Hello", rating: 4, tags: ["a"] })).toEqual({ rating: 4 });
    expect(fieldPatch(base, { ...base })).toEqual({});
  });
});

describe("mergeRemoteFields", () => {
  it("merges two people's edits to different fields", () => {
    const base = { title: "Hello", rating: 3 };
    // I changed the title; someone else saved a new rating.
    const local = { title: "Hello world", rating: 3 };
    const remote = { title: "Hello", rating: 5 };
    const merge = mergeRemoteFields({ base, local, remote, editing: notEditing });
    expect(merge).toEqual({ apply: { rating: 5 }, conflicts: [], base: remote });
    // My next save sends only my field, so theirs survives.
    expect(fieldPatch(merge.base, { ...local, ...merge.apply })).toEqual({ title: "Hello world" });
  });

  it("keeps the local value of a field both changed: last write wins", () => {
    const merge = mergeRemoteFields({
      base: { title: "Hello" },
      local: { title: "Mine" },
      remote: { title: "Theirs" },
      editing: notEditing,
    });
    expect(merge).toEqual({ apply: {}, conflicts: ["title"], base: { title: "Theirs" } });
    // The local value still differs from the new base, so it's saved over theirs.
    expect(fieldPatch(merge.base, { title: "Mine" })).toEqual({ title: "Mine" });
  });

  it("isn't a conflict when both made the same change", () => {
    const merge = mergeRemoteFields({
      base: { title: "Hello" },
      local: { title: "Same" },
      remote: { title: "Same" },
      editing: notEditing,
    });
    expect(merge).toEqual({ apply: {}, conflicts: [], base: { title: "Same" } });
  });

  it("defers a remote change to the field the user is in until they leave it", () => {
    const args = { base: { body: "a" }, local: { body: "a" }, remote: { body: "b" } };
    const inField = mergeRemoteFields({ ...args, editing: (key) => key === "body" });
    expect(inField).toEqual({ apply: {}, conflicts: [], base: { body: "a" } });
    const left = mergeRemoteFields({ ...args, base: inField.base, editing: notEditing });
    expect(left.apply).toEqual({ body: "b" });
  });

  it("ignores the echo of the client's own save and compares values deeply", () => {
    const merge = mergeRemoteFields({
      base: { seo: { title: "x", tags: [1, 2] } },
      local: { seo: { title: "x", tags: [1, 2, 3] } },
      remote: { seo: { tags: [1, 2], title: "x" } },
      editing: notEditing,
    });
    expect(merge).toEqual({
      apply: {},
      conflicts: [],
      base: { seo: { title: "x", tags: [1, 2] } },
    });
  });

  it("applies fields the server cleared or newly holds", () => {
    const merge = mergeRemoteFields({
      base: { title: "Hello", rating: 3 },
      local: { title: "Hello", rating: 3 },
      remote: { title: "Hello", slug: "hello" },
      editing: notEditing,
    });
    expect(merge.apply).toEqual({ rating: undefined, slug: "hello" });
  });

  it("doesn't take a draft read around its own save for someone else's change", () => {
    const args = { base: { minutes: 20 }, local: { minutes: 9 }, editing: notEditing };
    const pending = { minutes: 9 };
    // Read before the save landed: the old value.
    expect(mergeRemoteFields({ ...args, remote: { minutes: 20 }, pending })).toEqual({
      apply: {},
      conflicts: [],
      base: { minutes: 20 },
    });
    // Read after it: the saved value is now the base.
    expect(mergeRemoteFields({ ...args, remote: { minutes: 9 }, pending })).toEqual({
      apply: {},
      conflicts: [],
      base: { minutes: 9 },
    });
  });
});
