import { describe, expect, it } from "vitest";
import { field } from "./__fixtures__/blog";
import { mergeComponentEdits, mergeComponentValue } from "./componentMerge";
import type { ModelDef, SchemaSnapshot } from "./schemaTypes";

// Page.blocks: a list of Hero (heading, text, links: a nested list of Link) and Quote blocks;
// Page.hero: a single block.
const link: ModelDef = {
  id: "mdl_link",
  apiId: "Link",
  pluralApiId: "Links",
  displayName: "Link",
  kind: "component",
  fields: [field({ id: "fld_label", apiId: "label", type: "string" })],
};
const hero: ModelDef = {
  id: "mdl_hero",
  apiId: "Hero",
  pluralApiId: "Heroes",
  displayName: "Hero",
  kind: "component",
  fields: [
    field({ id: "fld_heading", apiId: "heading", type: "string", localized: true }),
    field({ id: "fld_text", apiId: "text", type: "string" }),
    field({
      id: "fld_links",
      apiId: "links",
      type: "component",
      list: true,
      config: { allowedComponentIds: ["mdl_link"] },
    }),
  ],
};
const quote: ModelDef = {
  id: "mdl_quote",
  apiId: "Quote",
  pluralApiId: "Quotes",
  displayName: "Quote",
  kind: "component",
  fields: [field({ id: "fld_quote", apiId: "quote", type: "string" })],
};
const page: ModelDef = {
  id: "mdl_page",
  apiId: "Page",
  pluralApiId: "Pages",
  displayName: "Page",
  kind: "model",
  fields: [
    field({ id: "fld_title", apiId: "title", type: "string" }),
    field({
      id: "fld_blocks",
      apiId: "blocks",
      type: "component",
      list: true,
      config: { allowedComponentIds: ["mdl_hero", "mdl_quote"] },
    }),
    field({
      id: "fld_hero",
      apiId: "hero",
      type: "component",
      config: { allowedComponentIds: ["mdl_hero"] },
    }),
  ],
};
const snapshot: SchemaSnapshot = { models: [page, hero, quote, link], enumerations: [] };
const blocks = page.fields[1] as (typeof page.fields)[number];
const single = page.fields[2] as (typeof page.fields)[number];

const heroItem = (id: string, data: Record<string, unknown> = {}) => ({
  id,
  component: "Hero",
  data: { heading: `${id} heading`, text: `${id} text`, ...data },
});
const quoteItem = (id: string, text = `${id} quote`) => ({
  id,
  component: "Quote",
  data: { quote: text },
});
const base = [heroItem("a"), heroItem("b"), quoteItem("c")];
const merge = (mine: unknown, theirs: unknown, from: unknown = base) =>
  mergeComponentValue({ snapshot, field: blocks, base: from, mine, theirs });
const ids = (value: unknown) => (value as { id: string }[]).map((item) => item.id);

describe("mergeComponentValue", () => {
  it("returns theirs when mine didn't change, and mine when theirs didn't", () => {
    const changed = [heroItem("a", { text: "new" }), heroItem("b"), quoteItem("c")];
    expect(merge(base, changed)).toEqual({ value: changed, conflicts: [] });
    expect(merge(changed, base)).toEqual({ value: changed, conflicts: [] });
  });

  it("keeps both sides' edits to different inner fields of the same block", () => {
    const mine = [heroItem("a", { heading: "Mine" }), heroItem("b"), quoteItem("c")];
    const theirs = [heroItem("a", { text: "Theirs" }), heroItem("b"), quoteItem("c")];
    expect(merge(mine, theirs)).toEqual({
      value: [heroItem("a", { heading: "Mine", text: "Theirs" }), heroItem("b"), quoteItem("c")],
      conflicts: [],
    });
  });

  it("lets the saver win the same inner field, reporting it", () => {
    const mine = [heroItem("a", { heading: "Mine" }), heroItem("b"), quoteItem("c")];
    const theirs = [
      heroItem("a", { heading: "Theirs" }),
      heroItem("b", { text: "T" }),
      quoteItem("c"),
    ];
    expect(merge(mine, theirs)).toEqual({
      value: [heroItem("a", { heading: "Mine" }), heroItem("b", { text: "T" }), quoteItem("c")],
      conflicts: ["blocks[id=a].heading"],
    });
  });

  it("isn't a conflict when both made the same change", () => {
    const both = [heroItem("a", { heading: "Same" }), heroItem("b"), quoteItem("c")];
    expect(merge(both, both).conflicts).toEqual([]);
  });

  it("applies the saver's reorder onto theirs' text edits", () => {
    const mine = [quoteItem("c"), heroItem("a"), heroItem("b")];
    const theirs = [heroItem("a"), heroItem("b", { text: "Edited" }), quoteItem("c", "Q")];
    expect(merge(mine, theirs)).toEqual({
      value: [quoteItem("c", "Q"), heroItem("a"), heroItem("b", { text: "Edited" })],
      conflicts: [],
    });
  });

  it("keeps theirs' reorder under the saver's text edits", () => {
    const mine = [heroItem("a", { text: "Edited" }), heroItem("b"), quoteItem("c")];
    const theirs = [heroItem("b"), quoteItem("c"), heroItem("a")];
    expect(merge(mine, theirs)).toEqual({
      value: [heroItem("b"), quoteItem("c"), heroItem("a", { text: "Edited" })],
      conflicts: [],
    });
  });

  it("applies moves of different items on both sides", () => {
    const from = ["a", "b", "c", "d", "e"].map((id) => quoteItem(id));
    // Mine moves e to the top; theirs moves a to the end.
    const mine = ["e", "a", "b", "c", "d"].map((id) => quoteItem(id));
    const theirs = ["b", "c", "d", "e", "a"].map((id) => quoteItem(id));
    const result = merge(mine, theirs, from);
    expect(ids(result.value)).toEqual(["e", "b", "c", "d", "a"]);
    expect(result.conflicts).toEqual([]);
  });

  it("puts an item both moved where the saver put it, reporting the order", () => {
    const from = ["a", "b", "c"].map((id) => quoteItem(id));
    const mine = ["b", "c", "a"].map((id) => quoteItem(id));
    const theirs = ["b", "a", "c"].map((id) => quoteItem(id));
    const result = merge(mine, theirs, from);
    expect(ids(result.value)).toEqual(["b", "c", "a"]);
    expect(result.conflicts).toEqual(["blocks"]);
  });

  it("isn't an order conflict when both moved an item to the same place", () => {
    const from = ["a", "b", "c"].map((id) => quoteItem(id));
    const moved = ["c", "a", "b"].map((id) => quoteItem(id));
    const theirs = ["c", "a", "b"].map((id) => quoteItem(id, id === "a" ? "edited" : undefined));
    const result = merge(moved, theirs, from);
    expect(ids(result.value)).toEqual(["c", "a", "b"]);
    expect(result.conflicts).toEqual([]);
  });

  it("keeps items added on both sides, the saver's after their predecessor", () => {
    const mine = [heroItem("a"), quoteItem("m"), heroItem("b"), quoteItem("c")];
    const theirs = [quoteItem("t"), heroItem("a"), heroItem("b"), quoteItem("c")];
    const result = merge(mine, theirs);
    expect(ids(result.value)).toEqual(["t", "a", "m", "b", "c"]);
    expect(result.conflicts).toEqual([]);
  });

  it("adds the saver's first item at the top", () => {
    const mine = [quoteItem("m"), ...base];
    const theirs = [heroItem("a"), heroItem("b"), quoteItem("c"), quoteItem("t")];
    expect(ids(merge(mine, theirs).value)).toEqual(["m", "a", "b", "c", "t"]);
  });

  it("keeps new items without an id where the saver put them", () => {
    const fresh = { component: "Quote", data: { quote: "new" } };
    const mine = [heroItem("a"), fresh, heroItem("b"), quoteItem("c")];
    const theirs = [heroItem("a"), heroItem("b", { text: "T" }), quoteItem("c")];
    expect(merge(mine, theirs).value).toEqual([
      heroItem("a"),
      fresh,
      heroItem("b", { text: "T" }),
      quoteItem("c"),
    ]);
  });

  it("removes items either side removed when the other didn't change them", () => {
    const mine = [heroItem("a"), quoteItem("c")];
    const theirs = [heroItem("a", { text: "T" }), heroItem("b")];
    expect(merge(mine, theirs)).toEqual({ value: [heroItem("a", { text: "T" })], conflicts: [] });
  });

  it("lets the saver's removal win over theirs' edit of the item, reporting it", () => {
    const mine = [heroItem("a"), quoteItem("c")];
    const theirs = [heroItem("a"), heroItem("b", { text: "T" }), quoteItem("c")];
    expect(merge(mine, theirs)).toEqual({
      value: [heroItem("a"), quoteItem("c")],
      conflicts: ["blocks[id=b]"],
    });
  });

  it("keeps an item the saver changed though theirs removed it, reporting it", () => {
    const mine = [heroItem("a"), heroItem("b", { text: "Mine" }), quoteItem("c")];
    const theirs = [heroItem("a"), quoteItem("c", "Q")];
    expect(merge(mine, theirs)).toEqual({
      value: [heroItem("a"), heroItem("b", { text: "Mine" }), quoteItem("c", "Q")],
      conflicts: ["blocks[id=b]"],
    });
  });

  it("applies the saver's removal of an inner value (a reset to the fallback)", () => {
    const { heading: _, ...rest } = heroItem("a").data;
    const mine = [{ ...heroItem("a"), data: rest }, heroItem("b"), quoteItem("c")];
    const theirs = [heroItem("a"), heroItem("b", { text: "T" }), quoteItem("c")];
    expect(merge(mine, theirs).value).toEqual([
      { ...heroItem("a"), data: rest },
      heroItem("b", { text: "T" }),
      quoteItem("c"),
    ]);
  });

  it("keeps theirs' inner value the saver never had (another locale's own value)", () => {
    const own = (heading?: string) => ({
      id: "a",
      component: "Hero",
      data: { text: "shared", ...(heading ? { heading } : {}) },
    });
    const result = mergeComponentValue({
      snapshot,
      field: blocks,
      base: [own()],
      mine: [{ ...own(), data: { text: "mine" } }],
      theirs: [own("Theirs")],
    });
    expect(result.value).toEqual([
      { id: "a", component: "Hero", data: { text: "mine", heading: "Theirs" } },
    ]);
  });

  it("merges nested component lists by item id", () => {
    const withLinks = (labels: Record<string, string>, data: Record<string, unknown> = {}) =>
      heroItem("a", {
        ...data,
        links: Object.entries(labels).map(([id, label]) => ({
          id,
          component: "Link",
          data: { label },
        })),
      });
    const from = [withLinks({ l1: "One", l2: "Two" })];
    const mine = [withLinks({ l2: "Two", l1: "One!" })];
    const theirs = [withLinks({ l1: "One", l2: "Two", l3: "Three" }, { text: "T" })];
    expect(merge(mine, theirs, from)).toEqual({
      value: [withLinks({ l2: "Two", l1: "One!", l3: "Three" }, { text: "T" })],
      conflicts: [],
    });
    const clash = [withLinks({ l1: "Clash", l2: "Two" })];
    expect(merge(mine, clash, from).conflicts).toEqual(["blocks[id=a].links[id=l1].label"]);
  });

  it("gives an item whose component changed to the side that changed it", () => {
    const from = [heroItem("a")];
    const swapped = [quoteItem("a")];
    expect(merge(swapped, [heroItem("a", { text: "T" })], from)).toEqual({
      value: swapped,
      conflicts: ["blocks[id=a]"],
    });
    expect(merge([heroItem("a", { text: "M" })], swapped, from)).toEqual({
      value: swapped,
      conflicts: ["blocks[id=a]"],
    });
  });

  it("merges items both sides added with the same id (copies keep ids)", () => {
    const result = merge(
      [heroItem("a", { heading: "Mine" })],
      [heroItem("a", { text: "Theirs" })],
      [],
    );
    expect(result).toEqual({
      value: [heroItem("a", { heading: "Mine" })],
      conflicts: ["blocks[id=a].heading", "blocks[id=a].text"],
    });
  });

  it("merges a single block field, the saver winning a replacement on both sides", () => {
    const one = (mine: unknown, theirs: unknown, from: unknown = heroItem("a")) =>
      mergeComponentValue({ snapshot, field: single, base: from, mine, theirs });
    expect(one(heroItem("a", { heading: "M" }), heroItem("a", { text: "T" }))).toEqual({
      value: heroItem("a", { heading: "M", text: "T" }),
      conflicts: [],
    });
    expect(one(null, heroItem("a"))).toEqual({ value: null, conflicts: [] });
    expect(one(heroItem("m"), heroItem("t"))).toEqual({
      value: heroItem("m"),
      conflicts: ["hero"],
    });
    expect(one(heroItem("m"), null, null)).toEqual({ value: heroItem("m"), conflicts: [] });
  });

  it("replaces when base or theirs has items without ids", () => {
    const mine = [heroItem("a", { text: "M" })];
    const legacy = [{ component: "Hero", data: { text: "old" } }];
    expect(merge(mine, [{ component: "Hero", data: { text: "other" } }], legacy).value).toBe(mine);
  });
});

describe("mergeComponentEdits", () => {
  it("merges only component fields that have a base, leaving the rest as sent", () => {
    const current = {
      title: "Server",
      blocks: [heroItem("a", { text: "T" })],
      hero: heroItem("h", { text: "T" }),
    };
    const data = {
      title: "Mine",
      blocks: [heroItem("a", { heading: "M" })],
      hero: heroItem("h", { heading: "M" }),
    };
    const result = mergeComponentEdits(page, snapshot, {
      data,
      bases: { blocks: [heroItem("a")], title: "ignored" },
      current,
    });
    expect(result).toEqual({
      data: {
        title: "Mine",
        blocks: [heroItem("a", { heading: "M", text: "T" })],
        hero: heroItem("h", { heading: "M" }),
      },
      conflicts: [],
    });
  });

  it("treats a null base as an empty field", () => {
    const result = mergeComponentEdits(page, snapshot, {
      data: { blocks: [quoteItem("m")] },
      bases: { blocks: null },
      current: { blocks: [quoteItem("t")] },
    });
    expect(ids(result.data.blocks)).toEqual(["m", "t"]);
  });
});
