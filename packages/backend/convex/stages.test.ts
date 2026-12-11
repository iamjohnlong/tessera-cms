import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Backend,
  changeSchema,
  errorCode,
  newBackend,
  postModel,
  type SessionClient,
  setupProject,
  signUp,
} from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** A project with the Post model and a QA stage. */
async function setupStages(t: Backend) {
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(owner, environmentId, [{ op: "createModel", model: postModel }]);
  await owner.mutation(api.stages.create, {
    environmentId,
    apiId: "QA",
    displayName: "QA",
    color: "#D97706",
  });
  const post = (title: string, slug?: string) =>
    owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: slug ? { title, slug } : { title },
    });
  return { ...project, post };
}

/** Signs up `username` and makes them a member holding `roleId`. */
async function memberWithRole(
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

describe("custom stages", () => {
  it("are created, checked, renamed, recolored and reordered", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setupStages(t);

    expect(
      await errorCode(
        owner.mutation(api.stages.create, {
          environmentId,
          apiId: "qa",
          displayName: "QA",
          color: "#000000",
        }),
      ),
    ).toBe("VALIDATION_FAILED");
    expect(
      await errorCode(
        owner.mutation(api.stages.create, {
          environmentId,
          apiId: "QA",
          displayName: "Again",
          color: "#000000",
        }),
      ),
    ).toBe("CONFLICT");
    expect(
      await errorCode(
        owner.mutation(api.stages.create, {
          environmentId,
          apiId: "STAGING",
          displayName: "Staging",
          color: "red",
        }),
      ),
    ).toBe("VALIDATION_FAILED");

    await owner.mutation(api.stages.create, {
      environmentId,
      apiId: "STAGING",
      displayName: "Staging",
      color: "#2563eb",
    });
    await owner.mutation(api.stages.update, {
      environmentId,
      apiId: "QA",
      displayName: "Quality",
      color: "#0d9488",
    });
    expect(
      await errorCode(
        owner.mutation(api.stages.reorder, {
          environmentId,
          apiIds: ["PUBLISHED", "DRAFT", "QA", "STAGING"],
        }),
      ),
    ).toBe("VALIDATION_FAILED");
    await owner.mutation(api.stages.reorder, {
      environmentId,
      apiIds: ["DRAFT", "QA", "STAGING", "PUBLISHED"],
    });

    const stages = await owner.query(api.stages.list, { environmentId });
    expect(
      stages.map(({ apiId, displayName, color, system }) => [apiId, displayName, color, system]),
    ).toEqual([
      ["DRAFT", "Draft", "#64748b", true],
      ["QA", "Quality", "#0d9488", false],
      ["STAGING", "Staging", "#2563eb", false],
      ["PUBLISHED", "Published", "#16a34a", true],
    ]);
    expect(
      await errorCode(
        owner.mutation(api.stages.remove, { environmentId, apiId: "PUBLISHED", confirm: true }),
      ),
    ).toBe("VALIDATION_FAILED");

    const audit = await t.run((ctx) => ctx.db.query("auditLog").collect());
    expect(audit.map((row) => row.action)).toEqual(
      expect.arrayContaining(["stage.create", "stage.update", "stage.reorder"]),
    );
  });

  it("receive the draft on publish, with versions, index rows and per-stage uniqueness", async () => {
    const t = newBackend();
    const { owner, environmentId, post } = await setupStages(t);
    const first = await post("Launch", "launch");
    const second = await post("Launch again", "launch");

    await owner.mutation(api.entries.publish, { entryId: first, toStage: "QA" });
    const inQa = await owner.query(api.entries.get, { entryId: first, stage: "QA", locale: "en" });
    expect(inQa).toMatchObject({ stage: "QA", data: { title: "Launch", slug: "launch" } });
    expect(inQa?.documentInStages).toEqual(["DRAFT", "QA"]);
    expect(
      await owner.query(api.entries.get, { entryId: first, stage: "PUBLISHED", locale: "en" }),
    ).toBeNull();
    expect(await owner.query(api.entries.versions, { entryId: first })).toMatchObject([
      { revision: 1, stage: "QA" },
      { revision: 1, stage: "QA" },
    ]);

    // Unique per stage: taken in QA, still free in PUBLISHED.
    expect(
      await errorCode(owner.mutation(api.entries.publish, { entryId: second, toStage: "QA" })),
    ).toBe("VALIDATION_FAILED");
    await owner.mutation(api.entries.publish, { entryId: second });

    const listed = await owner.query(api.entries.list, {
      environmentId,
      modelApiId: "Post",
      stage: "QA",
      locale: "en",
      paginationOpts: { numItems: 10, cursor: null },
      where: { field: "slug", op: "eq", value: "launch" },
    });
    expect(listed.page.map((entry) => entry.id)).toEqual([first]);
    expect((await owner.query(api.stages.list, { environmentId })).map((s) => s.entries)).toEqual([
      2, 1, 1,
    ]);

    await owner.mutation(api.entries.unpublish, { entryId: first, fromStage: "QA" });
    expect(
      await owner.query(api.entries.get, { entryId: first, stage: "QA", locale: "en" }),
    ).toBeNull();
    expect(
      await errorCode(owner.mutation(api.entries.unpublish, { entryId: first, fromStage: "NOPE" })),
    ).toBe("VALIDATION_FAILED");
  });

  it("are readable through GraphQL", async () => {
    const t = newBackend();
    const { owner, environmentId, post } = await setupStages(t);
    const entryId = await post("Review me", "review-me");
    await owner.mutation(api.entries.publish, { entryId, toStage: "QA" });
    const { token } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "QA site",
      permissions: ["content:read"],
      stages: ["QA"],
    });
    const request = async (query: string) => {
      const response = await t.fetch("/graphql", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
      });
      return await response.json();
    };

    expect(await request("{ posts(stage: QA) { title stage documentInStages } }")).toEqual({
      data: {
        posts: [{ title: "Review me", stage: "QA", documentInStages: ["DRAFT", "QA"] }],
      },
    });
    const denied = await request("{ posts(stage: PUBLISHED) { title } }");
    expect(denied.errors[0].extensions.code).toBe("FORBIDDEN");
  });

  it("are offered and usable in the MCP tools", async () => {
    const t = newBackend();
    const { owner, environmentId, post } = await setupStages(t);
    const entryId = await post("Via agent", "via-agent");
    const { token } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "Agent",
      permissions: ["content:read", "content:publish"],
      stages: ["DRAFT", "QA"],
    });
    const rpc = async (method: string, params: unknown) => {
      const response = await t.fetch("/mcp", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      return (await response.json()).result;
    };

    const { tools } = await rpc("tools/list", {});
    const publishTool = tools.find((tool: { name: string }) => tool.name === "publish_entry");
    expect(publishTool.inputSchema.properties.to.enum).toEqual(["QA"]);
    const published = await rpc("tools/call", {
      name: "publish_entry",
      arguments: { model: "Post", id: entryId, to: "QA" },
    });
    expect(published.isError).toBe(false);
    expect(
      await owner.query(api.entries.get, { entryId, stage: "QA", locale: "en" }),
    ).toMatchObject({ stage: "QA" });
  });

  it("limit a role to the stages it may publish to", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId, post } = await setupStages(t);
    const reviewerRole = await owner.mutation(api.roles.create, {
      projectId,
      name: "Reviewer",
      permissions: ["content:read", "content:update", "content:publish"],
      publishStages: ["QA"],
    });
    expect(
      (await owner.query(api.roles.list, { projectId })).find((role) => role._id === reviewerRole),
    ).toMatchObject({ publishStages: ["QA"] });
    const reviewer = await memberWithRole(t, projectId, reviewerRole, "reviewer");
    expect(await reviewer.query(api.stages.publishable, { environmentId })).toEqual(["QA"]);
    expect(await owner.query(api.stages.publishable, { environmentId })).toEqual([
      "PUBLISHED",
      "QA",
    ]);

    const entryId = await post("Gated", "gated");
    expect(await errorCode(reviewer.mutation(api.entries.publish, { entryId }))).toBe("FORBIDDEN");
    await reviewer.mutation(api.entries.publish, { entryId, toStage: "QA" });
    await reviewer.mutation(api.entries.unpublish, { entryId, fromStage: "QA" });

    await owner.mutation(api.entries.publish, { entryId });
    expect(await errorCode(reviewer.mutation(api.entries.unpublish, { entryId }))).toBe(
      "FORBIDDEN",
    );
    const bulk = await reviewer.mutation(api.entries.bulk, {
      entryIds: [entryId],
      action: { type: "unpublish", fromStage: "PUBLISHED" },
    });
    expect(bulk.succeeded).toEqual([]);
    expect(bulk.failed).toHaveLength(1);

    // Nobody hands out stages they can't publish to themselves.
    const lead = await owner.mutation(api.roles.create, {
      projectId,
      name: "Lead",
      permissions: ["members:manage", "content:read", "content:publish"],
      publishStages: ["QA"],
    });
    const leadClient = await memberWithRole(t, projectId, lead, "lead");
    expect(
      await errorCode(
        leadClient.mutation(api.roles.create, {
          projectId,
          name: "Everywhere",
          permissions: ["content:read", "content:publish"],
        }),
      ),
    ).toBe("FORBIDDEN");

    // Lifting the limit lets the role publish everywhere again.
    await owner.mutation(api.roles.update, {
      roleId: reviewerRole,
      name: "Reviewer",
      permissions: ["content:read", "content:update", "content:publish"],
    });
    await reviewer.mutation(api.entries.unpublish, { entryId });
  });

  it("need confirmation to delete while they hold entries, then purge them", async () => {
    const t = newBackend();
    const { owner, environmentId, post } = await setupStages(t);
    const entryId = await post("Doomed", "doomed");
    await owner.mutation(api.entries.publish, { entryId, toStage: "QA" });

    expect(
      await errorCode(
        owner.mutation(api.stages.remove, { environmentId, apiId: "QA", confirm: false }),
      ),
    ).toBe("CONFIRMATION_REQUIRED");
    await owner.mutation(api.stages.remove, { environmentId, apiId: "QA", confirm: true });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const { docs, indexRows, stages } = await t.run(async (ctx) => ({
      docs: await ctx.db
        .query("entryDocuments")
        .filter((q) => q.eq(q.field("stage"), "QA"))
        .collect(),
      indexRows: await ctx.db
        .query("fieldIndex")
        .filter((q) => q.eq(q.field("stage"), "QA"))
        .collect(),
      stages: (await ctx.db.get(environmentId))?.stages.map((stage) => stage.apiId),
    }));
    expect(docs).toEqual([]);
    expect(indexRows).toEqual([]);
    expect(stages).toEqual(["DRAFT", "PUBLISHED"]);
    expect(
      await owner.query(api.entries.get, { entryId, stage: "DRAFT", locale: "en" }),
    ).toMatchObject({ documentInStages: ["DRAFT"] });
  });
});

describe("token stage limits", () => {
  /** A token limited to DRAFT and QA, an entry published to PUBLISHED, and request helpers. */
  async function setupToken(t: Backend) {
    const project = await setupStages(t);
    const { owner, environmentId, post } = project;
    const entryId = await post("Live", "live");
    await owner.mutation(api.entries.publish, { entryId, toStage: "PUBLISHED" });
    const { token, tokenId } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "QA bot",
      permissions: ["content:read", "content:create", "content:update", "content:publish"],
      stages: ["DRAFT", "QA"],
    });
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    const graphql = async (query: string) =>
      await (
        await t.fetch("/graphql", { method: "POST", headers, body: JSON.stringify({ query }) })
      ).json();
    const post2 = (path: string, body: unknown) =>
      t.fetch(path, { method: "POST", headers, body: JSON.stringify(body) });
    const live = async () =>
      (await owner.query(api.entries.get, { entryId, stage: "PUBLISHED", locale: "en" })) !== null;
    return { ...project, entryId, tokenId, graphql, post2, live };
  }

  it("refuse GraphQL and REST unpublish outside the token's stages", async () => {
    const t = newBackend();
    const { entryId, graphql, post2, live } = await setupToken(t);
    const unpublished = await graphql(
      `mutation { unpublishPost(where: { id: "${entryId}" }, from: PUBLISHED) { id } }`,
    );
    expect(unpublished.errors[0].extensions.code).toBe("FORBIDDEN");
    const rest = await post2(`/rest/v1/posts/${entryId}/unpublish`, { from: "PUBLISHED" });
    expect(rest.status).toBe(403);
    expect(await live()).toBe(true);
  });

  it("refuse scheduling outside the stages, and recheck when the job runs", async () => {
    vi.setSystemTime(new Date("2026-06-01T10:00:00Z"));
    const t = newBackend();
    const { owner, entryId, tokenId, graphql } = await setupToken(t);
    const at = "2026-06-01T11:00:00Z";
    const outside = await graphql(
      `mutation { schedulePublishPost(where: { id: "${entryId}" }, to: PUBLISHED, at: "${at}") { id } }`,
    );
    expect(outside.errors[0].extensions.code).toBe("FORBIDDEN");
    const inside = await graphql(
      `mutation { schedulePublishPost(where: { id: "${entryId}" }, to: QA, at: "${at}") { id } }`,
    );
    const scheduleId = inside.data.schedulePublishPost.id as Id<"scheduledActions">;
    await t.run(async (ctx) => ctx.db.patch(tokenId as Id<"apiTokens">, { stages: ["DRAFT"] }));
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const row = await t.run(async (ctx) => ctx.db.get(scheduleId));
    expect(row?.status).toBe("failed");
    expect(row?.error?.code).toBe("FORBIDDEN");
    expect(await owner.query(api.entries.get, { entryId, stage: "QA", locale: "en" })).toBeNull();
  });

  it("refuse running a release with an item outside the token's stages", async () => {
    const t = newBackend();
    const { owner, environmentId, entryId, post2, live } = await setupToken(t);
    const releaseId = await owner.mutation(api.releases.create, { environmentId, name: "Pull" });
    await owner.mutation(api.releases.addItems, {
      releaseId,
      entryIds: [entryId],
      action: "unpublish",
      stage: "PUBLISHED",
    });
    const response = await post2("/management/v1/releases/run", { releaseId });
    expect(response.status).toBe(403);
    expect(JSON.stringify(await response.json())).toContain("PUBLISHED");
    expect(await live()).toBe(true);
  });
});
