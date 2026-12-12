import type { ModelDef } from "@tessera-cms/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Backend,
  changeSchema,
  errorCode,
  field,
  newBackend,
  setupProject,
} from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const pageModel: ModelDef = {
  id: "mdl_page",
  apiId: "Page",
  pluralApiId: "Pages",
  displayName: "Page",
  kind: "model",
  titleFieldId: "fld_title",
  hierarchical: true,
  fields: [
    field({ id: "fld_title", apiId: "title", type: "string", required: true }),
    field({
      id: "fld_slug",
      apiId: "slug",
      type: "slug",
      unique: true,
      filterable: true,
      config: { slugSourceFieldId: "fld_title" },
    }),
  ],
};

/** Docs → Guides → Install, plus Blog at the top level, all published. */
async function setup(t: Backend) {
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(owner, environmentId, [{ op: "createModel", model: pageModel }]);
  const page = async (title: string, parentId: Id<"entries"> | null) => {
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Page",
      data: { title },
    });
    if (parentId) await owner.mutation(api.hierarchy.move, { entryId, parentId, index: 0 });
    await owner.mutation(api.entries.publish, { entryId });
    return entryId;
  };
  const docs = await page("Docs", null);
  const guides = await page("Guides", docs);
  const install = await page("Install", guides);
  const blog = await page("Blog", null);
  const { token } = await owner.mutation(api.apiTokens.create, {
    environmentId,
    name: "Website",
    permissions: ["content:read"],
    stages: ["PUBLISHED"],
  });
  const request = async (query: string) => {
    const response = await t.fetch("/graphql", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query }),
    });
    return await response.json();
  };
  const slugs = async (where: string) =>
    (await request(`{ pages(where: ${where}, orderBy: createdAt_ASC) { slug } }`)).data.pages.map(
      (item: { slug: string }) => item.slug,
    );
  return { ...project, pages: { docs, guides, install, blog }, request, slugs };
}

describe("hierarchical models", () => {
  it("filters by parent, subtree and path, and outputs the tree", async () => {
    const t = newBackend();
    const { pages, request, slugs } = await setup(t);
    expect(await slugs(`{ _descendants_of: "${pages.docs}" }`)).toEqual(["guides", "install"]);
    expect(await slugs(`{ _descendants_of: "${pages.guides}" }`)).toEqual(["install"]);
    expect(await slugs(`{ parent: "${pages.docs}" }`)).toEqual(["guides"]);
    expect(await slugs("{ parent: null }")).toEqual(["docs", "blog"]);

    const install = await request(
      `{ pages(where: { path: "/docs/guides/install" }) { slug path parent { slug } ancestors { slug } children { slug } } }`,
    );
    expect(install).toEqual({
      data: {
        pages: [
          {
            slug: "install",
            path: "/docs/guides/install",
            parent: { slug: "guides" },
            ancestors: [{ slug: "docs" }, { slug: "guides" }],
            children: [],
          },
        ],
      },
    });
    const docs = await request(`{ pages(where: { path: "/docs" }) { children { slug } } }`);
    expect(docs.data.pages).toEqual([{ children: [{ slug: "guides" }] }]);
  });

  it("updates the subtree's paths after a parent's slug changes", async () => {
    const t = newBackend();
    const { owner, pages, slugs } = await setup(t);
    await owner.mutation(api.entries.update, {
      entryId: pages.docs,
      locale: "en",
      data: { slug: "documentation" },
    });
    await owner.mutation(api.entries.publish, { entryId: pages.docs });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await slugs(`{ path: "/documentation/guides/install" }`)).toEqual(["install"]);
    expect(await slugs(`{ path: "/docs/guides/install" }`)).toEqual([]);
  });

  it("moves a subtree, refusing cycles", async () => {
    const t = newBackend();
    const { owner, pages, slugs } = await setup(t);
    const move = (entryId: Id<"entries">, parentId: Id<"entries"> | null) =>
      owner.mutation(api.hierarchy.move, { entryId, parentId, index: 0 });
    expect(await errorCode(move(pages.docs, pages.install))).toBe("VALIDATION_FAILED");
    expect(await errorCode(move(pages.docs, pages.docs))).toBe("VALIDATION_FAILED");

    await move(pages.guides, pages.blog);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await slugs(`{ path: "/blog/guides/install" }`)).toEqual(["install"]);
    expect(await slugs(`{ _descendants_of: "${pages.blog}" }`)).toEqual(["guides", "install"]);
    expect(await slugs(`{ _descendants_of: "${pages.docs}" }`)).toEqual([]);
  });

  it("keeps an entry with children until they move or go", async () => {
    const t = newBackend();
    const { owner, environmentId, pages } = await setup(t);
    expect(await errorCode(owner.mutation(api.entries.remove, { entryId: pages.guides }))).toBe(
      "CONFLICT",
    );
    await owner.mutation(api.entries.remove, { entryId: pages.install });
    await owner.mutation(api.entries.remove, { entryId: pages.guides });
    const roots = await owner.query(api.hierarchy.children, {
      environmentId,
      modelApiId: "Page",
      parentId: null,
      locale: "en",
    });
    expect(roots.map((node) => [node.title, node.hasChildren])).toEqual([
      ["Docs", false],
      ["Blog", false],
    ]);
  });
});
