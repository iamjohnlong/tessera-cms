import { describe, expect, it } from "vitest";
import { blogSnapshot, postModel } from "./__fixtures__/blog";
import { describeValue, diffEntryData, diffWords } from "./entryDiff";

const doc = (...blocks: unknown[]) => ({ type: "doc", content: blocks });
const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const fieldOf = (apiId: string) => {
  const found = postModel.fields.find((field) => field.apiId === apiId);
  if (!found) throw new Error(apiId);
  return found;
};

describe("diffWords", () => {
  it("marks only the words that changed", () => {
    expect(diffWords("The quick brown fox", "The slow brown fox jumps")).toEqual([
      { op: "equal", text: "The " },
      { op: "delete", text: "quick" },
      { op: "insert", text: "slow" },
      { op: "equal", text: " brown fox" },
      { op: "insert", text: " jumps" },
    ]);
  });

  it("joins the segments back into either side", () => {
    const before = "one two three four five";
    const after = "zero one three five six";
    const segments = diffWords(before, after);
    const side = (skip: string) =>
      segments
        .filter((segment) => segment.op !== skip)
        .map((segment) => segment.text)
        .join("");
    expect(side("insert")).toBe(before);
    expect(side("delete")).toBe(after);
  });
});

describe("diffEntryData", () => {
  it("lists only changed fields, in model order, with what kind of change", () => {
    const changes = diffEntryData(
      postModel,
      blogSnapshot,
      { title: "Hello world", slug: "hello", rating: 3, tags: [] },
      { title: "Hello there world", slug: "hello", rating: null, publishedOn: "2026-12-08" },
    );
    expect(changes.map((change) => [change.apiId, change.change])).toEqual([
      ["title", "changed"],
      ["publishedOn", "added"],
      ["rating", "removed"],
    ]);
    expect(changes[0]?.detail).toEqual({
      kind: "text",
      segments: [
        { op: "equal", text: "Hello " },
        { op: "insert", text: "there " },
        { op: "equal", text: "world" },
      ],
    });
    expect(changes[2]?.detail).toEqual({ kind: "value", before: "3", after: "Empty" });
  });

  it("treats empty values as the same", () => {
    expect(diffEntryData(postModel, blogSnapshot, { tags: [], title: "" }, { tags: null })).toEqual(
      [],
    );
  });

  it("gives list items added and removed, and notices reordering", () => {
    const [tags] = diffEntryData(
      postModel,
      blogSnapshot,
      { tags: ["a", "b", "c"] },
      { tags: ["c", "a", "d"] },
    );
    expect(tags?.detail).toEqual({ kind: "items", added: ["d"], removed: ["b"], reordered: true });
    const [same] = diffEntryData(
      postModel,
      blogSnapshot,
      { tags: ["a", "a"] },
      { tags: ["a", "a", "a"] },
    );
    expect(same?.detail).toEqual({ kind: "items", added: ["a"], removed: [], reordered: false });
  });

  it("summarizes a reference change as the entries swapped", () => {
    const [author] = diffEntryData(postModel, blogSnapshot, { author: "e1" }, { author: "e2" });
    expect(author?.detail).toEqual({
      kind: "items",
      added: ["e2"],
      removed: ["e1"],
      reordered: false,
    });
  });

  it("compares rich text as text plus notes on structure", () => {
    const [body] = diffEntryData(
      postModel,
      blogSnapshot,
      { body: doc(paragraph("Intro text")) },
      {
        body: doc(
          { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Title" }] },
          paragraph("Intro text"),
          { type: "embed", attrs: { entryId: "e1" } },
        ),
      },
    );
    expect(body?.detail).toEqual({
      kind: "richText",
      segments: [
        { op: "insert", text: "Title\n\n" },
        { op: "equal", text: "Intro text" },
      ],
      notes: ["Added 1 heading", "Added 1 embedded entry"],
    });
    const [formatting] = diffEntryData(
      postModel,
      blogSnapshot,
      { body: doc(paragraph("Bold")) },
      {
        body: doc({
          type: "paragraph",
          content: [{ type: "text", text: "Bold", marks: [{ type: "bold" }] }],
        }),
      },
    );
    expect(formatting?.detail).toEqual({
      kind: "richText",
      segments: [{ op: "equal", text: "Bold" }],
      notes: ["Formatting changed"],
    });
  });

  it("describes what changed inside a component", () => {
    const [seo] = diffEntryData(
      postModel,
      blogSnapshot,
      { seo: { component: "Seo", data: { metaTitle: "Old", metaDescription: "Same" } } },
      { seo: { component: "Seo", data: { metaTitle: "New", metaDescription: "Same" } } },
    );
    expect(seo?.detail).toEqual({ kind: "component", notes: ["SEO: metaTitle changed"] });
    const [added] = diffEntryData(
      postModel,
      blogSnapshot,
      {},
      { seo: { component: "Seo", data: { metaTitle: "New" } } },
    );
    expect(added?.change).toBe("added");
    expect(added?.detail).toEqual({ kind: "component", notes: ["Added SEO"] });
  });
});

describe("describeValue", () => {
  it("reads enums by display name, booleans and lists in words", () => {
    expect(describeValue(fieldOf("category"), blogSnapshot, "guide")).toBe("Guide");
    expect(describeValue(fieldOf("tags"), blogSnapshot, ["a", "b"])).toBe("a, b");
    expect(describeValue(fieldOf("rating"), blogSnapshot, null)).toBe("Empty");
    expect(describeValue({ ...fieldOf("rating"), type: "boolean" }, blogSnapshot, false)).toBe(
      "No",
    );
  });
});
