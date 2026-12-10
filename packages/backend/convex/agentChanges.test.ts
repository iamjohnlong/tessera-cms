import { describe, expect, it } from "vitest";
import { changeSchema, errorCode, newBackend, postModel, setupProject } from "../test/setup";
import { api } from "./_generated/api";

/** Agent changes (AI-10, lib/agentChanges.ts): tagged in history, audit and activity; undoable. */
describe("agent changes", () => {
  async function setup() {
    const t = newBackend();
    const project = await setupProject(t);
    const { owner, environmentId } = project;
    await changeSchema(owner, environmentId, [{ op: "createModel", model: postModel }]);
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "Hello", body: "Mine", rating: 1 },
    });
    return { t, ...project, entryId };
  }

  it("records an agent's save on its own, and undoes it through the write path", async () => {
    const { t, owner, entryId, projectId } = await setup();
    await owner.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: { body: "Written by the Copilot", rating: 5 },
      agentFields: ["body", "rating"],
    });
    // A person's own save afterwards doesn't merge into the agent's row.
    await owner.mutation(api.entries.update, { entryId, locale: "en", data: { title: "Hi" } });

    const history = await owner.query(api.entries.draftHistory, { entryId });
    const agentRow = history.find((row) => row.agent);
    expect(agentRow?.agent).toEqual({ fields: ["body", "rating"], undone: false });
    expect(history.filter((row) => !row.agent).length).toBeGreaterThan(0);

    const result = await owner.mutation(api.agentChanges.undo, {
      changeId: agentRow?._id ?? ("" as never),
    });
    expect(result).toMatchObject({ restored: { body: "Mine", rating: 1 }, skipped: [] });
    const draft = await owner.query(api.entries.get, { entryId, stage: "DRAFT", locale: "en" });
    expect(draft?.data).toMatchObject({ title: "Hi", body: "Mine", rating: 1 });
    expect(
      (await owner.query(api.entries.draftHistory, { entryId })).find((row) => row.agent)?.agent
        ?.undone,
    ).toBe(true);
    expect(
      await errorCode(
        owner.mutation(api.agentChanges.undo, { changeId: agentRow?._id ?? ("" as never) }),
      ),
    ).toBe("CONFLICT");

    const actions = await t.run(async (ctx) =>
      (await ctx.db.query("auditLog").collect())
        .filter((row) => row.projectId === projectId)
        .map((row) => row.action),
    );
    expect(actions).toEqual(expect.arrayContaining(["entry.agentEdit", "entry.agentUndo"]));
    const feed = await t.run(async (ctx) =>
      (await ctx.db.query("activity").collect()).map((row) => row.action),
    );
    expect(feed).toEqual(expect.arrayContaining(["entry.agentEdit", "entry.agentUndo"]));
  });

  it("keeps fields someone changed after the agent", async () => {
    const { owner, entryId } = await setup();
    await owner.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: { body: "Agent body", rating: 4 },
      agentFields: ["body", "rating"],
    });
    await owner.mutation(api.entries.update, { entryId, locale: "en", data: { rating: 3 } });
    const [row] = (await owner.query(api.entries.draftHistory, { entryId })).filter(
      (candidate) => candidate.agent,
    );
    const result = await owner.mutation(api.agentChanges.undo, {
      changeId: row?._id ?? ("" as never),
    });
    expect(result.restored).toEqual({ body: "Mine" });
    expect(result.skipped).toEqual(["rating"]);
    const draft = await owner.query(api.entries.get, { entryId, stage: "DRAFT", locale: "en" });
    expect(draft?.data).toMatchObject({ body: "Mine", rating: 3 });
  });

  it("tags MCP edits as an agent's", async () => {
    const { t, owner, environmentId, entryId } = await setup();
    const { token } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "Agent",
      permissions: ["content:read", "content:update"],
      stages: ["DRAFT"],
    });
    const response = await t.fetch("/mcp", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "update_entry",
          arguments: { model: "Post", id: entryId, data: { rating: 9 } },
        },
      }),
    });
    expect((await response.json()).result.isError).toBe(false);
    const row = (await owner.query(api.entries.draftHistory, { entryId })).find(
      (candidate) => candidate.agent,
    );
    expect(row).toMatchObject({ byToken: true, agent: { fields: ["rating"], undone: false } });
  });
});
