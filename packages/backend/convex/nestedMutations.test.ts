import type { ModelDef } from "@tessera-cms/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Backend, changeSchema, field, newBackend, setupProject } from "../test/setup";
import { api } from "./_generated/api";

beforeEach(() => vi.useFakeTimers());

const author: ModelDef = {
  id: "mdl_author",
  apiId: "Author",
  pluralApiId: "Authors",
  displayName: "Author",
  kind: "model",
  fields: [
    field({ id: "fld_a_name", apiId: "name", type: "string", validations: { maxLength: 20 } }),
    field({ id: "fld_a_handle", apiId: "handle", type: "slug", unique: true, filterable: true }),
  ],
};
const editor: ModelDef = {
  id: "mdl_editor",
  apiId: "Editor",
  pluralApiId: "Editors",
  displayName: "Editor",
  kind: "model",
  fields: [field({ id: "fld_e_name", apiId: "name", type: "string" })],
};
const hero: ModelDef = {
  id: "mdl_hero",
  apiId: "Hero",
  pluralApiId: "Heroes",
  displayName: "Hero",
  kind: "component",
  fields: [
    field({ id: "fld_h_heading", apiId: "heading", type: "string" }),
    field({
      id: "fld_h_cta",
      apiId: "cta",
      type: "reference",
      config: { allowedModelIds: ["mdl_author"] },
    }),
  ],
};
const quote: ModelDef = {
  id: "mdl_quote",
  apiId: "Quote",
  pluralApiId: "Quotes",
  displayName: "Quote",
  kind: "component",
  fields: [field({ id: "fld_q_text", apiId: "text", type: "text" })],
};
const article: ModelDef = {
  id: "mdl_article",
  apiId: "Article",
  pluralApiId: "Articles",
  displayName: "Article",
  kind: "model",
  fields: [
    field({ id: "fld_r_title", apiId: "title", type: "string", validations: { maxLength: 30 } }),
    field({
      id: "fld_r_author",
      apiId: "author",
      type: "reference",
      config: { allowedModelIds: ["mdl_author"] },
    }),
    field({
      id: "fld_r_authors",
      apiId: "authors",
      type: "reference",
      list: true,
      config: { allowedModelIds: ["mdl_author"] },
    }),
    field({
      id: "fld_r_byline",
      apiId: "byline",
      type: "reference",
      config: { allowedModelIds: ["mdl_author", "mdl_editor"] },
    }),
    field({
      id: "fld_r_seo",
      apiId: "seo",
      type: "component",
      config: { allowedComponentIds: ["mdl_hero"] },
    }),
    field({
      id: "fld_r_blocks",
      apiId: "blocks",
      type: "component",
      list: true,
      config: { allowedComponentIds: ["mdl_hero", "mdl_quote"] },
    }),
  ],
};

const WRITE = ["content:read", "content:create", "content:update", "content:delete"];

async function setup(t: Backend, permissions = WRITE) {
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(
    owner,
    environmentId,
    [author, editor, hero, quote, article].map((model) => ({ op: "createModel", model })),
  );
  const { token } = await owner.mutation(api.apiTokens.create, {
    environmentId,
    name: "Writer",
    permissions,
    stages: ["DRAFT", "PUBLISHED"],
  });
  const graphql = async (query: string, variables: Record<string, unknown> = {}) => {
    const response = await t.fetch("/graphql", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    return await response.json();
  };
  /** Creates an author; returns its id. */
  const newAuthor = async (handle: string) => {
    const result = await graphql(
      `mutation($handle: String) { createAuthor(data: { name: $handle, handle: $handle }) { id } }`,
      { handle },
    );
    return result.data.createAuthor.id as string;
  };
  /** Every entry in the environment, trashed ones too: what a rollback must leave alone. */
  const entryCount = async () =>
    await t.run(async (ctx) => (await ctx.db.query("entries").collect()).length);
  return { ...project, graphql, newAuthor, entryCount };
}

const ARTICLE = `id title
  author { handle name } authors { handle } byline { __typename ... on Author { handle } ... on Editor { name } }
  seo { id heading cta { handle } }
  blocks { __typename ... on Hero { id heading } ... on Quote { id text } }`;

describe("nested reference operations", () => {
  it("create and connect related entries in a create: single, list and union", async () => {
    const t = newBackend();
    const { graphql, newAuthor } = await setup(t);
    await newAuthor("ada");
    const result = await graphql(`mutation {
      createArticle(data: {
        title: "Hello"
        author: { create: { name: "Bob", handle: "bob" } }
        authors: { create: [{ name: "Cy", handle: "cy" }], connect: [{ handle: "ada" }] }
        byline: { create: { Editor: { name: "Ed" } } }
      }) { ${ARTICLE} }
    }`);
    expect(result.errors).toBeUndefined();
    expect(result.data.createArticle).toMatchObject({
      author: { handle: "bob", name: "Bob" },
      authors: [{ handle: "cy" }, { handle: "ada" }],
      byline: { __typename: "Editor", name: "Ed" },
    });
    const connected = await graphql(`mutation {
      updateArticle(where: { id: "${result.data.createArticle.id}" }, data: {
        byline: { connect: { Author: { handle: "ada" } } }
      }) { byline { __typename ... on Author { handle } } }
    }`);
    expect(connected.data.updateArticle.byline).toEqual({ __typename: "Author", handle: "ada" });
  });

  it("update, upsert, disconnect and delete a single reference", async () => {
    const t = newBackend();
    const { graphql } = await setup(t);
    const created = await graphql(`mutation {
      createArticle(data: { author: { create: { name: "Bob", handle: "bob" } } }) { id }
    }`);
    const where = `where: { id: "${created.data.createArticle.id}" }`;
    const update = async (data: string) =>
      await graphql(`mutation { updateArticle(${where}, data: { ${data} }) { ${ARTICLE} } }`);

    const renamed = await update(
      `author: { update: { where: { handle: "bob" }, data: { name: "Bobby" } } }`,
    );
    expect(renamed.data.updateArticle.author).toEqual({ handle: "bob", name: "Bobby" });

    // Updating an entry the field doesn't reference is refused.
    await update(`authors: { create: [{ name: "Cy", handle: "cy" }] }`);
    const wrong = await update(
      `author: { update: { where: { handle: "cy" }, data: { name: "No" } } }`,
    );
    expect(wrong.errors[0].extensions.code).toBe("BAD_REQUEST");

    const upserted = await update(
      `author: { upsert: { where: { handle: "dee" }, data: { create: { name: "Dee", handle: "dee" }, update: { name: "x" } } } }`,
    );
    expect(upserted.data.updateArticle.author).toEqual({ handle: "dee", name: "Dee" });
    const upsertedAgain = await update(
      `author: { upsert: { where: { handle: "dee" }, data: { create: { name: "x", handle: "x" }, update: { name: "Deedee" } } } }`,
    );
    expect(upsertedAgain.data.updateArticle.author).toEqual({ handle: "dee", name: "Deedee" });

    expect((await update(`author: { disconnect: true }`)).data.updateArticle.author).toBeNull();
    // `bob` is still there: disconnecting doesn't delete.
    expect(
      (await graphql(`{ author(where: { handle: "bob" }, stage: DRAFT) { name } }`)).data,
    ).toEqual({ author: { name: "Bobby" } });

    await update(`author: { connect: { handle: "bob" } }`);
    expect((await update(`author: { delete: true }`)).data.updateArticle.author).toBeNull();
    expect(
      (await graphql(`{ author(where: { handle: "bob" }, stage: DRAFT) { name } }`)).data,
    ).toEqual({ author: null });
  });

  it("change a list: positions, set, disconnect, delete, update and upsert", async () => {
    const t = newBackend();
    const { graphql, newAuthor } = await setup(t);
    const ids: Record<string, string> = {};
    for (const handle of ["a", "b", "c", "d"]) ids[handle] = await newAuthor(handle);
    const created = await graphql(`mutation {
      createArticle(data: { authors: { connect: [{ handle: "a" }, { handle: "b" }, { handle: "c" }] } }) { id }
    }`);
    const where = `where: { id: "${created.data.createArticle.id}" }`;
    const authors = async (data: string) => {
      const result = await graphql(
        `mutation { updateArticle(${where}, data: { authors: { ${data} } }) { authors { handle name } } }`,
      );
      if (result.errors) return result.errors;
      return result.data.updateArticle.authors.map((row: { handle: string }) => row.handle);
    };

    expect(
      await authors(`connect: [{ where: { handle: "d" }, position: { before: "${ids.a}" } }]`),
    ).toEqual(["d", "a", "b", "c"]);
    expect(
      await authors(`connect: [{ where: { handle: "c" }, position: { start: true } }]`),
    ).toEqual(["c", "d", "a", "b"]);
    expect(
      await authors(`connect: [{ where: { handle: "a" }, position: { after: "${ids.b}" } }]`),
    ).toEqual(["c", "d", "b", "a"]);
    expect(await authors(`disconnect: [{ handle: "d" }]`)).toEqual(["c", "b", "a"]);
    expect(await authors(`delete: [{ handle: "b" }]`)).toEqual(["c", "a"]);
    expect((await graphql(`{ author(where: { handle: "b" }, stage: DRAFT) { id } }`)).data).toEqual(
      { author: null },
    );
    expect(
      await authors(
        `update: [{ where: { handle: "a" }, data: { name: "Ada" } }], upsert: [{ where: { handle: "z" }, data: { create: { name: "Zed", handle: "z" }, update: { name: "-" } } }]`,
      ),
    ).toEqual(["c", "a", "z"]);
    expect(
      (await graphql(`{ author(where: { handle: "a" }, stage: DRAFT) { name } }`)).data.author,
    ).toEqual({ name: "Ada" });
    expect(await authors(`set: [{ handle: "z" }, { handle: "c" }]`)).toEqual(["z", "c"]);

    const missing = await authors(`disconnect: [{ handle: "d" }]`);
    expect(missing[0].extensions).toMatchObject({
      code: "BAD_REQUEST",
      at: "authors.disconnect[0]",
    });
    const badPosition = await authors(
      `connect: [{ where: { handle: "d" }, position: { after: "${ids.b}" } }]`,
    );
    expect(badPosition[0].extensions.code).toBe("BAD_REQUEST");
  });
});

describe("nested component operations", () => {
  it("create, update, upsert and delete items by id, at positions", async () => {
    const t = newBackend();
    const { graphql, newAuthor } = await setup(t);
    await newAuthor("ada");
    const created = await graphql(`mutation {
      createArticle(data: {
        seo: { create: { heading: "Hi", cta: { connect: { handle: "ada" } } } }
        blocks: { create: [{ Hero: { heading: "One" } }, { Quote: { text: "Two" } }] }
      }) { ${ARTICLE} }
    }`);
    expect(created.errors).toBeUndefined();
    const { id, seo, blocks } = created.data.createArticle;
    expect(seo).toMatchObject({ heading: "Hi", cta: { handle: "ada" } });
    expect(blocks).toMatchObject([
      { __typename: "Hero", heading: "One" },
      { __typename: "Quote", text: "Two" },
    ]);
    const [one, two] = blocks;
    const update = async (data: string) =>
      await graphql(
        `mutation { updateArticle(where: { id: "${id}" }, data: { ${data} }) { ${ARTICLE} } }`,
      );

    const changed = await update(`blocks: {
      delete: [{ Quote: { id: "${two.id}" } }]
      update: [{ Hero: { where: { id: "${one.id}" }, data: { heading: "Uno" } } }]
      upsert: [{ Quote: { where: { id: "cmp_kept" }, data: { create: { text: "Kept" }, update: { text: "-" } } } }]
      create: [{ Quote: { data: { text: "Zero" }, position: { start: true } } }]
    }`);
    expect(changed.errors).toBeUndefined();
    expect(changed.data.updateArticle.blocks).toMatchObject([
      { text: "Zero" },
      { id: one.id, heading: "Uno" },
      { id: "cmp_kept", text: "Kept" },
    ]);
    const upserted = await update(`blocks: {
      upsert: [{ Quote: { where: { id: "cmp_kept" }, data: { create: { text: "-" }, update: { text: "Still" } } } }]
      create: [{ Hero: { data: { heading: "Mid" }, position: { after: "${one.id}" } } }]
    }`);
    expect(
      upserted.data.updateArticle.blocks.map(
        (block: { heading?: string; text?: string }) => block.heading ?? block.text,
      ),
    ).toEqual(["Zero", "Uno", "Mid", "Still"]);

    // An item is changed as its own component.
    const wrongType = await update(
      `blocks: { update: [{ Quote: { where: { id: "${one.id}" }, data: { text: "x" } } }] }`,
    );
    expect(wrongType.errors[0].extensions.code).toBe("BAD_REQUEST");
    const missing = await update(`blocks: { delete: [{ Hero: { id: "cmp_nothere" } }] }`);
    expect(missing.errors[0].extensions.code).toBe("NOT_FOUND");

    // A single component: change it in place (its reference stays), then clear it.
    const renamed = await update(
      `seo: { update: { where: { id: "${seo.id}" }, data: { heading: "Hey" } } }`,
    );
    expect(renamed.data.updateArticle.seo).toEqual({
      id: seo.id,
      heading: "Hey",
      cta: { handle: "ada" },
    });
    expect((await update(`seo: { delete: true }`)).data.updateArticle.seo).toBeNull();
  });
});

describe("a mutation request is one transaction", () => {
  it("saves nothing when a nested create, or the entry after it, is invalid", async () => {
    const t = newBackend();
    const { graphql, entryCount } = await setup(t);
    const before = await entryCount();

    const nestedInvalid = await graphql(`mutation {
      createArticle(data: {
        author: { create: { name: "Fine", handle: "fine" } }
        authors: { create: [{ name: "${"x".repeat(25)}", handle: "long" }] }
      }) { id }
    }`);
    expect(nestedInvalid.data).toBeNull();
    expect(nestedInvalid.errors[0].extensions).toMatchObject({
      code: "VALIDATION_FAILED",
      at: "authors.create[0]",
    });

    // The related entry is valid and created first; the article itself is too long.
    const parentInvalid = await graphql(`mutation {
      createArticle(data: { title: "${"t".repeat(40)}", author: { create: { name: "Ok", handle: "ok" } } }) { id }
    }`);
    expect(parentInvalid.errors[0].extensions.code).toBe("VALIDATION_FAILED");

    // Two mutation fields: the second fails, so the first isn't saved either.
    const twoFields = await graphql(`mutation {
      first: createAuthor(data: { name: "One", handle: "one" }) { id }
      second: createAuthor(data: { name: "${"y".repeat(25)}" }) { id }
    }`);
    expect(twoFields.data).toBeNull();

    expect(await entryCount()).toBe(before);
    const audit = await t.run(async (ctx) =>
      (await ctx.db.query("auditLog").collect()).filter((row) => row.action === "entry.create"),
    );
    expect(audit).toEqual([]);
  });

  it("needs the token permission of each nested change", async () => {
    const t = newBackend();
    const { graphql, entryCount, owner, environmentId } = await setup(t, [
      "content:read",
      "content:create",
    ]);
    const updateOnly = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "Editor",
      permissions: ["content:read", "content:update"],
      stages: ["DRAFT"],
    });
    const created = await graphql(`mutation { createArticle(data: { title: "A" }) { id } }`);
    const before = await entryCount();
    const response = await t.fetch("/graphql", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${updateOnly.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query: `mutation { updateArticle(where: { id: "${created.data.createArticle.id}" }, data: {
          title: "B", author: { create: { name: "New", handle: "new" } }
        }) { id } }`,
      }),
    });
    const body = await response.json();
    expect(body.errors[0].extensions.code).toBe("FORBIDDEN");
    expect(await entryCount()).toBe(before);
    const title = await graphql(
      `{ article(where: { id: "${created.data.createArticle.id}" }, stage: DRAFT) { title } }`,
    );
    expect(title.data.article.title).toBe("A");
  });
});

describe("nested operations and field access", () => {
  it("refuse nested operations on a hidden reference field before any lookup", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId, graphql, newAuthor } = await setup(t);
    const bob = await newAuthor("bob");
    const other = await newAuthor("other");
    const created = await graphql(
      `mutation { createArticle(data: { title: "Secret", author: { connect: { id: "${bob}" } } }) { id } }`,
    );
    const articleId = created.data.createArticle.id as string;
    const roleId = await owner.mutation(api.roles.create, {
      projectId,
      name: "No authors",
      permissions: WRITE,
      fieldAccess: [{ modelId: "mdl_article", fieldId: "fld_r_author", access: "hidden" }],
    });
    const { token } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "Restricted",
      permissions: WRITE,
      stages: ["DRAFT"],
      roleId,
    });
    const restricted = async (query: string) =>
      await (
        await t.fetch("/graphql", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ query }),
        })
      ).json();
    const probe = (id: string) =>
      restricted(`mutation {
        updateArticle(where: { id: "${articleId}" }, data: {
          author: { update: { where: { id: "${id}" }, data: {} } }
        }) { id }
      }`);
    const hit = await probe(bob);
    const miss = await probe(other);
    // The same refusal whether or not the id is the referenced one.
    expect(hit.errors[0].extensions.code).toBe("FORBIDDEN");
    expect(miss.errors[0].message).toBe(hit.errors[0].message);
    expect(hit.errors[0].message).toContain("hidden");
  });
});
