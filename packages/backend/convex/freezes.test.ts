import type { ModelDef } from "@tessera-cms/core";
import type { FunctionArgs } from "convex/server";
import { ConvexError } from "convex/values";
import { afterEach, describe, expect, it, vi } from "vitest";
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

const pageModel: ModelDef = {
  id: "mdl_page",
  apiId: "Page",
  pluralApiId: "Pages",
  displayName: "Page",
  kind: "model",
  fields: [field({ id: "fld_heading", apiId: "heading", type: "string" })],
};

async function setup(t: Backend) {
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(owner, environmentId, [
    { op: "createModel", model: postModel },
    { op: "createModel", model: pageModel },
  ]);
  const post = await owner.mutation(api.entries.create, {
    environmentId,
    modelApiId: "Post",
    data: { title: "Hello" },
  });
  const page = await owner.mutation(api.entries.create, {
    environmentId,
    modelApiId: "Page",
    data: { heading: "Home" },
  });
  const freeze = (fields: Partial<FunctionArgs<typeof api.freezes.create>>) =>
    owner.mutation(api.freezes.create, {
      environmentId,
      name: "Launch freeze",
      actions: ["publish"],
      modelIds: [],
      stages: [],
      exemptRoleKeys: [],
      ...fields,
    });
  return { ...project, post, page, freeze };
}

/** The `data` of a ConvexError thrown by `promise`. */
async function errorData(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ConvexError) return error.data;
    throw error;
  }
  throw new Error("expected the call to fail");
}

afterEach(() => {
  vi.useRealTimers();
});

describe("content freeze", () => {
  it("blocks what it covers, for the models it covers, and nothing else", async () => {
    const t = newBackend();
    const { owner, post, page, freeze } = await setup(t);
    await freeze({ actions: ["publish"], modelIds: ["mdl_post"] });

    const refused = await errorData(owner.mutation(api.entries.publish, { entryId: post }));
    expect(refused).toMatchObject({
      code: "CONTENT_FROZEN",
      message: "Publishing is frozen until it's ended (Launch freeze)",
      details: { name: "Launch freeze", action: "publish", endsAt: null, canOverride: false },
    });
    // Editing Post and publishing Page aren't frozen.
    await owner.mutation(api.entries.update, { entryId: post, locale: "en", data: { body: "x" } });
    await owner.mutation(api.entries.publish, { entryId: page });
  });

  it("blocks editing, creating and deleting drafts, and unpublishing only in its stages", async () => {
    const t = newBackend();
    const { owner, environmentId, post, page, freeze } = await setup(t);
    await owner.mutation(api.entries.publish, { entryId: page });
    await freeze({ actions: ["edit", "unpublish"], stages: ["PUBLISHED"] });

    const blocked = [
      owner.mutation(api.entries.update, { entryId: post, locale: "en", data: { body: "x" } }),
      owner.mutation(api.entries.create, { environmentId, modelApiId: "Post", data: {} }),
      owner.mutation(api.entries.remove, { entryId: post }),
      owner.mutation(api.entries.unpublish, { entryId: page }),
    ];
    for (const call of blocked) expect(await errorCode(call)).toBe("CONTENT_FROZEN");
    // Publishing isn't frozen.
    await owner.mutation(api.entries.publish, { entryId: post });

    // Bulk actions report frozen entries one by one.
    const bulk = await owner.mutation(api.entries.bulk, {
      entryIds: [post, page],
      action: { type: "unpublish" },
    });
    expect(bulk.succeeded).toEqual([]);
    expect(bulk.failed.map((row) => row.message)).toEqual([
      "Unpublishing is frozen until it's ended (Launch freeze)",
      "Unpublishing is frozen until it's ended (Launch freeze)",
    ]);
  });

  it("lets exempt roles through after an override with a note, audited", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId, post, freeze } = await setup(t);
    const editor = await addMember(t, projectId, "editor", "editor");
    const freezeId = await freeze({ exemptRoleKeys: ["owner"] });

    expect(await errorData(owner.mutation(api.entries.publish, { entryId: post }))).toMatchObject({
      code: "CONTENT_FROZEN",
      details: { canOverride: true },
    });
    expect(
      await errorCode(editor.mutation(api.freezes.override, { freezeId, note: "Hotfix" })),
    ).toBe("FORBIDDEN");
    expect(await errorCode(owner.mutation(api.freezes.override, { freezeId, note: " " }))).toBe(
      "VALIDATION_FAILED",
    );
    await owner.mutation(api.freezes.override, { freezeId, note: "Typo on the launch page" });
    await owner.mutation(api.entries.publish, { entryId: post });
    // The override is the owner's alone.
    expect(await errorCode(editor.mutation(api.entries.publish, { entryId: post }))).toBe(
      "CONTENT_FROZEN",
    );

    const [listed] = await owner.query(api.freezes.list, { environmentId });
    expect(listed).toMatchObject({ canOverride: true, overrideUntil: expect.any(Number) });

    const log = await t.run((ctx) =>
      ctx.db
        .query("auditLog")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .collect(),
    );
    expect(log.filter((row) => row.action.startsWith("freeze."))).toMatchObject([
      { action: "freeze.create" },
      { action: "freeze.override", details: { note: "Typo on the launch page" } },
      { action: "freeze.bypass", details: { action: "publish", entryId: post } },
    ]);
  });

  it("is in force only between its start and end", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const now = Date.UTC(2026, 11, 24, 9);
    vi.setSystemTime(now);
    const t = newBackend();
    const { owner, post, freeze } = await setup(t);
    await freeze({ startsAt: now + 60_000, endsAt: now + 3_600_000 });

    // Not started yet.
    await owner.mutation(api.entries.publish, { entryId: post });
    vi.setSystemTime(now + 120_000);
    expect(await errorData(owner.mutation(api.entries.publish, { entryId: post }))).toMatchObject({
      message: "Publishing is frozen until 2026-12-24 10:00 UTC (Launch freeze)",
      details: { endsAt: now + 3_600_000 },
    });
    vi.setSystemTime(now + 3_600_000);
    await owner.mutation(api.entries.publish, { entryId: post });
  });

  it("can be ended early, edited and deleted by settings writers only", async () => {
    const t = newBackend();
    const { owner, projectId, post, freeze } = await setup(t);
    const editor = await addMember(t, projectId, "editor", "editor");
    const freezeId = await freeze({});
    expect(await errorCode(editor.mutation(api.freezes.end, { freezeId }))).toBe("FORBIDDEN");
    expect(await errorCode(freeze({ actions: [] }))).toBe("VALIDATION_FAILED");
    expect(await errorCode(freeze({ stages: ["DRAFT"] }))).toBe("VALIDATION_FAILED");
    expect(await errorCode(freeze({ startsAt: 10, endsAt: 5 }))).toBe("VALIDATION_FAILED");

    await owner.mutation(api.freezes.end, { freezeId });
    await owner.mutation(api.entries.publish, { entryId: post });
    await owner.mutation(api.freezes.remove, { freezeId });
    expect(await t.run((ctx) => ctx.db.get(freezeId))).toBeNull();
  });

  it("returns CONTENT_FROZEN through GraphQL and REST mutations", async () => {
    const t = newBackend();
    const { owner, environmentId, post, freeze } = await setup(t);
    await freeze({});
    const { token } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "Importer",
      permissions: ["content:read", "content:update", "content:publish"],
      stages: ["DRAFT", "PUBLISHED"],
    });
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

    const graphql = await t.fetch("/graphql", {
      method: "POST",
      headers,
      body: JSON.stringify({
        query: `mutation ($id: ID) { publishPost(where: { id: $id }) { id } }`,
        variables: { id: post },
      }),
    });
    const body = await graphql.json();
    expect(body.errors[0]).toMatchObject({
      message: "Publishing is frozen until it's ended (Launch freeze)",
      extensions: { code: "CONTENT_FROZEN" },
    });

    const rest = await t.fetch(`/rest/v1/posts/${post}/publish`, { method: "POST", headers });
    expect(rest.status).toBe(423);
    expect((await rest.json()).error).toMatchObject({ code: "CONTENT_FROZEN" });
  });
});
