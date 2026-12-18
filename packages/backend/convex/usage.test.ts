import { mockModel } from "@convex-dev/agent";
import { ConvexError } from "convex/values";
import { describe, expect, it, vi } from "vitest";
import {
  addMember,
  changeSchema,
  errorCode,
  newBackend,
  postModel,
  type SessionClient,
  setupProject,
} from "../test/setup";
import { api, internal } from "./_generated/api";
import { utcDay, utcMonth } from "./lib/aiBudgets";

// The mock answers every call with 3 input and 10 output tokens.
const model = mockModel({ content: [{ type: "text", text: JSON.stringify({ value: "Hello" }) }] });
vi.mock("./lib/ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./lib/ai")>()),
  aiModel: () => model,
}));

async function setup() {
  const t = newBackend();
  const project = await setupProject(t);
  await changeSchema(project.owner, project.environmentId, [
    { op: "createModel", model: postModel },
  ]);
  const suggest = (client: SessionClient = project.owner) =>
    client.action(api.assist.suggest, {
      environmentId: project.environmentId,
      modelApiId: "Post",
      fieldApiId: "title",
      action: "improve",
      value: "Hi",
      context: {},
    });
  const budget = (limits: {
    monthlyTokens?: number;
    userDailyTokens?: number;
    userPerMinute?: number;
  }) =>
    project.owner.mutation(api.aiUsage.saveBudget, {
      projectId: project.projectId,
      monthlyTokens: limits.monthlyTokens ?? null,
      userDailyTokens: limits.userDailyTokens ?? null,
      agentMonthlyTokens: null,
      userPerMinute: limits.userPerMinute ?? null,
    });
  return { t, ...project, suggest, budget };
}

/** The ConvexError `data` a call fails with. */
async function failure(promise: Promise<unknown>): Promise<Record<string, unknown>> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ConvexError && typeof error.data === "object") return error.data;
    throw error;
  }
  throw new Error("expected the call to fail");
}

describe("AI metering", () => {
  it("records each call's tokens, rolled up per day, feature and person", async () => {
    const { t, owner, projectId, suggest } = await setup();
    await suggest();
    await suggest();
    const { events, daily, month } = await t.run(async (ctx) => ({
      events: await ctx.db.query("aiUsageEvents").collect(),
      daily: await ctx.db.query("aiUsageDaily").collect(),
      month: await ctx.db
        .query("aiUsageTotals")
        .withIndex("by_scope", (q) =>
          q.eq("projectId", projectId).eq("period", utcMonth(Date.now())).eq("scope", "project"),
        )
        .unique(),
    }));
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      projectId,
      userId: owner.userId,
      feature: "assist",
      inputTokens: 3,
      outputTokens: 10,
      outcome: "ok",
    });
    expect(daily).toEqual([
      expect.objectContaining({
        day: utcDay(Date.now()),
        feature: "assist",
        userId: owner.userId,
        calls: 2,
        errors: 0,
        inputTokens: 6,
        outputTokens: 20,
      }),
    ]);
    expect(month?.tokens).toBe(26);
    const settings = await owner.query(api.aiUsage.settings, { projectId });
    expect(settings).toMatchObject({ usedThisMonth: 26, monthlyTokens: null });
  });

  it("refuses calls over the monthly budget with BUDGET_EXCEEDED and when it resets", async () => {
    const { owner, environmentId, suggest, budget } = await setup();
    await budget({ monthlyTokens: 0 });
    const data = await failure(suggest());
    expect(data).toMatchObject({
      code: "BUDGET_EXCEEDED",
      details: { scope: "project", limit: 0, used: 0 },
    });
    expect(data.message).toMatch(/monthly AI budget .* resets on \d{4}-\d{2}-01/);
    const now = new Date();
    expect(data.details).toMatchObject({
      resetsAt: Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1),
    });
    // The Copilot refuses before it starts a turn.
    const copilot = await failure(
      owner.mutation(api.copilot.send, { environmentId, prompt: "Hi", pageTools: [] }),
    );
    expect(copilot.code).toBe("BUDGET_EXCEEDED");
    // No limit again: calls go through.
    await budget({});
    await expect(suggest()).resolves.toBe("Hello");
  });

  it("applies per-person daily caps", async () => {
    const { suggest, budget } = await setup();
    await budget({ userDailyTokens: 13 });
    await suggest();
    expect(await failure(suggest())).toMatchObject({
      code: "BUDGET_EXCEEDED",
      details: { scope: "user", limit: 13, used: 13 },
    });
  });

  it("warns the project's owners once at 80% of the monthly budget", async () => {
    const { t, owner, projectId, suggest, budget } = await setup();
    await budget({ monthlyTokens: 30 });
    await suggest(); // 13 of 30: no warning yet
    expect(await owner.query(api.notifications.list, {})).toEqual([]);
    await suggest(); // 26 of 30: 86%
    await budget({ monthlyTokens: 30 }); // unchanged budget: still warned this month
    const list = await owner.query(api.notifications.list, {});
    expect(list).toEqual([
      expect.objectContaining({
        kind: "aiBudget",
        projectSlug: "demo",
        environmentApiId: "main",
        read: false,
      }),
    ]);
    expect(list[0]?.excerpt).toContain("86%");
    await suggest(); // 39 of 30: the call that crosses the limit still finishes
    expect(await failure(suggest())).toMatchObject({ code: "BUDGET_EXCEEDED" });
    const rows = await t.run(async (ctx) =>
      (await ctx.db.query("notifications").collect()).filter((row) => row.projectId === projectId),
    );
    expect(rows).toHaveLength(1);
  });

  it("rate limits each person's AI requests per minute", async () => {
    const { suggest, budget } = await setup();
    await budget({ userPerMinute: 1 });
    await suggest();
    expect(await failure(suggest())).toMatchObject({
      code: "RATE_LIMITED",
      details: { scope: "rate" },
    });
  });

  it("lets only settings writers change budgets", async () => {
    const { t, projectId } = await setup();
    const editor = await addMember(t, projectId, "editor", "editor");
    const data = await failure(
      editor.mutation(api.aiUsage.saveBudget, {
        projectId,
        monthlyTokens: 1,
        userDailyTokens: null,
        agentMonthlyTokens: null,
        userPerMinute: null,
      }),
    );
    expect(data.code).toBe("FORBIDDEN");
  });

  it("rejects a negative limit on its field instead of saving it", async () => {
    const { owner, projectId } = await setup();
    const data = await failure(
      owner.mutation(api.aiUsage.saveBudget, {
        projectId,
        monthlyTokens: -5,
        userDailyTokens: null,
        agentMonthlyTokens: null,
        userPerMinute: null,
      }),
    );
    expect(data).toMatchObject({
      code: "VALIDATION_FAILED",
      details: { errors: [{ path: "monthlyTokens", code: "min" }] },
    });
  });
});

describe("usage dashboard", () => {
  async function withToken() {
    const base = await setup();
    const { token } = await base.owner.mutation(api.apiTokens.create, {
      environmentId: base.environmentId,
      name: "Site",
      permissions: ["content:read"],
      stages: ["PUBLISHED"],
    });
    const graphql = () =>
      base.t.fetch("/graphql", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ query: "{ posts { title } }" }),
      });
    return { ...base, token, graphql };
  }

  it("counts API requests per day, kind and token, and AI tokens", async () => {
    const { owner, projectId, token, graphql, suggest } = await withToken();
    await graphql();
    await graphql();
    await owner.mutation(api.usage.countLive, { token });
    await owner.mutation(api.usage.countLive, { token: "zlt_not-a-real-token-at-all" });
    await suggest();
    const usage = await owner.query(api.usage.overview, { projectId, days: 7 });
    expect(usage.days).toHaveLength(7);
    expect(usage.days.at(-1)).toBe(utcDay(Date.now()));
    const today = (values: number[]) => values.at(-1);
    const kinds = Object.fromEntries(
      usage.api.kinds.map((kind) => [kind.kind, today(kind.values)]),
    );
    expect(kinds).toEqual({ graphql: 2, rest: 0, mcp: 0, live: 1, management: 0 });
    expect(usage.api.tokens).toEqual([expect.objectContaining({ label: "Site", total: 3 })]);
    expect(usage.ai.features).toEqual([expect.objectContaining({ key: "assist", total: 13 })]);
    expect(usage.ai.users).toEqual([expect.objectContaining({ label: "owner", total: 13 })]);
    expect(usage.ai).toMatchObject({ inputTokens: 3, outputTokens: 10, calls: 1 });
  });

  it("folds past days' counter shards into one row", async () => {
    const { t, projectId } = await setup();
    const yesterday = utcDay(Date.now() - 24 * 60 * 60 * 1000);
    await t.run(async (ctx) => {
      for (const shard of [0, 2, 5]) {
        await ctx.db.insert("usageCounters", {
          projectId,
          day: yesterday,
          metric: "api.rest",
          dimension: "public",
          shard,
          value: shard + 1,
        });
      }
      // Today's shards stay split while requests still land on them.
      await ctx.db.insert("usageCounters", {
        projectId,
        day: utcDay(Date.now()),
        metric: "api.rest",
        dimension: "public",
        shard: 3,
        value: 1,
      });
    });
    await t.mutation(internal.usage.compactCounters, {});
    const rows = await t.run(async (ctx) => await ctx.db.query("usageCounters").collect());
    expect(rows.map(({ day, shard, value }) => ({ day, shard, value }))).toEqual(
      expect.arrayContaining([
        { day: yesterday, shard: 0, value: 1 + 3 + 6 },
        { day: utcDay(Date.now()), shard: 3, value: 1 },
      ]),
    );
    expect(rows).toHaveLength(2);
  });

  it("snapshots storage per project", async () => {
    vi.useFakeTimers();
    const { t, owner, projectId, environmentId } = await setup();
    await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "Hello" },
    });
    await t.mutation(internal.usage.snapshotStorage, {
      phase: "assets",
      cursor: null,
      totals: {},
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    vi.useRealTimers();
    const usage = await owner.query(api.usage.overview, { projectId, days: 1 });
    expect(usage.storage).toEqual({
      assetBytes: [0],
      assets: [0],
      entries: [1],
      // The locale-neutral document and the default locale's.
      documents: [2],
    });
  });

  it("exports the daily rollups as CSV", async () => {
    const { owner, projectId, graphql, suggest } = await withToken();
    await graphql();
    await suggest();
    const csv = await owner.query(api.usage.exportCsv, { projectId, days: 7 });
    const [header, ...rows] = csv.split("\n");
    expect(header).toBe("day,category,metric,dimension,value");
    const today = utcDay(Date.now());
    expect(rows).toContain(`${today},api,graphql,Site,1`);
    expect(rows).toContain(`${today},ai,input_tokens,assist/owner/mock-model-id,3`);
    expect(rows).toContain(`${today},ai,output_tokens,assist/owner/mock-model-id,10`);
    for (const row of rows) expect(row.split(",")).toHaveLength(5);
  });

  it("is for members who can read settings", async () => {
    const { t, projectId } = await setup();
    const viewer = await addMember(t, projectId, "viewer", "viewer");
    expect(await errorCode(viewer.query(api.usage.overview, { projectId }))).toBe("FORBIDDEN");
  });
});
