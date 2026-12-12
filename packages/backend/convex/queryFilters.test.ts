import type { ModelDef } from "@tessera-cms/core";
import { describe, expect, it } from "vitest";
import {
  type Backend,
  changeSchema,
  field,
  newBackend,
  postModel,
  setupProject,
} from "../test/setup";
import { api } from "./_generated/api";

const POST = postModel.id;

const component = (id: string, apiId: string, fields: ModelDef["fields"]): ModelDef => ({
  id,
  apiId,
  pluralApiId: `${apiId}List`,
  displayName: apiId,
  kind: "component",
  fields,
});

/** A rich text document of one paragraph: plain text, then bold text. */
const doc = (plain: string, bold = "") => ({
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: [
        { type: "text", text: plain },
        ...(bold ? [{ type: "text", text: bold, marks: [{ type: "bold" }] }] : []),
      ],
    },
  ],
});

/**
 * Post (from the test setup) plus searchable rich text `content`, a string list `tags`, an
 * `seo` component and a `blocks` list of Hero and Quote components; none of these filterable.
 * Entries are published, and an API token reads PUBLISHED over GraphQL and REST.
 */
async function setup(t: Backend) {
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(owner, environmentId, [
    {
      op: "createModel",
      model: component("mdl_seo", "Seo", [
        field({ id: "fld_meta", apiId: "metaTitle", type: "string" }),
        field({ id: "fld_noindex", apiId: "noIndex", type: "boolean" }),
      ]),
    },
    {
      op: "createModel",
      model: component("mdl_hero", "Hero", [
        field({ id: "fld_heading", apiId: "heading", type: "string" }),
      ]),
    },
    {
      op: "createModel",
      model: component("mdl_quote", "Quote", [
        field({ id: "fld_quote", apiId: "text", type: "text" }),
        field({ id: "fld_by", apiId: "author", type: "string" }),
      ]),
    },
    { op: "createModel", model: postModel },
    {
      op: "addField",
      modelId: POST,
      field: field({ id: "fld_content", apiId: "content", type: "richText", searchable: true }),
    },
    {
      op: "addField",
      modelId: POST,
      field: field({ id: "fld_tags", apiId: "tags", type: "string", list: true }),
    },
    {
      op: "addField",
      modelId: POST,
      field: field({
        id: "fld_seo",
        apiId: "seo",
        type: "component",
        config: { allowedComponentIds: ["mdl_seo"] },
      }),
    },
    {
      op: "addField",
      modelId: POST,
      field: field({
        id: "fld_blocks",
        apiId: "blocks",
        type: "component",
        list: true,
        config: { allowedComponentIds: ["mdl_hero", "mdl_quote"] },
      }),
    },
  ]);
  const post = async (data: Record<string, unknown>) => {
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data,
    });
    await owner.mutation(api.entries.publish, { entryId });
    return entryId;
  };
  const { token } = await owner.mutation(api.apiTokens.create, {
    environmentId,
    name: "Website",
    permissions: ["content:read"],
    stages: ["PUBLISHED"],
  });
  return { ...project, post, token };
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
    rest: async (where: unknown, orderBy = "title_ASC") => {
      const query = new URLSearchParams({ where: JSON.stringify(where), orderBy });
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

describe("API filter extensions", () => {
  it("filter text ignoring case, rich text as plain text, and lists by value and length", async () => {
    const t = newBackend();
    const { post, token } = await setup(t);
    await post({
      title: "Hello World",
      body: "Morning NEWS digest",
      content: doc("Hello ", "world"),
      tags: ["news", "tech"],
    });
    await post({ title: "Goodbye", body: "evening", content: doc("Farewell"), tags: ["news"] });
    await post({ title: "Third", tags: [] });
    const reader = client(t, token);

    const result = await reader.graphql(`{
      containsI: posts(where: { title_contains_i: "hello" }, orderBy: title_ASC) { title }
      startsI: posts(where: { title_starts_with_i: "GOOD" }, orderBy: title_ASC) { title }
      endsI: posts(where: { title_ends_with_i: "WORLD" }, orderBy: title_ASC) { title }
      notContainsI: posts(where: { title_not_contains_i: "O" }, orderBy: title_ASC) { title }
      text: posts(where: { body_contains_i: "news" }, orderBy: title_ASC) { title }
      richText: posts(where: { content_contains: "Hello world" }, orderBy: title_ASC) { title }
      richTextI: posts(where: { content_contains_i: "FAREWELL" }, orderBy: title_ASC) { title }
      richTextNot: posts(where: { content_not_contains_i: "hello" }, orderBy: title_ASC) { title }
      some: posts(where: { tags_contains_some: ["tech"] }, orderBy: title_ASC) { title }
      all: posts(where: { tags_contains_all: ["news", "tech"] }, orderBy: title_ASC) { title }
      none: posts(where: { tags_contains_none: ["news"] }, orderBy: title_ASC) { title }
      empty: posts(where: { tags_length: 0 }, orderBy: title_ASC) { title }
      several: posts(where: { tags_length_gt: 1 }, orderBy: title_ASC) { title }
      fewer: posts(where: { tags_length_lt: 2 }, orderBy: title_ASC) { title }
    }`);
    expect(result.errors).toBeUndefined();
    expect(titles(result.data)).toEqual({
      containsI: ["Hello World"],
      startsI: ["Goodbye"],
      endsI: ["Hello World"],
      notContainsI: ["Third"],
      text: ["Hello World"],
      // The bold "world" is a text node of its own; the plain text joins it.
      richText: ["Hello World"],
      richTextI: ["Goodbye"],
      richTextNot: ["Goodbye", "Third"],
      some: ["Hello World"],
      all: ["Hello World"],
      none: ["Third"],
      empty: ["Third"],
      several: ["Hello World"],
      fewer: ["Goodbye", "Third"],
    });

    expect(await reader.rest({ title_starts_with_i: "good" })).toEqual(["Goodbye"]);
    expect(await reader.rest({ content_contains_i: "farewell" })).toEqual(["Goodbye"]);
    expect(await reader.rest({ tags_contains_some: ["news"], tags_length_lt: 2 })).toEqual([
      "Goodbye",
    ]);
    expect(await reader.rest({ tags_length: "two" })).toEqual({ status: 400, code: "BAD_REQUEST" });
  });

  it("filter component fields by their fields, and block lists by component", async () => {
    const t = newBackend();
    const { post, token } = await setup(t);
    await post({
      title: "Launch",
      seo: { component: "Seo", data: { metaTitle: "Launch Day", noIndex: false } },
      blocks: [
        { component: "Hero", data: { heading: "Big news" } },
        { component: "Quote", data: { text: "Wise words", author: "Ada" } },
      ],
    });
    await post({
      title: "Quiet",
      blocks: [{ component: "Quote", data: { text: "Only a quote", author: "Bo" } }],
    });
    await post({ title: "Empty", blocks: [] });
    const reader = client(t, token);

    const result = await reader.graphql(`{
      seo: posts(where: { seo: { metaTitle_contains_i: "launch" } }, orderBy: title_ASC) { title }
      seoFlag: posts(where: { seo: { noIndex: false } }, orderBy: title_ASC) { title }
      noSeo: posts(where: { seo: null }, orderBy: title_ASC) { title }
      hero: posts(where: { blocks_some: { Hero: { heading_contains: "Big" } } }, orderBy: title_ASC) { title }
      quoteBy: posts(where: { blocks_some: { Quote: { author: "Bo" } } }, orderBy: title_ASC) { title }
      either: posts(where: { blocks_some: { Hero: { heading: "Nope" }, Quote: { author_in: ["Bo"] } } }, orderBy: title_ASC) { title }
      anyBlock: posts(where: { blocks_some: {} }, orderBy: title_ASC) { title }
      onlyQuotes: posts(where: { blocks_every: { Quote: {} } }, orderBy: title_ASC) { title }
      noHero: posts(where: { blocks_none: { Hero: {} } }, orderBy: title_ASC) { title }
      long: posts(where: { blocks_length_gt: 1 }, orderBy: title_ASC) { title }
    }`);
    expect(result.errors).toBeUndefined();
    expect(titles(result.data)).toEqual({
      seo: ["Launch"],
      seoFlag: ["Launch"],
      noSeo: ["Empty", "Quiet"],
      hero: ["Launch"],
      quoteBy: ["Quiet"],
      either: ["Quiet"],
      anyBlock: ["Launch", "Quiet"],
      onlyQuotes: ["Empty", "Quiet"],
      noHero: ["Empty", "Quiet"],
      long: ["Launch"],
    });

    expect(await reader.rest({ blocks_some: { Hero: { heading_contains_i: "BIG" } } })).toEqual([
      "Launch",
    ]);
    expect(await reader.rest({ seo: { metaTitle_starts_with: "Launch" } })).toEqual(["Launch"]);
    expect(await reader.rest({ blocks_some: { Banner: {} } })).toEqual({
      status: 400,
      code: "BAD_REQUEST",
    });
    expect(await reader.rest({ seo: { nope: 1 } })).toEqual({ status: 400, code: "BAD_REQUEST" });

    // The OpenAPI document describes the same keys.
    const response = await t.fetch("/rest/v1/openapi.json", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const { components, paths } = await response.json();
    const where = paths["/posts"].get.parameters.find(
      (parameter: { name: string }) => parameter.name === "where",
    );
    expect(where.content["application/json"].schema).toEqual({
      $ref: "#/components/schemas/PostWhere",
    });
    expect(components.schemas.PostWhere.properties).toMatchObject({
      _search: { type: "string" },
      title_contains_i: { type: "string" },
      content_contains: { type: "string" },
      tags_contains_all: { type: "array", items: { type: "string" } },
      tags_length: { type: "integer" },
      seo: { $ref: "#/components/schemas/SeoWhere" },
      blocks_some: { $ref: "#/components/schemas/PostBlocksComponentWhere" },
    });
    expect(components.schemas.PostBlocksComponentWhere.properties).toEqual({
      Hero: { $ref: "#/components/schemas/HeroWhere" },
      Quote: { $ref: "#/components/schemas/QuoteWhere" },
    });
    expect(components.schemas.QuoteWhere.properties).toHaveProperty("author_in");
  });

  it("search the searchable fields, combined with other filters", async () => {
    const t = newBackend();
    const { post, token } = await setup(t);
    await post({ title: "Launch party", body: "Rockets and cake", publishedOn: "2026-03-01" });
    await post({ title: "Launch notes", body: "Checklist", publishedOn: "2025-12-01" });
    await post({ title: "Garden", body: "Roses", content: doc("Tulips in ", "spring") });
    const reader = client(t, token);

    const result = await reader.graphql(`{
      relevance: posts(where: { _search: "launch" }) { title }
      ordered: posts(where: { _search: "launch" }, orderBy: title_ASC) { title }
      filtered: posts(where: { _search: "launch", publishedOn_gt: "2026-01-01" }) { title }
      everyWord: posts(where: { _search: "LAUNCH rockets" }) { title }
      prefix: posts(where: { _search: "gard" }) { title }
      richText: posts(where: { _search: "tulips" }) { title }
      unique: posts(where: { _search: "cake", slug: "launch-party" }) { title }
      nested: posts(where: { OR: [{ _search: "roses" }, { slug: "launch-notes" }] }, orderBy: title_ASC) { title }
    }`);
    expect(result.errors).toBeUndefined();
    expect(titles(result.data)).toEqual({
      // Without orderBy, the search index's order: convex-test ranks hits by insertion.
      relevance: ["Launch party", "Launch notes"],
      ordered: ["Launch notes", "Launch party"],
      filtered: ["Launch party"],
      // Words from the localized title and the neutral body both count.
      everyWord: ["Launch party"],
      prefix: ["Garden"],
      richText: ["Garden"],
      unique: ["Launch party"],
      nested: ["Garden", "Launch notes"],
    });

    const tooMany = await reader.graphql(
      `{ posts(where: { _search: "${"word ".repeat(17)}" }) { title } }`,
    );
    expect(tooMany.errors[0].extensions.code).toBe("BAD_REQUEST");

    expect(await reader.rest({ _search: "rock", publishedOn_lt: "2027-01-01" })).toEqual([
      "Launch party",
    ]);
    expect(await reader.rest({ _search: 5 })).toEqual({ status: 400, code: "BAD_REQUEST" });
  });

  it("refuse filters no index narrows past 1,000 entries, with QUERY_TOO_BROAD", async () => {
    const t = newBackend();
    const { post, token } = await setup(t);
    const entryId = await post({ title: "Budget", body: "Crowded" });
    // 1,000 more published documents of the model, as if it had 1,001 entries.
    await t.run(async (ctx) => {
      const original = await ctx.db
        .query("entryDocuments")
        .withIndex("by_entry_stage_locale", (q) =>
          q.eq("entryId", entryId).eq("stage", "PUBLISHED").eq("locale", "*"),
        )
        .unique();
      if (!original) throw new Error("no published document");
      const { _id, _creationTime, ...copy } = original;
      for (let index = 0; index < 1000; index++) await ctx.db.insert("entryDocuments", copy);
    });
    const reader = client(t, token);

    const scanned = await reader.graphql(
      `{ posts(where: { title_contains_i: "budget" }) { title } }`,
    );
    expect(scanned.errors[0].extensions.code).toBe("QUERY_TOO_BROAD");
    const searched = await reader.graphql(`{ posts(where: { _search: "crowded" }) { title } }`);
    expect(searched.errors[0].extensions.code).toBe("QUERY_TOO_BROAD");
    expect(await reader.rest({ blocks_length: 0 })).toEqual({
      status: 400,
      code: "QUERY_TOO_BROAD",
    });

    // An indexed filter narrows the candidates first; the others are checked on those.
    const indexed = await reader.graphql(
      `{ posts(where: { slug: "budget", title_contains_i: "BUDGET" }) { title } }`,
    );
    expect(indexed.data.posts).toEqual([{ title: "Budget" }]);
  });

  it("keep content rules: unreadable entries and hidden fields don't match", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId, post } = await setup(t);
    const roleId = await owner.mutation(api.roles.create, {
      projectId,
      name: "Visible posts",
      permissions: ["content:read"],
      contentRules: [
        {
          actions: ["read"],
          modelIds: [POST],
          where: [{ fieldId: "fld_slug", op: "in", value: ["visible"] }],
        },
      ],
      fieldAccess: [{ modelId: POST, fieldId: "fld_body", access: "hidden" }],
    });
    const { token } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "Restricted",
      permissions: ["content:read"],
      stages: ["PUBLISHED"],
      roleId,
    });
    await post({ title: "Visible", body: "secret rocket" });
    await post({ title: "Other thing", body: "rocket" });
    const reader = client(t, token);

    const result = await reader.graphql(`{
      hiddenText: posts(where: { _search: "rocket" }) { title }
      shownText: posts(where: { _search: "visible" }) { title }
      unreadable: posts(where: { title_contains_i: "THING" }) { title }
    }`);
    expect(result.errors).toBeUndefined();
    expect(titles(result.data)).toEqual({
      hiddenText: [],
      shownText: ["Visible"],
      unreadable: [],
    });
    const hidden = await reader.graphql(
      `{ posts(where: { body_contains_i: "rocket" }) { title } }`,
    );
    expect(hidden.errors[0].extensions.code).toBe("BAD_REQUEST");
    expect(await reader.rest({ body_contains: "rocket" })).toEqual({
      status: 400,
      code: "BAD_REQUEST",
    });
  });
});
