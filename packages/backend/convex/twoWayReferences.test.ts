import { MAX_INVERSE_EDIT_ENTRIES, type ModelDef, newId, type SchemaOp } from "@tessera-cms/core";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addMember,
  type Backend,
  changeSchema,
  errorCode,
  field,
  newBackend,
  setupProject,
  signUp,
} from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

/**
 * Two-way references (MOD-06, docs/SCHEMA.md): the owning field stores the links, the inverse
 * field reads them back and writes through the owning entries.
 */

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const inverseOf = (modelId: string, fieldId: string) => ({
  allowedModelIds: [modelId],
  inverseOf: { modelId, fieldId },
});

const profile: ModelDef = {
  id: "mdl_profile",
  apiId: "Profile",
  pluralApiId: "Profiles",
  displayName: "Profile",
  kind: "model",
  fields: [
    field({ id: "fld_pr_bio", apiId: "bio", type: "string" }),
    // 1:1 with Author.profile.
    field({
      id: "fld_pr_author",
      apiId: "author",
      type: "reference",
      config: inverseOf("mdl_author", "fld_a_profile"),
    }),
  ],
};
const author: ModelDef = {
  id: "mdl_author",
  apiId: "Author",
  pluralApiId: "Authors",
  displayName: "Author",
  kind: "model",
  titleFieldId: "fld_a_name",
  fields: [
    field({ id: "fld_a_name", apiId: "name", type: "string", filterable: true }),
    field({
      id: "fld_a_profile",
      apiId: "profile",
      type: "reference",
      config: { allowedModelIds: ["mdl_profile"] },
    }),
    // n:1 with Post.author: an author has many posts.
    field({
      id: "fld_a_posts",
      apiId: "posts",
      type: "reference",
      list: true,
      config: inverseOf("mdl_post", "fld_p_author"),
    }),
    // One side of the union Post.related.
    field({
      id: "fld_a_related",
      apiId: "relatedPosts",
      type: "reference",
      list: true,
      config: inverseOf("mdl_post", "fld_p_related"),
    }),
  ],
};
const tag: ModelDef = {
  id: "mdl_tag",
  apiId: "Tag",
  pluralApiId: "Tags",
  displayName: "Tag",
  kind: "model",
  fields: [
    field({ id: "fld_t_name", apiId: "name", type: "string" }),
    // n:m with Post.tags.
    field({
      id: "fld_t_posts",
      apiId: "posts",
      type: "reference",
      list: true,
      config: inverseOf("mdl_post", "fld_p_tags"),
    }),
    // The other side of the union: a tag is featured in one post (1:n).
    field({
      id: "fld_t_featured",
      apiId: "featuredIn",
      type: "reference",
      config: inverseOf("mdl_post", "fld_p_related"),
    }),
  ],
};
const post: ModelDef = {
  id: "mdl_post",
  apiId: "Post",
  pluralApiId: "Posts",
  displayName: "Post",
  kind: "model",
  titleFieldId: "fld_p_title",
  fields: [
    field({ id: "fld_p_title", apiId: "title", type: "string", filterable: true }),
    field({ id: "fld_p_kind", apiId: "kind", type: "string", filterable: true }),
    field({ id: "fld_p_secret", apiId: "secret", type: "boolean", filterable: true }),
    field({
      id: "fld_p_author",
      apiId: "author",
      type: "reference",
      config: { allowedModelIds: ["mdl_author"] },
    }),
    field({
      id: "fld_p_tags",
      apiId: "tags",
      type: "reference",
      list: true,
      validations: { maxItems: 2 },
      config: { allowedModelIds: ["mdl_tag"] },
    }),
    field({
      id: "fld_p_related",
      apiId: "related",
      type: "reference",
      list: true,
      config: { allowedModelIds: ["mdl_author", "mdl_tag"] },
    }),
  ],
};

async function errorData(promise: Promise<unknown>): Promise<Record<string, unknown>> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ConvexError) return error.data;
    throw error;
  }
  throw new Error("expected the call to fail");
}

async function setup(t: Backend) {
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(
    owner,
    environmentId,
    [profile, author, tag, post].map((model): SchemaOp => ({ op: "createModel", model })),
  );
  await owner.mutation(api.environments.updateLocales, {
    environmentId,
    defaultLocale: "en",
    locales: [
      { code: "en", displayName: "English", fallbacks: [] },
      { code: "de", displayName: "German", fallbacks: ["en"] },
    ],
  });
  const create = (modelApiId: string, data: Record<string, unknown>) =>
    owner.mutation(api.entries.create, { environmentId, modelApiId, data });
  const { token } = await owner.mutation(api.apiTokens.create, {
    environmentId,
    name: "Site",
    permissions: ["content:read", "content:create", "content:update", "content:delete"],
    stages: ["DRAFT", "PUBLISHED"],
  });
  const graphql = async (query: string, bearer = token) => {
    const response = await t.fetch("/graphql", {
      method: "POST",
      headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query }),
    });
    return await response.json();
  };
  const rest = async (path: string, init: RequestInit = {}) => {
    const response = await t.fetch(`/rest/v1/${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    });
    return { status: response.status, body: await response.json() };
  };
  /** What an inverse field holds, as the owner reads it. */
  const held = async (entryId: Id<"entries">, name: string, stage = "DRAFT") =>
    (await owner.query(api.inverseLinks.list, { entryId, field: name, stage })).ids;
  const draft = async (entryId: Id<"entries">) =>
    (await owner.query(api.entries.get, { entryId, stage: "DRAFT", locale: "en" }))?.data;
  return { ...project, create, graphql, rest, held, draft, token };
}

describe("two-way references", () => {
  it("reads the inverse side per stage, in every locale, from the owning entries", async () => {
    const t = newBackend();
    const { owner, create, graphql, rest, held, draft } = await setup(t);
    const ada = await create("Author", { name: "Ada" });
    const first = await create("Post", { title: "First", kind: "news", author: ada });
    const second = await create("Post", { title: "Second", kind: "guide", author: ada });

    // The latest link first; nothing is stored on the inverse side.
    expect(await held(ada, "posts")).toEqual([second, first]);
    expect(await draft(ada)).toEqual({ name: "Ada" });
    expect(await held(ada, "posts", "PUBLISHED")).toEqual([]);

    await owner.mutation(api.entries.publish, { entryId: ada });
    await owner.mutation(api.entries.publish, { entryId: first });
    expect(await held(ada, "posts", "PUBLISHED")).toEqual([first]);

    const published = await graphql(
      "{ authors { name posts { title author { name } } } posts { title } }",
    );
    expect(published.data.authors).toEqual([
      { name: "Ada", posts: [{ title: "First", author: { name: "Ada" } }] },
    ]);
    // References aren't localized: every locale of the stage reads the same links.
    const german = await graphql(
      "{ authors(stage: DRAFT, locales: [de, en]) { posts(orderBy: title_ASC) { title } } }",
    );
    expect(german.data.authors[0].posts).toEqual([{ title: "First" }, { title: "Second" }]);

    // The draft changes; the published side keeps what was published.
    await owner.mutation(api.entries.update, {
      entryId: first,
      locale: "en",
      data: { author: null },
    });
    expect(await held(ada, "posts")).toEqual([second]);
    expect(await held(ada, "posts", "PUBLISHED")).toEqual([first]);
    await owner.mutation(api.entries.unpublish, { entryId: first });
    expect(await held(ada, "posts", "PUBLISHED")).toEqual([]);

    // REST: ids, or the entries with `populate`.
    const plain = await rest(`authors/${ada}?stage=DRAFT`);
    expect(plain.body.data.fields.posts).toEqual([second]);
    const populated = await rest(`authors/${ada}?stage=DRAFT&populate=1`);
    expect(populated.body.data.fields.posts[0].fields.title).toBe("Second");
  });

  it("pages, orders, filters and counts an inverse list in GraphQL", async () => {
    const t = newBackend();
    const { create, graphql } = await setup(t);
    const ada = await create("Author", { name: "Ada" });
    const bob = await create("Author", { name: "Bob" });
    for (const [title, kind, writer] of [
      ["A", "news", ada],
      ["B", "guide", ada],
      ["C", "news", ada],
      ["D", "news", bob],
    ] as const) {
      await create("Post", { title, kind, author: writer });
    }
    const result = await graphql(`{
      author(where: { id: "${ada}" }, stage: DRAFT) {
        news: posts(where: { kind: "news" }, orderBy: title_DESC) { title }
        page: posts(orderBy: title_ASC, first: 1, skip: 1) { title }
        postsConnection(orderBy: title_ASC, first: 2) {
          aggregate { count }
          pageInfo { hasNextPage endCursor }
          edges { node { title } }
        }
      }
    }`);
    expect(result.errors).toBeUndefined();
    const { news, page, postsConnection } = result.data.author;
    expect(news).toEqual([{ title: "C" }, { title: "A" }]);
    expect(page).toEqual([{ title: "B" }]);
    expect(postsConnection.aggregate.count).toBe(3);
    expect(postsConnection.pageInfo.hasNextPage).toBe(true);
    expect(postsConnection.edges).toEqual([{ node: { title: "A" } }, { node: { title: "B" } }]);
    const next = await graphql(`{
      author(where: { id: "${ada}" }, stage: DRAFT) {
        posts(orderBy: title_ASC, first: 2, after: "${postsConnection.pageInfo.endCursor}") { title }
      }
    }`);
    expect(next.data.author.posts).toEqual([{ title: "C" }]);

    // Reference filters on the inverse side, driven from the owning entries.
    const filtered = await graphql(`{
      some: authors(stage: DRAFT, where: { posts_some: { title: "D" } }) { name }
      none: authors(stage: DRAFT, where: { posts_none: { kind: "guide" } }) { name }
      every: authors(stage: DRAFT, where: { posts_every: { kind: "news" } }) { name }
    }`);
    expect(filtered.errors).toBeUndefined();
    expect(filtered.data.some).toEqual([{ name: "Bob" }]);
    expect(filtered.data.none).toEqual([{ name: "Bob" }]);
    expect(filtered.data.every).toEqual([{ name: "Bob" }]);
  });

  it("covers 1:1, n:m and union pairs, each inverse on its own model", async () => {
    const t = newBackend();
    const { owner, create, graphql, held, draft } = await setup(t);
    const bio = await create("Profile", { bio: "Writes" });
    const ada = await create("Author", { name: "Ada", profile: bio });
    const bob = await create("Author", { name: "Bob" });
    const web = await create("Tag", { name: "Web" });
    const css = await create("Tag", { name: "CSS" });
    const one = await create("Post", { title: "One", tags: [web, css], related: [ada, web] });
    const two = await create("Post", { title: "Two", tags: [web] });

    // 1:1: the profile reads its author; a second author can't take it.
    expect(await held(bio, "author")).toEqual([ada]);
    const taken = await errorData(
      owner.mutation(api.entries.update, { entryId: bob, locale: "en", data: { profile: bio } }),
    );
    expect(taken).toMatchObject({
      code: "VALIDATION_FAILED",
      details: { errors: [{ path: "profile", code: "cardinality" }] },
    });
    // From the profile's side, giving it to Bob takes it from Ada: its field holds one entry.
    expect(
      await owner.mutation(api.inverseLinks.update, {
        entryId: bio,
        field: "author",
        locale: "en",
        connect: [bob],
        disconnect: [],
      }),
    ).toEqual([ada, bob]);
    expect((await draft(ada))?.profile).toBeNull();
    expect((await draft(bob))?.profile).toBe(bio);

    // n:m.
    expect(await held(web, "posts")).toEqual([two, one]);
    expect(await held(css, "posts")).toEqual([one]);
    // Union: each model the field allows has its own inverse, reading only its own links.
    expect(await held(ada, "relatedPosts")).toEqual([one]);
    expect(await held(web, "featuredIn")).toEqual([one]);
    const union = await graphql(`{
      tags(stage: DRAFT, where: { featuredIn: { title: "One" } }) { name featuredIn { title } }
      authors(stage: DRAFT, where: { relatedPosts_some: {} }) { name relatedPosts { title } }
    }`);
    expect(union.errors).toBeUndefined();
    expect(union.data.tags).toEqual([{ name: "Web", featuredIn: { title: "One" } }]);
    expect(union.data.authors).toEqual([{ name: "Ada", relatedPosts: [{ title: "One" }] }]);
  });

  it("edits from the inverse side save the owning entries, through any API", async () => {
    const t = newBackend();
    const { owner, create, graphql, rest, held, draft } = await setup(t);
    const ada = await create("Author", { name: "Ada" });
    const bob = await create("Author", { name: "Bob" });
    const one = await create("Post", { title: "One", author: bob });
    const two = await create("Post", { title: "Two" });
    const before = await owner.query(api.entries.get, {
      entryId: ada,
      stage: "DRAFT",
      locale: "en",
    });

    // The Studio's mutation: connecting moves a post that had another author.
    await owner.mutation(api.inverseLinks.update, {
      entryId: ada,
      field: "posts",
      locale: "en",
      connect: [one, two],
      disconnect: [],
    });
    expect((await draft(one))?.author).toBe(ada);
    expect((await draft(two))?.author).toBe(ada);
    expect(await held(bob, "posts")).toEqual([]);
    // The entry edited isn't written: only the owning entries change.
    const after = await owner.query(api.entries.get, {
      entryId: ada,
      stage: "DRAFT",
      locale: "en",
    });
    expect(after?.updatedAt).toBe(before?.updatedAt);

    // A plain value (the Studio's save, REST, MCP) replaces what the field holds.
    await owner.mutation(api.entries.update, {
      entryId: ada,
      locale: "en",
      data: { name: "Ada L.", posts: [two] },
    });
    expect(await held(ada, "posts")).toEqual([two]);
    expect((await draft(one))?.author).toBeNull();
    expect((await draft(ada))?.name).toBe("Ada L.");
    const patched = await rest(`authors/${bob}?stage=DRAFT`, {
      method: "PATCH",
      body: JSON.stringify({ posts: [one] }),
    });
    expect(patched.status).toBe(200);
    expect((await draft(one))?.author).toBe(bob);

    // GraphQL nested operations on the inverse side.
    const nested = await graphql(`mutation {
      updateAuthor(where: { id: "${ada}" }, data: { posts: {
        disconnect: [{ id: "${two}" }]
        connect: [{ where: { id: "${one}" } }]
        create: [{ title: "Three" }]
      } }) { posts(orderBy: title_ASC) { title } }
    }`);
    expect(nested.errors).toBeUndefined();
    expect(nested.data.updateAuthor.posts).toEqual([{ title: "One" }, { title: "Three" }]);
    expect((await draft(two))?.author).toBeNull();
    const set = await graphql(`mutation {
      updateAuthor(where: { id: "${ada}" }, data: { posts: { set: [{ id: "${two}" }] } }) {
        posts { title }
      }
      createAuthor(data: { name: "Cy", posts: { connect: [{ id: "${one}" }] } }) {
        posts { title }
      }
    }`);
    expect(set.errors).toBeUndefined();
    expect(set.data.updateAuthor.posts).toEqual([{ title: "Two" }]);
    expect(set.data.createAuthor.posts).toEqual([{ title: "One" }]);
  });

  it("refuses the whole edit when one owning entry can't be saved, and past the cap", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId, create, held, draft } = await setup(t);
    const web = await create("Tag", { name: "Web" });
    const css = await create("Tag", { name: "CSS" });
    const html = await create("Tag", { name: "HTML" });
    const free = await create("Post", { title: "Free" });
    const full = await create("Post", { title: "Full", tags: [css, html] });
    const connect = (entries: Id<"entries">[], client = owner) =>
      client.mutation(api.inverseLinks.update, {
        entryId: web,
        field: "posts",
        locale: "en",
        connect: entries,
        disconnect: [],
      });

    // Validation: "Full" already has its two tags, so nothing is saved, "Free" included.
    const invalid = await errorData(connect([free, full]));
    expect(invalid).toMatchObject({
      code: "VALIDATION_FAILED",
      details: { entryId: full, field: "posts", errors: [{ path: "posts" }] },
    });
    expect(await held(web, "posts")).toEqual([]);
    expect((await draft(free))?.tags).toBeUndefined();

    // A freeze on the owning model refuses it too.
    const freezeId = await owner.mutation(api.freezes.create, {
      environmentId,
      name: "Launch",
      actions: ["edit"],
      modelIds: ["mdl_post"],
      stages: [],
      exemptRoleKeys: [],
    });
    expect(await errorCode(connect([free]))).toBe("CONTENT_FROZEN");
    expect(await held(web, "posts")).toEqual([]);
    await owner.mutation(api.freezes.end, { freezeId });

    // A workflow step that locks one of the posts refuses the edit for all of them.
    const [open, locked] = [newId("wfs"), newId("wfs")];
    const step = { color: "#64748b", roleKeys: [], tokenIds: [], publishStages: [] };
    await owner.mutation(api.workflows.create, {
      environmentId,
      name: "Review",
      modelIds: ["mdl_post"],
      overrideRoleKeys: ["owner"],
      steps: [
        { ...step, id: open, apiId: "OPEN", name: "Open", editable: true },
        {
          ...step,
          id: locked,
          apiId: "LOCKED",
          name: "Locked",
          editable: false,
          returnToStepId: open,
        },
      ],
    });
    const other = await create("Post", { title: "Other" });
    await owner.mutation(api.workflows.move, { entryId: other, step: "LOCKED" });
    const editor = await addMember(t, projectId, "editor", "editor");
    expect(await errorCode(connect([free, other], editor))).toBe("WORKFLOW_LOCKED");
    expect(await held(web, "posts")).toEqual([]);
    await connect([free], editor);
    expect(await held(web, "posts")).toEqual([free]);

    // The cap: one edit changes at most MAX_INVERSE_EDIT_ENTRIES entries.
    const many = Array.from({ length: MAX_INVERSE_EDIT_ENTRIES + 1 }, (_, index) => `x${index}`);
    const capped = await errorData(
      owner.mutation(api.entries.update, { entryId: web, locale: "en", data: { posts: many } }),
    );
    expect(capped).toMatchObject({
      code: "VALIDATION_FAILED",
      details: { limit: MAX_INVERSE_EDIT_ENTRIES },
    });
    expect(await held(web, "posts")).toEqual([free]);

    // Only entries of the owning model can be connected.
    expect(await errorCode(connect([css]))).toBe("VALIDATION_FAILED");
    // A viewer can't edit from either side.
    const viewer = await addMember(t, projectId, "viewer", "viewer");
    expect(await errorCode(connect([full], viewer))).toBe("FORBIDDEN");
    expect(
      await viewer.query(api.inverseLinks.list, { entryId: web, field: "posts", stage: "DRAFT" }),
    ).toMatchObject({ ids: [free] });
  });

  it("content rules hide unreadable entries on the inverse side and guard its edits", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId, create, graphql, held } = await setup(t);
    const ada = await create("Author", { name: "Ada" });
    const open = await create("Post", { title: "Open", secret: false, author: ada });
    const secret = await create("Post", { title: "Secret", secret: true, author: ada });
    const roleId = await owner.mutation(api.roles.create, {
      projectId,
      name: "Desk",
      permissions: ["content:read", "content:update"],
      contentRules: [
        { actions: ["read", "update"], modelIds: ["mdl_author"] },
        {
          actions: ["read", "update"],
          modelIds: ["mdl_post"],
          where: [{ fieldId: "fld_p_secret", op: "eq", value: false }],
        },
      ],
    });
    const desk = await signUp(t, "desk");
    await desk.mutation(api.instance.ensureMember, {});
    await t.run(async (ctx) => {
      await ctx.db.insert("projectMembers", { projectId, userId: desk.userId, roleId });
    });
    const listed = await desk.query(api.inverseLinks.list, {
      entryId: ada,
      field: "posts",
      stage: "DRAFT",
    });
    expect(listed.ids).toEqual([open]);

    const { token } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "Desk site",
      permissions: ["content:read"],
      stages: ["DRAFT"],
      roleId,
    });
    const read = await graphql(
      `{ authors(stage: DRAFT) { posts { title } postsConnection { aggregate { count } } }
         hidden: authors(stage: DRAFT, where: { posts_some: { title: "Secret" } }) { name } }`,
      token,
    );
    expect(read.errors).toBeUndefined();
    expect(read.data.authors).toEqual([
      { posts: [{ title: "Open" }], postsConnection: { aggregate: { count: 1 } } },
    ]);
    expect(read.data.hidden).toEqual([]);
    const response = await t.fetch(`/rest/v1/authors/${ada}?stage=DRAFT`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect((await response.json()).data.fields.posts).toEqual([open]);

    // An entry the role can't update can't be disconnected from the inverse side either.
    const update = (disconnect: Id<"entries">[]) =>
      desk.mutation(api.inverseLinks.update, {
        entryId: ada,
        field: "posts",
        locale: "en",
        connect: [],
        disconnect,
      });
    expect(await errorCode(update([open, secret]))).toBe("FORBIDDEN");
    expect(await held(ada, "posts")).toEqual([secret, open]);
    await update([open]);
    expect(await held(ada, "posts")).toEqual([secret]);
  });

  it("deleting, trashing and restoring an entry updates the other side; copies keep pairs", async () => {
    const t = newBackend();
    const { owner, create, held } = await setup(t);
    const ada = await create("Author", { name: "Ada" });
    const one = await create("Post", { title: "One", author: ada });
    await create("Post", { title: "Two", author: ada });

    // A duplicate of the owning entry links too; one of the inverse side links nothing.
    const copy = await owner.mutation(api.entryCopies.duplicate, { entryId: one });
    expect((await held(ada, "posts")).length).toBe(3);
    const twin = await owner.mutation(api.entryCopies.duplicate, { entryId: ada });
    expect(await held(twin, "posts")).toEqual([]);

    await owner.mutation(api.entries.remove, { entryId: one });
    expect(await held(ada, "posts")).not.toContain(one);
    expect((await held(ada, "posts")).length).toBe(2);
    await owner.mutation(api.trash.restore, { entryId: one, published: false });
    expect(await held(ada, "posts")).toContain(one);
    expect(await held(ada, "posts")).toContain(copy);

    // Deleting the inverse-side entry leaves the posts pointing at a missing entry: none linked.
    await owner.mutation(api.entries.remove, { entryId: ada });
    await owner.mutation(api.trash.restore, { entryId: ada, published: false });
    expect((await held(ada, "posts")).length).toBe(3);
  });

  it("webhooks and CDN purges name the entries whose inverse side a publish changes", async () => {
    const t = newBackend();
    const { owner, environmentId, create } = await setup(t);
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        return new Response("ok");
      }),
    );
    await owner.mutation(api.webhooks.create, {
      environmentId,
      name: "Revalidate",
      url: "https://site.example.com/api/revalidate",
      enabled: true,
      events: ["entry.publish", "entry.unpublish"],
      modelIds: ["mdl_post"],
      stages: [],
      includePayload: false,
    });
    const ada = await create("Author", { name: "Ada" });
    const bob = await create("Author", { name: "Bob" });
    const one = await create("Post", { title: "One", author: ada });
    await owner.mutation(api.entries.publish, { entryId: one });
    await owner.mutation(api.entries.update, { entryId: one, locale: "en", data: { author: bob } });
    await owner.mutation(api.entries.publish, { entryId: one });
    await owner.mutation(api.entries.unpublish, { entryId: one });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const tags = bodies.map((body) => [body.type, body.cacheTags]);
    const own = [`entry:${one}`, "m:mdl_post"];
    expect(tags).toContainEqual(["entry.publish", [...own, `entry:${ada}`]]);
    expect(tags).toContainEqual(["entry.publish", [...own, `entry:${ada}`, `entry:${bob}`]]);
    expect(tags).toContainEqual(["entry.unpublish", [...own, `entry:${bob}`]]);
  });

  it("schema changes: destructive ops need confirmation and leave the links consistent", async () => {
    const t = newBackend();
    const { owner, environmentId, create, graphql, draft } = await setup(t);
    const ada = await create("Author", { name: "Ada" });
    const one = await create("Post", { title: "One", author: ada });
    const run = () => t.finishAllScheduledFunctions(vi.runAllTimers);

    // Deleting the inverse field converts the pair to a one-way reference: the links stay.
    const dropInverse: SchemaOp[] = [
      { op: "deleteField", modelId: "mdl_author", fieldId: "fld_a_posts" },
    ];
    expect(await errorCode(changeSchema(owner, environmentId, dropInverse))).toBe(
      "CONFIRMATION_REQUIRED",
    );
    await changeSchema(owner, environmentId, dropInverse, true);
    await run();
    expect((await draft(one))?.author).toBe(ada);
    expect((await graphql("{ authors(stage: DRAFT) { posts { title } } }")).errors).toBeDefined();

    // Adding it again reads the links that were there all along.
    await changeSchema(owner, environmentId, [
      {
        op: "addField",
        modelId: "mdl_author",
        field: field({
          id: "fld_a_posts2",
          apiId: "articles",
          type: "reference",
          list: true,
          config: inverseOf("mdl_post", "fld_p_author"),
        }),
      },
    ]);
    const again = await graphql("{ authors(stage: DRAFT) { articles { title } } }");
    expect(again.data.authors).toEqual([{ articles: [{ title: "One" }] }]);

    // Deleting the owning field deletes its inverse with it, and the links.
    const dropOwner: SchemaOp[] = [
      { op: "deleteField", modelId: "mdl_post", fieldId: "fld_p_author" },
    ];
    expect(await errorCode(changeSchema(owner, environmentId, dropOwner))).toBe(
      "CONFIRMATION_REQUIRED",
    );
    await changeSchema(owner, environmentId, dropOwner, true);
    await run();
    const { snapshot } = await owner.query(api.models.getSnapshot, { environmentId });
    const fields = (id: string) =>
      snapshot.models.find((model) => model.id === id)?.fields.map((f) => f.apiId);
    expect(fields("mdl_author")).toEqual(["name", "profile", "relatedPosts"]);
    expect(fields("mdl_post")).not.toContain("author");
    expect(await draft(one)).toEqual({ title: "One" });
    // An inverse can't be declared for a field that doesn't reference its model.
    expect(
      await errorCode(
        changeSchema(owner, environmentId, [
          {
            op: "addField",
            modelId: "mdl_profile",
            field: field({
              id: "fld_pr_posts",
              apiId: "posts",
              type: "reference",
              list: true,
              config: inverseOf("mdl_post", "fld_p_tags"),
            }),
          },
        ]),
      ),
    ).toBe("INVALID_SCHEMA");
  });
});
