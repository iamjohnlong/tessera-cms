import type { ModelDef } from "@tessera-cms/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type Backend,
  changeSchema,
  field,
  newBackend,
  postModel,
  setupProject,
} from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

const POST = postModel.id;

const model = (id: string, apiId: string, fields: ModelDef["fields"]): ModelDef => ({
  id,
  apiId,
  pluralApiId: `${apiId}s`,
  displayName: apiId,
  kind: "model",
  fields,
});

const reference = (id: string, apiId: string, targets: string[], list = false) =>
  field({ id, apiId, type: "reference", list, config: { allowedModelIds: targets } });

/**
 * Post (from the test setup) referencing Authors (`author`, `coAuthors`) and a union of Authors
 * and Categories (`related`, `feature`); an Author references a Team and a featured Post. A
 * token reads both stages over GraphQL and REST.
 */
async function setup(t: Backend) {
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(owner, environmentId, [
    {
      op: "createModel",
      model: model("mdl_team", "Team", [
        field({ id: "fld_team_name", apiId: "name", type: "string", filterable: true }),
      ]),
    },
    {
      op: "createModel",
      model: model("mdl_category", "Category", [
        field({ id: "fld_label", apiId: "label", type: "string", filterable: true }),
      ]),
    },
    { op: "createModel", model: postModel },
    {
      op: "createModel",
      model: model("mdl_author", "Author", [
        field({ id: "fld_name", apiId: "name", type: "string", filterable: true }),
        field({ id: "fld_bio", apiId: "bio", type: "text" }),
        reference("fld_team", "team", ["mdl_team"]),
        reference("fld_featured", "featured", [POST]),
      ]),
    },
    { op: "addField", modelId: POST, field: reference("fld_author", "author", ["mdl_author"]) },
    {
      op: "addField",
      modelId: POST,
      field: reference("fld_coauthors", "coAuthors", ["mdl_author"], true),
    },
    {
      op: "addField",
      modelId: POST,
      field: reference("fld_related", "related", ["mdl_author", "mdl_category"], true),
    },
    {
      op: "addField",
      modelId: POST,
      field: reference("fld_feature", "feature", ["mdl_author", "mdl_category"]),
    },
  ]);
  const create: Create = async (modelApiId, data, publish = true) => {
    const entryId = await owner.mutation(api.entries.create, { environmentId, modelApiId, data });
    if (publish) await owner.mutation(api.entries.publish, { entryId });
    return entryId;
  };
  const { token } = await owner.mutation(api.apiTokens.create, {
    environmentId,
    name: "Website",
    permissions: ["content:read"],
    stages: ["DRAFT", "PUBLISHED"],
  });
  return { ...project, create, token };
}

/** GraphQL and REST requests as `token`. */
function client(t: Backend, token: string) {
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  return {
    graphql: async (query: string) => {
      const response = await t.fetch("/graphql", {
        method: "POST",
        headers,
        body: JSON.stringify({ query }),
      });
      return await response.json();
    },
    /** Titles of the posts `where` matches over REST, by title; or the error response. */
    rest: async (where: unknown, stage = "PUBLISHED") => {
      const query = new URLSearchParams({
        where: JSON.stringify(where),
        orderBy: "title_ASC",
        stage,
      });
      const response = await t.fetch(`/rest/v1/posts?${query}`, { headers });
      const body = await response.json();
      return response.status === 200
        ? body.data.map((entry: { fields: { title: string } }) => entry.fields.title)
        : { status: response.status, code: body.error.code };
    },
  };
}

/** Each alias's list of titles. */
const titles = (data: Record<string, { title: string }[]>) =>
  Object.fromEntries(
    Object.entries(data).map(([alias, posts]) => [alias, posts.map((post) => post.title)]),
  );

afterEach(() => {
  vi.useRealTimers();
});

/** Creates an entry of `modelApiId` with `data`, published unless `publish` is false. */
type Create = (
  modelApiId: string,
  data: Record<string, unknown>,
  publish?: boolean,
) => Promise<Id<"entries">>;

/** Authors, categories and four posts referencing them. */
async function blog(create: Create) {
  const core = await create("Team", { name: "Core" });
  const guests = await create("Team", { name: "Guests" });
  const ada = await create("Author", { name: "Ada Lovelace", bio: "Maths", team: core });
  const bo = await create("Author", { name: "Bo", bio: "Gardens", team: guests });
  const cy = await create("Author", { name: "Cy", bio: "Draft only" }, false);
  const news = await create("Category", { label: "News" });
  await create("Post", {
    title: "One",
    author: ada,
    coAuthors: [ada, bo],
    related: [ada, news],
    feature: news,
  });
  await create("Post", { title: "Two", author: bo, coAuthors: [bo], related: [bo], feature: bo });
  // Cy has no PUBLISHED document: read there, the reference is empty.
  await create("Post", { title: "Three", author: cy, coAuthors: [cy], related: [] });
  await create("Post", { title: "Four", coAuthors: [], related: [news] });
  return { ada, bo, cy, news, core };
}

describe("Filters through references and stages", () => {
  it("filter single and list references with _some, _every, _none and nested filters", async () => {
    const t = newBackend();
    const { create, token } = await setup(t);
    await blog(create);
    const reader = client(t, token);

    const result = await reader.graphql(`{
      byAuthor: posts(where: { author: { name_contains: "Ada" } }, orderBy: title_ASC) { title }
      anyAuthor: posts(where: { author: {} }, orderBy: title_ASC) { title }
      noAuthor: posts(where: { author: null }, orderBy: title_ASC) { title }
      authorSome: posts(where: { author_some: { name: "Bo" } }, orderBy: title_ASC) { title }
      coSome: posts(where: { coAuthors_some: { name: "Bo" } }, orderBy: title_ASC) { title }
      coEvery: posts(where: { coAuthors_every: { name: "Bo" } }, orderBy: title_ASC) { title }
      coNone: posts(where: { coAuthors_none: { name: "Bo" } }, orderBy: title_ASC) { title }
      coAny: posts(where: { coAuthors_some: {} }, orderBy: title_ASC) { title }
      coEmpty: posts(where: { coAuthors_none: {} }, orderBy: title_ASC) { title }
      nested: posts(where: { author: { team: { name: "Core" } } }, orderBy: title_ASC) { title }
      listNested: posts(where: { coAuthors_some: { team: { name_in: ["Guests"] } } }, orderBy: title_ASC) { title }
      combined: posts(where: { OR: [{ author: { name: "Bo" } }, { coAuthors_some: { name_starts_with: "Ada" } }], NOT: [{ title: "Two" }] }, orderBy: title_ASC) { title }
      andNot: posts(where: { AND: [{ coAuthors_some: {} }], NOT: [{ author: { team: { name: "Core" } } }] }, orderBy: title_ASC) { title }
    }`);
    expect(result.errors).toBeUndefined();
    expect(titles(result.data)).toEqual({
      byAuthor: ["One"],
      anyAuthor: ["One", "Two"],
      // Three's author isn't PUBLISHED, so it reads as none.
      noAuthor: ["Four", "Three"],
      authorSome: ["Two"],
      coSome: ["One", "Two"],
      coEvery: ["Four", "Three", "Two"],
      coNone: ["Four", "Three"],
      coAny: ["One", "Two"],
      coEmpty: ["Four", "Three"],
      nested: ["One"],
      listNested: ["One", "Two"],
      combined: ["One"],
      andNot: ["Two"],
    });

    // In DRAFT, Cy exists.
    const drafts = await reader.graphql(`{
      posts(stage: DRAFT, where: { author: { bio_contains: "Draft", name: "Cy" } }) { title }
    }`);
    expect(drafts.errors).toBeUndefined();
    expect(drafts.data.posts).toEqual([{ title: "Three" }]);

    expect(await reader.rest({ author: { name_contains: "Ada" } })).toEqual(["One"]);
    expect(await reader.rest({ coAuthors_every: { team: { name: "Guests" } } })).toEqual([
      "Four",
      "Three",
      "Two",
    ]);
    expect(await reader.rest({ author: { nope: 1 } })).toEqual({
      status: 400,
      code: "BAD_REQUEST",
    });
    expect(await reader.rest({ coAuthors_some: "Ada" })).toEqual({
      status: 400,
      code: "BAD_REQUEST",
    });
  });

  it("filter union references per model, with _empty", async () => {
    const t = newBackend();
    const { create, token } = await setup(t);
    await blog(create);
    const reader = client(t, token);

    const result = await reader.graphql(`{
      someAuthor: posts(where: { related_some: { Author: { name: "Bo" } } }, orderBy: title_ASC) { title }
      someCategory: posts(where: { related_some: { Category: { label: "News" } } }, orderBy: title_ASC) { title }
      either: posts(where: { related_some: { Author: { name: "Nobody" }, Category: {} } }, orderBy: title_ASC) { title }
      anything: posts(where: { related_some: {} }, orderBy: title_ASC) { title }
      everyAuthor: posts(where: { related_every: { Author: {} } }, orderBy: title_ASC) { title }
      none: posts(where: { related_none: { Category: {} } }, orderBy: title_ASC) { title }
      empty: posts(where: { related_empty: true }, orderBy: title_ASC) { title }
      notEmpty: posts(where: { related_empty: false }, orderBy: title_ASC) { title }
      single: posts(where: { feature: { Author: { name: "Bo" } } }, orderBy: title_ASC) { title }
      singleEmpty: posts(where: { feature_empty: true }, orderBy: title_ASC) { title }
    }`);
    expect(result.errors).toBeUndefined();
    expect(titles(result.data)).toEqual({
      someAuthor: ["Two"],
      someCategory: ["Four", "One"],
      either: ["Four", "One"],
      anything: ["Four", "One", "Two"],
      everyAuthor: ["Three", "Two"],
      none: ["Three", "Two"],
      empty: ["Three"],
      notEmpty: ["Four", "One", "Two"],
      single: ["Two"],
      singleEmpty: ["Four", "Three"],
    });

    expect(await reader.rest({ related_some: { Category: { label: "News" } } })).toEqual([
      "Four",
      "One",
    ]);
    expect(await reader.rest({ related_some: { Team: {} } })).toEqual({
      status: 400,
      code: "BAD_REQUEST",
    });
    expect(await reader.rest({ related_empty: "yes" })).toEqual({
      status: 400,
      code: "BAD_REQUEST",
    });

    // The GraphQL schema has the inputs, named after the field for unions.
    const types = await reader.graphql(`{
      union: __type(name: "PostRelatedUnionWhereInput") { inputFields { name } }
      post: __type(name: "PostWhereInput") { inputFields { name } }
    }`);
    expect(types.data.union.inputFields.map((f: { name: string }) => f.name)).toEqual([
      "Author",
      "Category",
    ]);
    expect(types.data.post.inputFields.map((f: { name: string }) => f.name)).toEqual(
      expect.arrayContaining([
        "author",
        "author_some",
        "coAuthors_every",
        "related_none",
        "related_empty",
        "documentInStages_some",
      ]),
    );
  });

  it("nest reference filters through cycles up to the depth limit", async () => {
    const t = newBackend();
    const { create, token } = await setup(t);
    const ada = await create("Author", { name: "Ada" });
    const intro = await create("Post", { title: "Intro", author: ada });
    const bo = await create("Author", { name: "Bo", featured: intro });
    await create("Post", { title: "Sequel", author: bo });
    const reader = client(t, token);

    // Sequel's author features a post whose author is Ada: three levels.
    const deep = await reader.graphql(`{
      posts(where: { author: { featured: { author: { name: "Ada" } } } }) { title }
    }`);
    expect(deep.errors).toBeUndefined();
    expect(deep.data.posts).toEqual([{ title: "Sequel" }]);

    const tooDeep = await reader.graphql(`{
      posts(where: { author: { featured: { author: { featured: { title: "x" } } } } }) { title }
    }`);
    expect(tooDeep.errors[0].extensions.code).toBe("BAD_REQUEST");
  });

  it("don't let reference filters reveal entries the reader can't read", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId, create } = await setup(t);
    await blog(create);
    const roleId = await owner.mutation(api.roles.create, {
      projectId,
      name: "Public authors",
      permissions: ["content:read"],
      contentRules: [
        {
          actions: ["read"],
          modelIds: ["mdl_author"],
          where: [{ fieldId: "fld_name", op: "in", value: ["Bo"] }],
        },
        // Every post and team; only Bo of the authors.
        { actions: ["read"], modelIds: [POST, "mdl_team"] },
      ],
      fieldAccess: [{ modelId: "mdl_author", fieldId: "fld_bio", access: "hidden" }],
    });
    const { token } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "Restricted",
      permissions: ["content:read"],
      stages: ["PUBLISHED"],
      roleId,
    });
    const reader = client(t, token);

    const result = await reader.graphql(`{
      hidden: posts(where: { author: { name_contains: "Ada" } }) { title }
      shown: posts(where: { author: { name: "Bo" } }) { title }
      readsAsNone: posts(where: { author: null }, orderBy: title_ASC) { title }
    }`);
    expect(result.errors).toBeUndefined();
    expect(titles(result.data)).toEqual({
      hidden: [],
      shown: ["Two"],
      // Ada can't be read, so One's author reads as null, as the API returns it.
      readsAsNone: ["Four", "One", "Three"],
    });
    // A hidden field of the referenced model can't be filtered on.
    const hiddenField = await reader.graphql(
      `{ posts(where: { author: { bio_contains: "Maths" } }) { title } }`,
    );
    expect(hiddenField.errors[0].extensions.code).toBe("BAD_REQUEST");
    // The token can't read DRAFT, so stage filters don't see it.
    const stages = await reader.graphql(
      `{ posts(where: { documentInStages_some: { stage: DRAFT } }) { title } }`,
    );
    expect(stages.errors).toBeUndefined();
    expect(stages.data.posts).toEqual([]);
  });

  it("filter by the entry's documents in other stages, and find outdated published versions", async () => {
    const t = newBackend();
    const { owner, create, token } = await setup(t);
    await create("Post", { title: "Same" });
    const edited = await create("Post", { title: "Old title", rating: 1 });
    await create("Post", { title: "Unpublished" }, false);
    const resaved = await create("Post", { title: "Resaved", rating: 2 });
    // The edits come a minute after publishing.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 60_000);
    await owner.mutation(api.entries.update, {
      entryId: edited,
      locale: "en",
      data: { title: "New title" },
    });
    // A save that changes nothing doesn't make the published version outdated.
    await owner.mutation(api.entries.update, {
      entryId: resaved,
      locale: "en",
      data: { rating: 2 },
    });
    const reader = client(t, token);

    const result = await reader.graphql(`{
      published: posts(stage: DRAFT, where: { documentInStages_some: { stage: PUBLISHED } }, orderBy: title_ASC) { title }
      draftOnly: posts(stage: DRAFT, where: { documentInStages_every: { stage: DRAFT } }, orderBy: title_ASC) { title }
      neverPublished: posts(stage: DRAFT, where: { documentInStages_none: { stage: PUBLISHED } }, orderBy: title_ASC) { title }
      outdated: posts(stage: DRAFT, where: { documentInStages_some: { stage: PUBLISHED, compareWithParent: { outdated_to: true } } }, orderBy: title_ASC) { title }
      notOutdated: posts(stage: DRAFT, where: { documentInStages_some: { stage: PUBLISHED }, NOT: [{ documentInStages_some: { compareWithParent: { outdated_to: true } } }] }, orderBy: title_ASC) { title }
      publishedAs: posts(stage: DRAFT, where: { documentInStages_some: { stage: PUBLISHED, title_starts_with: "Old" } }) { title }
      hygraph: posts(stage: DRAFT, where: { AND: [{ documentInStages_every: { OR: [{ stage: DRAFT }, { stage: PUBLISHED }] } }, { NOT: [{ documentInStages_every: { stage: DRAFT } }] }] }, orderBy: title_ASC) { title }
      fromPublished: posts(where: { documentInStages_some: { stage: DRAFT, title: "New title" } }) { title }
    }`);
    expect(result.errors).toBeUndefined();
    expect(titles(result.data)).toEqual({
      published: ["New title", "Resaved", "Same"],
      draftOnly: ["Unpublished"],
      neverPublished: ["Unpublished"],
      outdated: ["New title"],
      notOutdated: ["Resaved", "Same"],
      publishedAs: ["New title"],
      hygraph: ["New title", "Resaved", "Same"],
      fromPublished: ["Old title"],
    });

    expect(
      await reader.rest(
        { documentInStages_some: { stage: "PUBLISHED", compareWithParent: { outdated_to: true } } },
        "DRAFT",
      ),
    ).toEqual(["New title"]);
    expect(await reader.rest({ documentInStages_some: { stage: "QA" } }, "DRAFT")).toEqual({
      status: 400,
      code: "BAD_REQUEST",
    });
    expect(
      await reader.rest({ documentInStages_some: { compareWithParent: { newer: true } } }, "DRAFT"),
    ).toEqual({ status: 400, code: "BAD_REQUEST" });
  });

  it("drive through reverse references, and refuse blow-ups with QUERY_TOO_BROAD", async () => {
    const t = newBackend();
    const { create, token, projectId, environmentId } = await setup(t);
    const ada = await create("Author", { name: "Ada" });
    await create("Post", { title: "By Ada", author: ada });
    const crowd = await create("Post", { title: "Crowd" });
    // 1,000 more published documents of Post, as if it had 1,001 more entries.
    await t.run(async (ctx) => {
      const original = await ctx.db
        .query("entryDocuments")
        .withIndex("by_entry_stage_locale", (q) =>
          q.eq("entryId", crowd).eq("stage", "PUBLISHED").eq("locale", "*"),
        )
        .unique();
      if (!original) throw new Error("no published document");
      const { _id, _creationTime, ...copy } = original;
      for (let index = 0; index < 1000; index++) await ctx.db.insert("entryDocuments", copy);
    });
    const reader = client(t, token);

    // Too many posts to scan, but Ada's reverse references name the one.
    const driven = await reader.graphql(`{ posts(where: { author: { name: "Ada" } }) { title } }`);
    expect(driven.errors).toBeUndefined();
    expect(driven.data.posts).toEqual([{ title: "By Ada" }]);
    // `_none` can't drive, and the posts are too many to check.
    const scanned = await reader.graphql(
      `{ posts(where: { author_none: { name: "Ada" } }) { title } }`,
    );
    expect(scanned.errors[0].extensions.code).toBe("QUERY_TOO_BROAD");

    // A post referencing 1,001 entries: checking them is past the budget.
    const ids = await t.run(async (ctx) => {
      const made: Id<"entries">[] = [];
      for (let index = 0; index < 1001; index++) {
        made.push(
          await ctx.db.insert("entries", {
            projectId,
            environmentId,
            modelId: "mdl_author",
            createdBy: "test",
            updatedBy: "test",
            updatedAt: 0,
            revision: 0,
          }),
        );
      }
      return made;
    });
    await t.run(async (ctx) => {
      const doc = await ctx.db
        .query("entryDocuments")
        .withIndex("by_entry_stage_locale", (q) =>
          q.eq("entryId", ada).eq("stage", "PUBLISHED").eq("locale", "*"),
        )
        .unique();
      const post = await ctx.db
        .query("entryReferences")
        .withIndex("by_to", (q) => q.eq("toEntryId", ada).eq("stage", "PUBLISHED"))
        .unique();
      if (!doc || !post) throw new Error("no published documents");
      const postDoc = await ctx.db
        .query("entryDocuments")
        .withIndex("by_entry_stage_locale", (q) =>
          q.eq("entryId", post.fromEntryId).eq("stage", "PUBLISHED").eq("locale", "*"),
        )
        .unique();
      if (!postDoc) throw new Error("no published post");
      await ctx.db.patch(postDoc._id, { data: { ...postDoc.data, fld_coauthors: ids } });
    });
    const budget = await reader.graphql(
      `{ posts(where: { author: { name: "Ada" }, coAuthors_every: { name: "Ada" } }) { title } }`,
    );
    expect(budget.errors[0].extensions.code).toBe("QUERY_TOO_BROAD");
  });
});
