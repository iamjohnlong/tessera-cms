import type { FunctionArgs } from "convex/server";
import { describe, expect, it } from "vitest";
import {
  addMember,
  changeSchema,
  errorCode,
  newBackend,
  postModel,
  setupProject,
} from "../test/setup";
import { api } from "./_generated/api";

async function setup() {
  const t = newBackend();
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(owner, environmentId, [{ op: "createModel", model: postModel }]);
  const create = (title: string, rating: number | null, publishedOn: string | null) =>
    owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title, rating, publishedOn },
    });
  const ids = {
    alpha: await create("Alpha guide", 5, "2026-12-03"),
    beta: await create("Beta notes", 2, "2026-12-01"),
    gamma: await create("Gamma guide", 4, "2026-12-02"),
  };
  const rows = (args: {
    filters?: FunctionArgs<typeof api.contentTable.rows>["filters"];
    sort: FunctionArgs<typeof api.contentTable.rows>["sort"];
  }) =>
    owner.query(api.contentTable.rows, {
      environmentId,
      modelApiId: "Post",
      stage: "DRAFT",
      locale: "en",
      filters: args.filters ?? [],
      sort: args.sort,
      paginationOpts: { numItems: 25, cursor: null },
    });
  return { t, ...project, ids, rows };
}

const titles = (page: { data: Record<string, unknown> }[]) => page.map((row) => row.data.title);

describe("content table", () => {
  it("sorts by an indexed field or by creation, and filters on any field", async () => {
    const { rows } = await setup();
    expect(
      titles((await rows({ sort: { field: "fld_published", direction: "asc" } })).page),
    ).toEqual(["Beta notes", "Gamma guide", "Alpha guide"]);
    expect(titles((await rows({ sort: { field: "createdAt", direction: "desc" } })).page)).toEqual([
      "Gamma guide",
      "Beta notes",
      "Alpha guide",
    ]);
    const filtered = await rows({
      sort: { field: "updatedAt", direction: "desc" },
      filters: [
        { field: "fld_title", op: "contains", value: "GUIDE" },
        { field: "fld_rating", op: "gte", value: 5 },
      ],
    });
    expect(titles(filtered.page)).toEqual(["Alpha guide"]);
    expect(await errorCode(rows({ sort: { field: "fld_rating", direction: "asc" } }))).toBe(
      "VALIDATION_FAILED",
    );
  });

  it("keeps personal views to their owner; sharing needs the publish permission", async () => {
    const { t, owner, projectId, environmentId } = await setup();
    const config = {
      columns: ["fld_title"],
      filters: [],
      sort: { field: "updatedAt", direction: "desc" as const },
    };
    const base = { environmentId, modelApiId: "Post", config };
    await owner.mutation(api.views.create, { ...base, name: "Mine", shared: false });
    await owner.mutation(api.views.create, {
      ...base,
      name: "Team",
      group: "Editorial",
      shared: true,
    });
    const contributor = await addMember(t, projectId, "contributor", "contributor");
    expect(
      await contributor.query(api.views.list, { environmentId, modelApiId: "Post" }),
    ).toMatchObject([{ name: "Team", group: "Editorial", shared: true, editable: false }]);
    expect(
      await errorCode(
        contributor.mutation(api.views.create, { ...base, name: "Shared", shared: true }),
      ),
    ).toBe("FORBIDDEN");
    const viewId = await contributor.mutation(api.views.create, {
      ...base,
      name: "Own",
      shared: false,
    });
    expect(await errorCode(contributor.mutation(api.views.update, { viewId, shared: true }))).toBe(
      "FORBIDDEN",
    );
    expect(
      await errorCode(
        owner.mutation(api.views.create, {
          ...base,
          name: "Bad",
          shared: false,
          config: { ...config, columns: ["fld_missing"] },
        }),
      ),
    ).toBe("VALIDATION_FAILED");
  });

  it("runs bulk actions entry by entry, reporting the ones that fail", async () => {
    const { t, owner, projectId, environmentId, ids, rows } = await setup();
    const untitled = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: {},
    });
    const result = await owner.mutation(api.entries.bulk, {
      entryIds: [ids.alpha, untitled, ids.beta],
      action: { type: "publish" },
    });
    expect(result.succeeded).toEqual([ids.alpha, ids.beta]);
    expect(result.failed).toMatchObject([{ entryId: untitled }]);
    const published = await owner.query(api.entries.get, {
      entryId: untitled,
      stage: "PUBLISHED",
      locale: "en",
    });
    expect(published).toBeNull();

    await owner.mutation(api.entries.bulk, {
      entryIds: [ids.alpha, ids.gamma],
      action: { type: "set", locale: "en", field: "rating", value: 1 },
    });
    const ratings = (await rows({ sort: { field: "createdAt", direction: "asc" } })).page.map(
      (row) => row.data.rating,
    );
    expect(ratings).toEqual([1, 2, 1, undefined]);

    const viewer = await addMember(t, projectId, "viewer", "viewer");
    expect(
      await errorCode(
        viewer.mutation(api.entries.bulk, { entryIds: [ids.alpha], action: { type: "delete" } }),
      ),
    ).toBe("FORBIDDEN");
    await owner.mutation(api.entries.bulk, { entryIds: [ids.beta], action: { type: "delete" } });
    expect(
      await owner.query(api.entries.get, { entryId: ids.beta, stage: "DRAFT", locale: "en" }),
    ).toBeNull();
  });
});
