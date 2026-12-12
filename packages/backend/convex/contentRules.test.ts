import type { ContentRule, FieldAccess } from "@tessera-cms/core";
import { ConvexError } from "convex/values";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  type Backend,
  changeSchema,
  errorCode,
  field,
  newBackend,
  postModel,
  type SessionClient,
  setupProject,
  signUp,
} from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

const POST = postModel.id;
const READ_WRITE = ["content:read", "content:create", "content:update", "content:publish"];

/** Demo project with en + de, Post (plus a localized `category`) and Page. */
async function setup(t: Backend) {
  const project = await setupProject(t);
  const { owner, environmentId, projectId } = project;
  await owner.mutation(api.environments.updateLocales, {
    environmentId,
    defaultLocale: "en",
    locales: [
      { code: "en", displayName: "English", fallbacks: [] },
      { code: "de", displayName: "German", fallbacks: ["en"] },
    ],
  });
  await changeSchema(owner, environmentId, [
    { op: "createModel", model: postModel },
    {
      op: "addField",
      modelId: POST,
      field: field({ id: "fld_category", apiId: "category", type: "string", localized: true }),
    },
    {
      op: "createModel",
      model: {
        id: "mdl_page",
        apiId: "Page",
        pluralApiId: "Pages",
        displayName: "Page",
        kind: "model",
        fields: [field({ id: "fld_heading", apiId: "heading", type: "string" })],
      },
    },
  ]);
  /** A Post with English and German content, as the owner. */
  const post = async (en: Record<string, unknown>, de: Record<string, unknown>) => {
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      locale: "en",
      data: en,
    });
    await owner.mutation(api.entries.update, { entryId, locale: "de", data: de });
    return entryId;
  };
  const role = (
    name: string,
    permissions: string[],
    contentRules?: ContentRule[],
    fieldAccess?: FieldAccess[],
  ) =>
    owner.mutation(api.roles.create, {
      projectId,
      name,
      permissions,
      ...(contentRules ? { contentRules } : {}),
      ...(fieldAccess ? { fieldAccess } : {}),
    });
  return { ...project, post, role };
}

/** Signs up `username` and makes them a member holding `roleId`. */
async function member(
  t: Backend,
  projectId: Id<"projects">,
  roleId: Id<"roles">,
  username: string,
): Promise<SessionClient> {
  const client = await signUp(t, username);
  await client.mutation(api.instance.ensureMember, {});
  await t.run(async (ctx) => {
    await ctx.db.insert("projectMembers", { projectId, userId: client.userId, roleId });
  });
  return client;
}

/** The ConvexError data `promise` fails with. */
async function errorData(promise: Promise<unknown>): Promise<Record<string, unknown>> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ConvexError) return error.data;
    throw error;
  }
  throw new Error("expected the call to fail");
}

/** A REST and GraphQL client for an API token. */
function apiClient(t: Backend, token: string) {
  return {
    rest: async (path: string) => {
      const response = await t.fetch(`/rest/v1/${path}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return { status: response.status, body: await response.json() };
    },
    graphql: async (query: string) => {
      const response = await t.fetch("/graphql", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
      });
      return await response.json();
    },
  };
}

describe("content rules", () => {
  it("limit a role to one model and locale for create, update and publish", async () => {
    const t = newBackend();
    const { environmentId, projectId, post, role } = await setup(t);
    const roleId = await role("German posts", READ_WRITE, [
      { actions: ["create", "update", "publish"], modelIds: [POST], locales: ["de"] },
    ]);
    const editor = await member(t, projectId, roleId, "german");

    const create = (modelApiId: string, locale: string, data: Record<string, unknown>) =>
      editor.mutation(api.entries.create, { environmentId, modelApiId, locale, data });
    const mine = await create("Post", "de", { title: "Hallo" });
    expect(await errorCode(create("Post", "en", { title: "Hello" }))).toBe("FORBIDDEN");
    expect(await errorCode(create("Page", "de", { heading: "Seite" }))).toBe("FORBIDDEN");

    await editor.mutation(api.entries.update, { entryId: mine, locale: "de", data: { body: "x" } });
    await editor.mutation(api.entries.publish, { entryId: mine });

    const both = await post({ title: "Hello" }, { title: "Hallo" });
    await editor.mutation(api.entries.update, { entryId: both, locale: "de", data: { rating: 2 } });
    const updateEn = editor.mutation(api.entries.update, {
      entryId: both,
      locale: "en",
      data: { title: "Changed" },
    });
    expect(await errorData(updateEn)).toMatchObject({
      code: "FORBIDDEN",
      details: { action: "update", locale: "en" },
    });
    await editor.mutation(api.entries.publish, { entryId: both, locales: ["de"] });
    expect(
      await errorCode(editor.mutation(api.entries.publish, { entryId: both, locales: ["en"] })),
    ).toBe("FORBIDDEN");
    // Every locale by default, so English too.
    expect(await errorCode(editor.mutation(api.entries.publish, { entryId: both }))).toBe(
      "FORBIDDEN",
    );
  });

  it("evaluate where conditions on localized fields in the locale acted on", async () => {
    const t = newBackend();
    const { environmentId, projectId, post, role } = await setup(t);
    const roleId = await role("News desk", READ_WRITE, [
      {
        actions: ["read", "update"],
        modelIds: [POST],
        where: [{ fieldId: "fld_category", op: "eq", value: "News" }],
      },
    ]);
    const desk = await member(t, projectId, roleId, "desk");
    const entryId = await post(
      { title: "Election", category: "News" },
      { title: "Wahl", category: "Sport" },
    );
    await post({ title: "Match", category: "Sport" }, { title: "Spiel", category: "Sport" });

    await desk.mutation(api.entries.update, { entryId, locale: "en", data: { rating: 3 } });
    expect(
      await errorCode(
        desk.mutation(api.entries.update, { entryId, locale: "de", data: { rating: 3 } }),
      ),
    ).toBe("FORBIDDEN");
    // Nor can an edit move the entry out of the rule.
    expect(
      await errorCode(
        desk.mutation(api.entries.update, { entryId, locale: "en", data: { category: "Sport" } }),
      ),
    ).toBe("FORBIDDEN");

    const get = (locale: string) =>
      desk.query(api.entries.get, { entryId, stage: "DRAFT", locale });
    expect((await get("en"))?.data).toMatchObject({ title: "Election" });
    expect(await get("de")).toBeNull();

    // The Studio list leaves out what the role can't read.
    const list = await desk.query(api.entries.list, {
      environmentId,
      modelApiId: "Post",
      stage: "DRAFT",
      locale: "en",
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(list.page.map((view) => view.data.title)).toEqual(["Election"]);
  });

  it("filter what a token with a restricted role reads over GraphQL and REST", async () => {
    const t = newBackend();
    const { owner, environmentId, post, role } = await setup(t);
    const roleId = await role(
      "News readers",
      ["content:read"],
      [
        {
          actions: ["read"],
          modelIds: [POST],
          where: [{ fieldId: "fld_category", op: "in", value: ["News"] }],
        },
      ],
      [{ modelId: POST, fieldId: "fld_body", access: "hidden" }],
    );
    for (const entryId of [
      await post({ title: "Election", category: "News", body: "Secret" }, { title: "Wahl" }),
      await post({ title: "Match", category: "Sport" }, { title: "Spiel" }),
    ]) {
      await owner.mutation(api.entries.publish, { entryId });
    }
    const { token } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "News site",
      permissions: ["content:read"],
      stages: ["PUBLISHED"],
      roleId,
    });
    const client = apiClient(t, token);

    const graphql = await client.graphql("{ posts { title body category } }");
    expect(graphql.data.posts).toEqual([{ title: "Election", body: null, category: "News" }]);
    // Entries the role can't read don't match filters either.
    const filtered = await client.graphql(`{ posts(where: { title: "Match" }) { title } }`);
    expect(filtered.data.posts).toEqual([]);

    const rest = await client.rest("posts");
    expect(rest.body.data).toHaveLength(1);
    expect(rest.body.data[0].fields.title).toBe("Election");
    expect(rest.body.data[0].fields).not.toHaveProperty("body");
    const sport = await owner.query(api.entries.list, {
      environmentId,
      modelApiId: "Post",
      stage: "PUBLISHED",
      locale: "en",
      paginationOpts: { numItems: 10, cursor: null },
    });
    const matchId = sport.page.find((view) => view.data.title === "Match")?.id;
    expect((await client.rest(`posts/${matchId}`)).status).toBe(404);
  });

  it("hide fields from Studio reads and versions, and lock read-only ones", async () => {
    const t = newBackend();
    const { projectId, post, role } = await setup(t);
    const roleId = await role(
      "Copy editor",
      READ_WRITE,
      [],
      [
        { modelId: POST, fieldId: "fld_body", access: "hidden" },
        { modelId: POST, fieldId: "fld_rating", access: "readOnly" },
      ],
    );
    const editor = await member(t, projectId, roleId, "copy");
    const entryId = await post({ title: "Hello", body: "Secret", rating: 4 }, { title: "Hallo" });

    const view = await editor.query(api.entries.get, { entryId, stage: "DRAFT", locale: "en" });
    expect(view?.data).toMatchObject({ title: "Hello", rating: 4 });
    expect(view?.data).not.toHaveProperty("body");

    const update = (data: Record<string, unknown>) =>
      editor.mutation(api.entries.update, { entryId, locale: "en", data });
    expect(await errorData(update({ title: "Hi", rating: 5 }))).toMatchObject({
      code: "FORBIDDEN",
      details: { field: "rating" },
    });
    expect(await errorData(update({ body: "Leak" }))).toMatchObject({
      details: { field: "body", access: "hidden" },
    });
    // Sending a read-only field unchanged, or leaving it out, is fine.
    await update({ title: "Hi", rating: 4 });
    await update({ title: "Hey" });

    await editor.mutation(api.entries.publish, { entryId });
    const version = await editor.query(api.versions.data, {
      entryId,
      locale: "en",
      ref: { kind: "revision", revision: 1, stage: "PUBLISHED" },
    });
    expect(version).toMatchObject({ title: "Hey", rating: 4 });
    expect(version).not.toHaveProperty("body");
    expect(await editor.query(api.contentAccess.forEntry, { entryId, locale: "en" })).toMatchObject(
      { fields: { body: "hidden", rating: "readOnly" }, update: true, publish: ["PUBLISHED"] },
    );
  });

  it("report a changed draft only to those who can read the whole draft", async () => {
    const t = newBackend();
    const { owner, projectId, post, role } = await setup(t);
    const entryId = await post({ title: "Hello", body: "Public" }, { title: "Hallo" });
    await owner.mutation(api.entries.publish, { entryId });
    // The draft must be saved later than the publish: move the clock instead of waiting.
    vi.useFakeTimers({ now: Date.now() + 1000 });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    await owner.mutation(api.entries.update, { entryId, locale: "en", data: { body: "Draft" } });
    const changedFor = async (client: SessionClient) =>
      (await client.query(api.entries.get, { entryId, stage: "PUBLISHED", locale: "en" }))?.changed;
    expect(await changedFor(owner)).toBe(true);

    const publishedOnly = await role(
      "Published readers",
      ["content:read"],
      [{ actions: ["read"], stages: ["PUBLISHED"] }],
    );
    expect(await changedFor(await member(t, projectId, publishedOnly, "live"))).toBe(false);
    const bodyHidden = await role(
      "Body hidden",
      ["content:read"],
      [],
      [{ modelId: POST, fieldId: "fld_body", access: "hidden" }],
    );
    expect(await changedFor(await member(t, projectId, bodyHidden, "nobody"))).toBe(false);
  });

  it("never let anyone hand out more than they have", async () => {
    const t = newBackend();
    const { environmentId, projectId, role } = await setup(t);
    const leadRole = await role(
      "Lead",
      ["content:read", "content:update", "members:manage", "settings:write"],
      [{ actions: ["update"], locales: ["de"] }],
      [{ modelId: POST, fieldId: "fld_body", access: "hidden" }],
    );
    const lead = await member(t, projectId, leadRole, "lead");
    const create = (contentRules: ContentRule[], fieldAccess: FieldAccess[]) =>
      lead.mutation(api.roles.create, {
        projectId,
        name: `Role ${Math.random()}`,
        permissions: ["content:read", "content:update"],
        contentRules,
        fieldAccess,
      });
    const hiddenBody: FieldAccess[] = [{ modelId: POST, fieldId: "fld_body", access: "hidden" }];
    expect(await errorCode(create([], hiddenBody))).toBe("FORBIDDEN");
    expect(
      await errorCode(create([{ actions: ["update"], locales: ["de", "en"] }], hiddenBody)),
    ).toBe("FORBIDDEN");
    expect(await errorCode(create([{ actions: ["update"], locales: ["de"] }], []))).toBe(
      "FORBIDDEN",
    );
    // Narrower than the lead's own: one model, German, body hidden.
    await create([{ actions: ["update"], locales: ["de"], modelIds: [POST] }], hiddenBody);

    // Nor a system role, nor a token that ignores the lead's rules.
    const roles = await lead.query(api.roles.list, { projectId });
    const contributor = roles.find((candidate) => candidate.key === "contributor");
    expect(
      await errorCode(
        lead.mutation(api.invitations.create, { projectId, roleId: contributor?._id ?? leadRole }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await errorCode(
        lead.mutation(api.apiTokens.create, {
          environmentId,
          name: "Escape",
          permissions: ["content:read", "content:update"],
          stages: ["DRAFT"],
        }),
      ),
    ).toBe("FORBIDDEN");
    await lead.mutation(api.apiTokens.create, {
      environmentId,
      name: "Same as me",
      permissions: ["content:read", "content:update"],
      stages: ["DRAFT"],
      roleId: leadRole,
    });
  });

  it("let a member duplicate, leaving fields they can't change at their initial value", async () => {
    const t = newBackend();
    const { projectId, post, role } = await setup(t);
    const roleId = await role(
      "Copy editor",
      READ_WRITE,
      [],
      [
        { modelId: POST, fieldId: "fld_body", access: "hidden" },
        { modelId: POST, fieldId: "fld_rating", access: "readOnly" },
      ],
    );
    const editor = await member(t, projectId, roleId, "copier");
    const entryId = await post(
      { title: "Hello", body: "Secret", rating: 4, category: "News" },
      { title: "Hallo", category: "Nachrichten" },
    );
    const copyId = await editor.mutation(api.entryCopies.duplicate, { entryId });
    const copy = await t.run(async (ctx) =>
      ctx.db
        .query("entryDocuments")
        .withIndex("by_entry_stage_locale", (q) => q.eq("entryId", copyId).eq("stage", "DRAFT"))
        .collect(),
    );
    const en = copy.find((doc) => doc.locale === "en")?.data;
    expect(en).toMatchObject({ fld_title: expect.any(String), fld_category: "News" });
    expect(copy.some((doc) => "fld_body" in doc.data)).toBe(false);
    expect(copy.find((doc) => doc.locale === "*")?.data.fld_rating ?? null).toBeNull();
    expect(copy.map((doc) => doc.locale).sort()).toEqual(["*", "de", "en"]);
  });

  it("count only readable entries on the project home", async () => {
    const t = newBackend();
    const { owner, environmentId, projectId, post, role } = await setup(t);
    const news = await post({ title: "Election", category: "News" }, { title: "Wahl" });
    await post({ title: "Match", category: "Sport" }, { title: "Spiel" });
    await owner.mutation(api.entries.publish, { entryId: news });
    const roleId = await role(
      "News readers",
      ["content:read"],
      [
        {
          actions: ["read"],
          modelIds: [POST],
          where: [{ fieldId: "fld_category", op: "eq", value: "News" }],
        },
      ],
    );
    const reader = await member(t, projectId, roleId, "reader");
    const stats = (client: SessionClient) =>
      client
        .query(api.dashboard.overview, { environmentId })
        .then((overview) => overview.models.find((model) => model.apiId === "Post"));
    expect(await stats(owner)).toMatchObject({ total: 2, published: 1, draft: 1 });
    expect(await stats(reader)).toMatchObject({ total: 1, published: 1, draft: 0 });
    const overview = await reader.query(api.dashboard.overview, { environmentId });
    expect(overview.recent.map((item) => item.title)).toEqual(["Election"]);
  });

  it("are checked against the schema", async () => {
    const t = newBackend();
    const { role } = await setup(t);
    expect(
      await errorCode(
        role("Bad", ["content:read"], [{ actions: ["read"], modelIds: ["mdl_missing"] }]),
      ),
    ).toBe("VALIDATION_FAILED");
    expect(
      await errorCode(
        role(
          "Bad",
          ["content:read"],
          [{ actions: ["read"], where: [{ fieldId: "fld_category", op: "eq", value: "News" }] }],
        ),
      ),
    ).toBe("VALIDATION_FAILED");
    expect(
      await errorCode(
        role(
          "Bad",
          ["content:read"],
          [
            {
              actions: ["read"],
              modelIds: [POST],
              where: [{ fieldId: "fld_rating", op: "eq", value: "five" }],
            },
          ],
        ),
      ),
    ).toBe("VALIDATION_FAILED");
  });
});
