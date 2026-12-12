import type { ModelDef } from "@tessera-cms/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Backend, changeSchema, field, newBackend, setupProject } from "../test/setup";
import { api } from "./_generated/api";

beforeEach(() => vi.useFakeTimers());

/**
 * Locale status and copying between locales for translated fields inside shared blocks
 * (convex/localization.ts, docs/LOCALIZATION.md).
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
  ],
};

const block = (id: string, data: Record<string, unknown>) => ({ id, component: "Hero", data });

async function setup(t: Backend) {
  const project = await setupProject(t);
  const { owner, environmentId } = project;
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
  const entryId = await owner.mutation(api.entries.create, {
    environmentId,
    modelApiId: "Page",
    data: {
      blocks: [
        block("cmp_one", { heading: "One", link: "/one" }),
        block("cmp_two", { heading: "Two", link: "/two" }),
      ],
    },
  });
  // German translates the first block only; the second falls back to English.
  await owner.mutation(api.entries.update, {
    entryId,
    locale: "de",
    data: {
      blocks: [
        block("cmp_one", { heading: "Eins", link: "/one" }),
        block("cmp_two", { link: "/two" }),
      ],
    },
  });
  const ownHeadings = async (locale: string) => {
    const rows = await owner.query(api.localization.localeStatus, { entryId });
    return rows.find((row) => row.locale === locale)?.translatedInner;
  };
  const germanHeadings = async () => {
    const view = await owner.query(api.entries.get, { entryId, stage: "DRAFT", locale: "de" });
    const blocks = view?.data.blocks;
    return Array.isArray(blocks)
      ? blocks.map((item: { data: { heading?: string } }) => item.data.heading)
      : [];
  };
  return { ...project, entryId, ownHeadings, germanHeadings };
}

describe("translated fields inside shared blocks", () => {
  it("lists each locale's own inner values by item id", async () => {
    const t = newBackend();
    const { ownHeadings } = await setup(t);
    expect(await ownHeadings("en")).toEqual([
      { field: "blocks", keys: ["cmp_one.heading", "cmp_two.heading"] },
    ]);
    expect(await ownHeadings("de")).toEqual([{ field: "blocks", keys: ["cmp_one.heading"] }]);
  });

  it("copies the default locale's inner values block by block, filling or overwriting", async () => {
    const t = newBackend();
    const { owner, entryId, ownHeadings, germanHeadings } = await setup(t);
    const fill = await owner.mutation(api.localization.copyToLocales, {
      entryId,
      fieldApiIds: ["blocks"],
      mode: "fill",
    });
    expect(fill).toEqual([{ locale: "de", fields: ["blocks"] }]);
    // The German heading stays; the missing one becomes German's own copy of English's.
    expect(await germanHeadings()).toEqual(["Eins", "Two"]);
    expect(await ownHeadings("de")).toEqual([
      { field: "blocks", keys: ["cmp_one.heading", "cmp_two.heading"] },
    ]);
    // Nothing left to fill.
    expect(
      await owner.mutation(api.localization.copyToLocales, {
        entryId,
        fieldApiIds: ["blocks"],
        mode: "fill",
      }),
    ).toEqual([{ locale: "de", fields: [] }]);
    await owner.mutation(api.localization.copyToLocales, {
      entryId,
      fieldApiIds: ["blocks"],
      mode: "overwrite",
    });
    expect(await germanHeadings()).toEqual(["One", "Two"]);
  });

  it("refuses a shared field without translated fields inside", async () => {
    const t = newBackend();
    const { owner, entryId, environmentId } = await setup(t);
    await changeSchema(
      owner,
      environmentId,
      [
        {
          op: "updateField",
          modelId: "mdl_hero",
          fieldId: "fld_h_heading",
          patch: { localized: false },
        },
      ],
      true,
    );
    await expect(
      owner.mutation(api.localization.copyToLocales, {
        entryId,
        fieldApiIds: ["blocks"],
        mode: "fill",
      }),
    ).rejects.toThrow(/isn't localized/);
  });

  it("saves presets without item ids, so every block made from one gets its own", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setup(t);
    await owner.mutation(api.presets.create, {
      environmentId,
      component: "Hero",
      name: "Welcome",
      data: { heading: "Welcome", link: "/" },
    });
    const [preset] = await owner.query(api.presets.list, { environmentId });
    expect(preset?.data).toEqual({ heading: "Welcome", link: "/" });
  });
});
