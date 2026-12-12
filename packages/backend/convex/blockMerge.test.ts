import type { ModelDef } from "@tessera-cms/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addMember,
  type Backend,
  changeSchema,
  field,
  newBackend,
  setupProject,
} from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

beforeEach(() => vi.useFakeTimers());

/**
 * Concurrent saves of one block field (entries.update with `bases`, core componentMerge.ts),
 * and item ids across the locales of a localized block list (docs/LOCALIZATION.md).
 */

const hero: ModelDef = {
  id: "mdl_hero",
  apiId: "Hero",
  pluralApiId: "Heroes",
  displayName: "Hero",
  kind: "component",
  fields: [
    field({ id: "fld_h_heading", apiId: "heading", type: "string", localized: true }),
    field({ id: "fld_h_link", apiId: "link", type: "string" }),
  ],
};
const page: ModelDef = {
  id: "mdl_page",
  apiId: "Page",
  pluralApiId: "Pages",
  displayName: "Page",
  kind: "model",
  fields: [
    field({
      id: "fld_p_blocks",
      apiId: "blocks",
      type: "component",
      list: true,
      config: { allowedComponentIds: ["mdl_hero"] },
    }),
    field({
      id: "fld_p_promos",
      apiId: "promos",
      type: "component",
      list: true,
      localized: true,
      config: { allowedComponentIds: ["mdl_hero"] },
    }),
  ],
};

const block = (id: string, data: Record<string, unknown>) => ({ id, component: "Hero", data });
const initial = [
  block("cmp_one", { heading: "One", link: "/one" }),
  block("cmp_two", { heading: "Two", link: "/two" }),
  block("cmp_three", { heading: "Three", link: "/three" }),
];

async function setup(t: Backend) {
  const project = await setupProject(t);
  const { owner, projectId, environmentId } = project;
  await owner.mutation(api.environments.updateLocales, {
    environmentId,
    defaultLocale: "en",
    locales: [
      { code: "en", displayName: "English", fallbacks: [] },
      { code: "de", displayName: "German", fallbacks: ["en"] },
    ],
  });
  await changeSchema(owner, environmentId, [
    { op: "createModel", model: hero },
    { op: "createModel", model: page },
  ]);
  const editor = await addMember(t, projectId, "ed", "editor");
  const entryId = await owner.mutation(api.entries.create, {
    environmentId,
    modelApiId: "Page",
    data: { blocks: initial },
  });
  const blocks = async (locale: string, entry: Id<"entries"> = entryId) =>
    (await owner.query(api.entries.get, { entryId: entry, stage: "DRAFT", locale }))?.data.blocks;
  return { ...project, editor, entryId, blocks };
}

describe("concurrent saves of a block field", () => {
  it("keeps one person's reorder and the other's edit, saved from the same base", async () => {
    const t = newBackend();
    const { owner, editor, entryId, blocks } = await setup(t);
    const [one, two, three] = initial;
    const reordered = await editor.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: { blocks: [three, one, two] },
      bases: { blocks: initial },
    });
    expect(reordered?.conflicts).toEqual([]);
    // The owner's editor hasn't seen the reorder yet.
    const edited = await owner.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: { blocks: [block("cmp_one", { heading: "One!", link: "/one" }), two, three] },
      bases: { blocks: initial },
    });
    expect(edited).toMatchObject({ conflicts: [], previous: { username: "ed" } });
    const merged = [three, block("cmp_one", { heading: "One!", link: "/one" }), two];
    expect(edited?.merged).toEqual({ blocks: merged });
    expect(await blocks("en")).toEqual(merged);
  });

  it("lets the last save win the same inner field, reporting it", async () => {
    const t = newBackend();
    const { owner, editor, entryId, blocks } = await setup(t);
    const [, two, three] = initial;
    await editor.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: { blocks: [block("cmp_one", { heading: "One", link: "/ed" }), two, three] },
      bases: { blocks: initial },
    });
    const result = await owner.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: { blocks: [block("cmp_one", { heading: "One", link: "/owner" }), two, three] },
      bases: { blocks: initial },
    });
    expect(result?.conflicts).toEqual(["blocks[id=cmp_one].link"]);
    expect(result?.previous.username).toBe("ed");
    expect(await blocks("en")).toEqual([
      block("cmp_one", { heading: "One", link: "/owner" }),
      two,
      three,
    ]);
  });

  it("replaces the field as before when no base is sent", async () => {
    const t = newBackend();
    const { owner, editor, entryId, blocks } = await setup(t);
    const [one, two, three] = initial;
    await editor.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: { blocks: [three, one, two] },
    });
    const result = await owner.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: { blocks: initial },
    });
    expect(result).toBeNull();
    expect(await blocks("en")).toEqual(initial);
  });

  it("merges a locale's own inner values onto a concurrent change of the structure", async () => {
    const t = newBackend();
    const { owner, editor, entryId, blocks } = await setup(t);
    // German's own view: the structure, without English's headings (they're fallbacks).
    const germanBase = initial.map((item) => block(item.id, { link: item.data.link }));
    await editor.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: {
        blocks: [
          block("cmp_one", { heading: "One", link: "/one" }),
          block("cmp_two", { heading: "Two", link: "/zwei-link" }),
        ],
      },
      bases: { blocks: initial },
    });
    await owner.mutation(api.entries.update, {
      entryId,
      locale: "de",
      data: {
        blocks: germanBase.map((item) =>
          item.id === "cmp_two" ? block("cmp_two", { heading: "Zwei", link: "/two" }) : item,
        ),
      },
      bases: { blocks: germanBase },
    });
    // English removed the third block and changed a link; German's heading joined in.
    expect(await blocks("de")).toEqual([
      block("cmp_one", { heading: "One", link: "/one" }),
      block("cmp_two", { heading: "Zwei", link: "/zwei-link" }),
    ]);
    expect(await blocks("en")).toEqual([
      block("cmp_one", { heading: "One", link: "/one" }),
      block("cmp_two", { heading: "Two", link: "/zwei-link" }),
    ]);
  });
});

describe("item ids of a localized block list", () => {
  it("allows a locale's copy to keep the source's ids, and keeps them when shared again", async () => {
    const t = newBackend();
    const { owner, environmentId, entryId } = await setup(t);
    const promos = [
      block("cmp_p1", { heading: "Sale", link: "/sale" }),
      block("cmp_p2", { heading: "New", link: "/new" }),
    ];
    await owner.mutation(api.entries.update, { entryId, locale: "en", data: { promos } });
    // "Copy blocks from English" keeps the ids: unique within German's own list.
    await owner.mutation(api.entries.update, {
      entryId,
      locale: "de",
      data: {
        promos: [
          block("cmp_p1", { heading: "Angebot", link: "/sale" }),
          block("cmp_p2", { heading: "Neu", link: "/new" }),
        ],
      },
    });
    // Within one locale's value an id is still used once.
    await expect(
      owner.mutation(api.entries.update, {
        entryId,
        locale: "de",
        data: { promos: [promos[0], promos[0]] },
      }),
    ).rejects.toThrow(/used twice/);

    await changeSchema(
      owner,
      environmentId,
      [
        {
          op: "updateField",
          modelId: "mdl_page",
          fieldId: "fld_p_promos",
          patch: { localized: false },
        },
      ],
      true,
    );
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const promosIn = async (locale: string) =>
      (await owner.query(api.entries.get, { entryId, stage: "DRAFT", locale }))?.data.promos;
    // English's list is the structure; German keeps its headings on the same items.
    expect(await promosIn("en")).toEqual(promos);
    expect(await promosIn("de")).toEqual([
      block("cmp_p1", { heading: "Angebot", link: "/sale" }),
      block("cmp_p2", { heading: "Neu", link: "/new" }),
    ]);
  });
});
