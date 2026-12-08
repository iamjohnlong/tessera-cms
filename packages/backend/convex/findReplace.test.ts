import { describe, expect, it } from "vitest";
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
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

const query = { find: "cat", replace: "dog", regex: false, flags: "i" };

/** What `apply` takes of a match found by `scan`. */
const ref = (match: { occurrence: number; text: string; before: string; after: string }) => ({
  occurrence: match.occurrence,
  text: match.text,
  before: match.before,
  after: match.after,
});

async function setup(t: Backend) {
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(owner, environmentId, [{ op: "createModel", model: postModel }]);
  const create = (title: string, body: string) =>
    owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title, body },
    });
  const first = await create("Cat facts", "A cat and another cat.");
  const second = await create("Dogs", "No felines here.");
  const third = await create("More", "The cat sat.");
  const scan = (fields = ["title", "body"], overrides: Partial<typeof query> = {}) =>
    owner.query(api.findReplace.scan, {
      environmentId,
      modelApiId: "Post",
      fieldApiIds: fields,
      locales: ["en"],
      query: { ...query, ...overrides },
      paginationOpts: { numItems: 25, cursor: null },
      limit: 500,
    });
  const body = async (entryId: Id<"entries">) =>
    (await owner.query(api.entries.get, { entryId, stage: "DRAFT", locale: "en" }))?.data;
  return { ...project, first, second, third, scan, body };
}

describe("find and replace", () => {
  it("finds matches in shared and localized fields of the drafts", async () => {
    const t = newBackend();
    const { first, third, scan } = await setup(t);
    const result = await scan();
    expect(result.isDone).toBe(true);
    expect(result.scanned).toBe(3);
    expect(result.frozen).toBeNull();
    const rows = result.matches.map((match) => [
      match.entryId,
      match.field,
      match.locale,
      match.occurrence,
      match.text,
    ]);
    expect(rows).toEqual(
      expect.arrayContaining([
        [first, "title", "en", 0, "Cat"],
        [first, "body", null, 0, "cat"],
        [first, "body", null, 1, "cat"],
        [third, "body", null, 0, "cat"],
      ]),
    );
    expect(rows).toHaveLength(4);
    expect(result.matches.find((match) => match.field === "title")).toMatchObject({
      title: "Cat facts",
      before: "",
      after: " facts",
      replacement: "dog",
    });
  });

  it("replaces only the selected matches, as draft edits, and audits it", async () => {
    const t = newBackend();
    const { owner, environmentId, projectId, first, third, scan, body } = await setup(t);
    const { matches } = await scan(["body"]);
    const found = matches.find((match) => match.entryId === first && match.occurrence === 1);
    if (!found) throw new Error("expected the second match");
    const secondCat = ref(found);

    const { results } = await owner.mutation(api.findReplace.apply, {
      environmentId,
      query,
      entries: [
        { entryId: first, locale: null, fields: [{ field: "body", matches: [secondCat] }] },
      ],
    });
    expect(results).toEqual([{ entryId: first, locale: null, replaced: 1, skipped: 0 }]);
    expect((await body(first))?.body).toBe("A cat and another dog.");
    // Not selected: unchanged.
    expect((await body(third))?.body).toBe("The cat sat.");

    // Applying the same selection again finds the match gone and skips it.
    const again = await owner.mutation(api.findReplace.apply, {
      environmentId,
      query,
      entries: [
        { entryId: first, locale: null, fields: [{ field: "body", matches: [secondCat] }] },
      ],
    });
    expect(again.results).toEqual([{ entryId: first, locale: null, replaced: 0, skipped: 1 }]);

    const log = await t.run((ctx) =>
      ctx.db
        .query("auditLog")
        .withIndex("by_project_action", (q) =>
          q.eq("projectId", projectId).eq("action", "content.replace"),
        )
        .collect(),
    );
    expect(log).toMatchObject([{ details: { find: "cat", replaced: 1, entries: [first] } }]);
  });

  it("replaces localized values in their locale", async () => {
    const t = newBackend();
    const { owner, environmentId, first, scan, body } = await setup(t);
    const { matches } = await scan(["title"]);
    await owner.mutation(api.findReplace.apply, {
      environmentId,
      query,
      entries: [
        { entryId: first, locale: "en", fields: [{ field: "title", matches: matches.map(ref) }] },
      ],
    });
    expect((await body(first))?.title).toBe("dog facts");
  });

  it("marks frozen models and refuses their edits entry by entry", async () => {
    const t = newBackend();
    const { owner, environmentId, first, scan, body } = await setup(t);
    await owner.mutation(api.freezes.create, {
      environmentId,
      name: "Copy freeze",
      actions: ["edit"],
      modelIds: [],
      stages: [],
      exemptRoleKeys: [],
    });
    const { matches, frozen } = await scan(["body"]);
    expect(frozen).toEqual({ name: "Copy freeze", endsAt: null, canOverride: false });
    const { results } = await owner.mutation(api.findReplace.apply, {
      environmentId,
      query,
      entries: [
        {
          entryId: first,
          locale: null,
          fields: [
            {
              field: "body",
              matches: matches.filter((match) => match.entryId === first).map(ref),
            },
          ],
        },
      ],
    });
    expect(results[0]).toMatchObject({
      replaced: 0,
      skipped: 2,
      error: { code: "CONTENT_FROZEN" },
    });
    expect((await body(first))?.body).toBe("A cat and another cat.");
  });

  it("rejects risky patterns and needs content:update to replace", async () => {
    const t = newBackend();
    const { projectId, environmentId, first, scan } = await setup(t);
    expect(await errorCode(scan(["body"], { find: "(a+)+", regex: true }))).toBe(
      "VALIDATION_FAILED",
    );
    const viewer = await addMember(t, projectId, "viewer", "viewer");
    expect(
      await errorCode(
        viewer.mutation(api.findReplace.apply, {
          environmentId,
          query,
          entries: [{ entryId: first, locale: null, fields: [] }],
        }),
      ),
    ).toBe("FORBIDDEN");
  });

  it("finds and replaces inside components and block lists", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setupProject(t);
    await changeSchema(owner, environmentId, [
      {
        op: "createModel",
        model: {
          id: "mdl_seo",
          apiId: "Seo",
          pluralApiId: "Seos",
          displayName: "SEO",
          kind: "component",
          fields: [field({ id: "fld_metaTitle", apiId: "metaTitle", type: "string" })],
        },
      },
      {
        op: "createModel",
        model: {
          id: "mdl_page",
          apiId: "Page",
          pluralApiId: "Pages",
          displayName: "Page",
          kind: "model",
          fields: [
            field({
              id: "fld_seo",
              apiId: "seo",
              type: "component",
              config: { allowedComponentIds: ["mdl_seo"] },
            }),
            field({
              id: "fld_blocks",
              apiId: "blocks",
              type: "component",
              list: true,
              config: { allowedComponentIds: ["mdl_seo"] },
            }),
          ],
        },
      },
    ]);
    const seo = (metaTitle: string) => ({ component: "Seo", data: { metaTitle } });
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Page",
      data: { seo: seo("Cat page"), blocks: [seo("Dogs"), seo("Cats and a cat")] },
    });
    const { matches } = await owner.query(api.findReplace.scan, {
      environmentId,
      modelApiId: "Page",
      fieldApiIds: ["seo", "blocks"],
      locales: ["en"],
      query,
      paginationOpts: { numItems: 25, cursor: null },
      limit: 500,
    });
    expect(matches.map((match) => [match.field, match.path, match.text])).toEqual([
      ["seo", "seo.metaTitle", "Cat"],
      ["blocks", "blocks[1].metaTitle", "Cat"],
      ["blocks", "blocks[1].metaTitle", "cat"],
    ]);
    const { results } = await owner.mutation(api.findReplace.apply, {
      environmentId,
      query,
      entries: [
        {
          entryId,
          locale: null,
          fields: [
            { field: "seo", matches: matches.slice(0, 1).map(ref) },
            { field: "blocks", matches: matches.slice(2).map(ref) },
          ],
        },
      ],
    });
    expect(results).toEqual([{ entryId, locale: null, replaced: 2, skipped: 0 }]);
    const entry = await owner.query(api.entries.get, { entryId, stage: "DRAFT", locale: "en" });
    expect(entry?.data).toMatchObject({
      seo: seo("dog page"),
      blocks: [seo("Dogs"), seo("Cats and a dog")],
    });
  });
});
