import { mockModel } from "@convex-dev/agent";
import type { ModelDef } from "@tessera-cms/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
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
import { nextScheduledRun } from "./lib/agentRuns";

let model = mockModel({ content: [{ type: "text", text: "unused" }] });
vi.mock("./lib/ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./lib/ai")>()),
  aiModel: () => model,
}));

/** The model answers every call with these field values. */
function answer(fields: { id: string; value: string; reasoning?: string }[]) {
  model = mockModel({
    content: [
      {
        type: "text",
        text: JSON.stringify({
          fields: fields.map((item) => ({ reasoning: "Fits the entry.", ...item })),
        }),
      },
    ],
  });
}

/** How often the model was called; the mock records it, its declared type doesn't say so. */
const calls = () => {
  const recorded = "doGenerateCalls" in model ? model.doGenerateCalls : [];
  return Array.isArray(recorded) ? recorded.length : 0;
};

/** Post plus an excerpt (≤ 60 characters) and a link field. */
const articleModel: ModelDef = {
  ...postModel,
  fields: [
    ...postModel.fields,
    field({
      id: "fld_excerpt",
      apiId: "excerpt",
      type: "string",
      validations: { maxLength: 60 },
    }),
    field({ id: "fld_link", apiId: "website", type: "url" }),
  ],
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function setup() {
  const t = newBackend();
  const project = await setupProject(t);
  await changeSchema(project.owner, project.environmentId, [
    { op: "createModel", model: articleModel },
  ]);
  const create = (title: string, data: Record<string, unknown> = {}) =>
    project.owner.mutation(api.entries.create, {
      environmentId: project.environmentId,
      modelApiId: "Post",
      data: { title, body: `${title} is about headless content.`, ...data },
    });
  const enable = (
    preset: "summarizer" | "linkChecker" | "contentHealth",
    settings: Partial<{
      collectInRelease: boolean;
      schedule: { frequency: "daily" | "weekly"; hour: number; minute: number };
      staleAfterDays: number;
    }> = {},
  ) =>
    project.owner.mutation(api.contentAgents.save, {
      environmentId: project.environmentId,
      preset,
      settings: {
        enabled: true,
        modelIds: [],
        fields: [],
        targetLocales: [],
        onlyEmpty: true,
        collectInRelease: false,
        ...settings,
      },
    });
  const run = async (
    client: SessionClient,
    preset: "summarizer" | "linkChecker" | "contentHealth",
    entryIds: Id<"entries">[],
  ) => {
    const runId = await client.mutation(api.agentRuns.start, {
      environmentId: project.environmentId,
      preset,
      target: { kind: "entries", entryIds },
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    return runId;
  };
  const pending = (runId: Id<"agentRuns">) =>
    project.owner.query(api.agentSuggestions.forRun, { runId, status: "pending" });
  const draft = (entryId: Id<"entries">) =>
    project.owner.query(api.entries.get, { entryId, stage: "DRAFT", locale: "en" });
  return { t, ...project, create, enable, run, pending, draft };
}

describe("content agents", () => {
  it("suggests without touching content, and approving writes the draft as the approver", async () => {
    const { owner, create, enable, run, pending, draft, t } = await setup();
    const entryId = await create("Launch");
    await enable("summarizer");
    answer([{ id: "excerpt", value: "Tessera launches its open headless CMS." }]);
    const before = await draft(entryId);
    const runId = await run(owner, "summarizer", [entryId]);

    const status = await owner.query(api.agentRuns.get, { runId });
    expect(status).toMatchObject({ status: "done", processed: 1, suggestions: 1, pending: 1 });
    expect(status?.usage.calls).toBe(1);
    expect(await draft(entryId)).toEqual(before);

    const { items } = await pending(runId);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      fieldApiId: "excerpt",
      kind: "change",
      after: "Tessera launches its open headless CMS.",
      problems: [],
    });
    const suggestionId = items[0]?._id as Id<"agentSuggestions">;
    expect(
      await owner.mutation(api.agentSuggestions.approve, { suggestionIds: [suggestionId] }),
    ).toEqual({
      approved: 1,
      failed: [],
      written: [
        { entryId, locale: "en", data: { excerpt: "Tessera launches its open headless CMS." } },
      ],
    });
    expect((await draft(entryId))?.data.excerpt).toBe("Tessera launches its open headless CMS.");
    const audit = await t.run((ctx) =>
      ctx.db
        .query("auditLog")
        .filter((q) => q.eq(q.field("action"), "agent.approve"))
        .collect(),
    );
    expect(audit[0]).toMatchObject({
      actorId: owner.userId,
      details: { agent: "Summarizer", runId, field: "excerpt" },
    });
  });

  it("can't approve a value that fails validation, and records rejections", async () => {
    const { owner, create, enable, run, pending, draft } = await setup();
    const entryId = await create("Launch");
    await enable("summarizer");
    answer([{ id: "excerpt", value: "x".repeat(80) }]);
    const runId = await run(owner, "summarizer", [entryId]);
    const [suggestion] = (await pending(runId)).items;
    expect(suggestion?.problems[0]?.code).toBe("maxLength");
    const id = suggestion?._id as Id<"agentSuggestions">;
    const result = await owner.mutation(api.agentSuggestions.approve, { suggestionIds: [id] });
    expect(result.approved).toBe(0);
    expect(result.failed[0]?.message).toContain("isn't valid");
    expect((await draft(entryId))?.data.excerpt).toBeUndefined();

    expect(await owner.mutation(api.agentSuggestions.reject, { suggestionIds: [id] })).toBe(1);
    expect((await pending(runId)).items).toHaveLength(0);
    const decided = await owner.query(api.agentSuggestions.forRun, { runId, status: "decided" });
    expect(decided.items[0]).toMatchObject({ status: "rejected", decidedByName: "owner" });
  });

  it("takes at most 500 entries and works in batches", async () => {
    const { owner, environmentId, create, enable, run, t } = await setup();
    await enable("summarizer");
    const first = await create("Entry 0");
    expect(
      await errorCode(
        owner.mutation(api.agentRuns.start, {
          environmentId,
          preset: "summarizer",
          target: { kind: "entries", entryIds: Array(501).fill(first) },
        }),
      ),
    ).toBe("VALIDATION_FAILED");

    const ids = [first];
    for (let index = 1; index < 7; index++) ids.push(await create(`Entry ${index}`));
    answer([{ id: "excerpt", value: "A short excerpt." }]);
    const runId = await run(owner, "summarizer", ids);
    expect(await owner.query(api.agentRuns.get, { runId })).toMatchObject({
      status: "done",
      processed: 7,
      suggestions: 7,
    });
    expect(calls()).toBe(7);
    // The summarizer handles 5 entries per scheduled action: 2 batches.
    const batches = await t.run(async (ctx) =>
      (await ctx.db.system.query("_scheduled_functions").collect()).filter((job) =>
        job.name.includes("processBatch"),
      ),
    );
    expect(batches).toHaveLength(2);
  });

  it("collects approved changes in the agent's release", async () => {
    const { owner, create, enable, run, pending, t } = await setup();
    const entryId = await create("Launch");
    await enable("summarizer", { collectInRelease: true });
    answer([{ id: "excerpt", value: "Short." }]);
    const runId = await run(owner, "summarizer", [entryId]);
    const ids = (await pending(runId)).items.map((item) => item._id);
    await owner.mutation(api.agentSuggestions.approveRun, { runId });
    expect(ids).toHaveLength(1);
    const { releases, items } = await t.run(async (ctx) => ({
      releases: await ctx.db.query("releases").collect(),
      items: await ctx.db.query("releaseItems").collect(),
    }));
    expect(releases).toHaveLength(1);
    expect(releases[0]).toMatchObject({ name: "Summarizer suggestions", status: "open" });
    expect(items[0]).toMatchObject({ entryId, action: "publish", status: "pending" });
    // Nothing was published: the release does that when someone runs it.
    expect(
      await owner.query(api.entries.get, { entryId, stage: "PUBLISHED", locale: "en" }),
    ).toBeNull();
  });

  it("runs when an entry enters a workflow step, and respects the step's lock", async () => {
    const { t, owner, environmentId, create, enable, pending } = await setup();
    const agentId = await enable("summarizer");
    const workflowId = await owner.mutation(api.workflows.create, {
      environmentId,
      name: "Review",
      modelIds: [articleModel.id],
      overrideRoleKeys: [],
    });
    const [workflow] = await owner.query(api.workflows.list, { environmentId });
    await owner.mutation(api.workflows.update, {
      workflowId,
      name: "Review",
      modelIds: [articleModel.id],
      overrideRoleKeys: [],
      steps: (workflow?.steps ?? []).map((step) =>
        step.apiId === "IN_REVIEW" ? { ...step, agentIds: [agentId] } : step,
      ),
    });
    const entryId = await create("Launch");
    answer([{ id: "excerpt", value: "Short." }]);
    await owner.mutation(api.workflows.move, { entryId, step: "IN_REVIEW" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const [run] = await owner.query(api.agentRuns.list, { environmentId });
    expect(run).toMatchObject({
      trigger: "workflow",
      scope: "Workflow step “In review”",
      status: "done",
      startedBy: owner.userId,
    });
    // The suggestion waits on the entry; "In review" locks drafts, so approving is refused.
    const entrySuggestions = await owner.query(api.agentSuggestions.forEntry, { entryId });
    expect(entrySuggestions).toHaveLength(1);
    const result = await owner.mutation(api.agentSuggestions.approve, {
      suggestionIds: entrySuggestions.map((item) => item._id),
    });
    expect(result.failed[0]?.message).toContain("can't be edited");
    expect((await pending(run?._id as Id<"agentRuns">)).items[0]?.error).toContain(
      "can't be edited",
    );
  });

  it("runs on its schedule as the person who set it", async () => {
    // Before any write: a mutation's clock never runs behind the last commit, so setting the
    // time back after `setup()` would leave it at the real date.
    vi.setSystemTime(Date.UTC(2026, 11, 9, 10, 0));
    const { t, owner, environmentId, create, enable } = await setup();
    await create("Launch");
    answer([{ id: "excerpt", value: "Short." }]);
    await enable("summarizer", { schedule: { frequency: "daily", hour: 9, minute: 30 } });
    const agents = await owner.query(api.contentAgents.list, { environmentId });
    const summarizer = agents.presets.find((preset) => preset.preset === "summarizer");
    expect(summarizer?.agent?.nextRunAt).toBe(Date.UTC(2026, 11, 10, 9, 30));
    expect(await owner.query(api.agentRuns.list, { environmentId })).toHaveLength(0);

    vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    await t.finishInProgressScheduledFunctions();
    const [run] = await owner.query(api.agentRuns.list, { environmentId });
    expect(run).toMatchObject({ trigger: "schedule", startedBy: owner.userId, total: 1 });
    const after = await owner.query(api.contentAgents.list, { environmentId });
    expect(after.presets.find((preset) => preset.preset === "summarizer")?.agent?.nextRunAt).toBe(
      Date.UTC(2026, 11, 11, 9, 30),
    );
  });

  it("doesn't run the schedule of a person who was deactivated", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 9, 10, 0));
    const { t, owner, environmentId, create, enable } = await setup();
    await create("Launch");
    answer([{ id: "excerpt", value: "Short." }]);
    await enable("summarizer", { schedule: { frequency: "daily", hour: 9, minute: 30 } });
    const boss = await signUp(t, "boss");
    await boss.mutation(api.instance.ensureMember, {});
    await t.run(async (ctx) => {
      const row = await ctx.db
        .query("instanceMembers")
        .withIndex("by_user", (q) => q.eq("userId", boss.userId))
        .unique();
      if (row) await ctx.db.patch(row._id, { role: "owner" });
    });
    await boss.mutation(api.organization.deactivate, { userId: owner.userId });

    vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    await t.finishInProgressScheduledFunctions();
    expect(await boss.query(api.agentRuns.list, { environmentId })).toHaveLength(0);
    expect(calls()).toBe(0);
  });

  it("checks links with the SSRF guards and suggests fixes it can know", async () => {
    const { owner, create, enable, run, pending } = await setup();
    const fetched: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: URL | string) => {
        const url = String(input);
        fetched.push(url);
        if (url.startsWith("https://moved.example")) {
          return new Response(null, { status: 301, headers: { Location: "https://new.example/" } });
        }
        if (url.startsWith("https://gone.example")) return new Response(null, { status: 404 });
        return new Response(null, { status: 200 });
      }),
    );
    const gone = await create("Gone", { website: "https://gone.example/page" });
    const moved = await create("Moved", {
      website: "https://ok.example/",
      body: "See https://moved.example/old for more.",
    });
    const local = await create("Local", { website: "http://127.0.0.1:8080/admin" });
    await enable("linkChecker");
    const runId = await run(owner, "linkChecker", [gone, moved, local]);
    const { items } = await pending(runId);
    const byEntry = (entryId: Id<"entries">) => items.filter((item) => item.entryId === entryId);
    expect(byEntry(gone)[0]).toMatchObject({
      kind: "finding",
      severity: "error",
      title: "Broken link (404)",
      after: null,
    });
    expect(byEntry(moved)).toEqual([
      expect.objectContaining({
        title: "Link redirects",
        fieldApiId: "body",
        after: "See https://new.example/ for more.",
      }),
    ]);
    expect(byEntry(local)[0]).toMatchObject({ title: "Link not checked", severity: "info" });
    expect(byEntry(local)[0]?.after).toBeUndefined();
    // The private address was refused before any request.
    expect(fetched.some((url) => url.includes("127.0.0.1"))).toBe(false);
    expect(calls()).toBe(0);
  });

  it("reports content health findings, with brand kit fixes", async () => {
    const { t, owner, environmentId, create, enable, run, pending } = await setup();
    await owner.mutation(api.brandKit.save, {
      environmentId,
      kit: {
        voice: "",
        audience: "",
        dos: [],
        donts: [],
        bannedTerms: [{ term: "cheap", replacement: "affordable" }],
        preferredTerms: [],
        rules: [],
        checks: {
          maxSentenceWords: 0,
          sentenceCaseHeadings: false,
          noExclamationMarks: false,
          oxfordComma: "off",
          spelling: "off",
        },
        properNouns: [],
        locales: [],
        blockPublishOnBannedTerms: false,
      },
    });
    const entryId = await create("Launch", { body: "A cheap CMS." });
    await t.run(async (ctx) => {
      // Last changed 200 days ago.
      await ctx.db.patch(entryId, { updatedAt: Date.now() - 200 * 24 * 60 * 60 * 1000 });
      // The title is required to publish: empty it in the draft directly.
      const docs = await ctx.db
        .query("entryDocuments")
        .withIndex("by_entry_stage_locale", (q) => q.eq("entryId", entryId))
        .collect();
      for (const doc of docs) {
        if (doc.locale === "en") await ctx.db.patch(doc._id, { data: {} });
      }
    });
    await enable("contentHealth", { staleAfterDays: 90 });
    const runId = await run(owner, "contentHealth", [entryId]);
    const { items } = await pending(runId);
    expect(items.map((item) => item.title).sort()).toEqual([
      "Brand kit issue",
      "Required field is empty",
      "Stale content",
    ]);
    const brand = items.find((item) => item.title === "Brand kit issue");
    expect(brand).toMatchObject({ fieldApiId: "body", after: "A affordable CMS." });
    await owner.mutation(api.agentSuggestions.approve, {
      suggestionIds: [brand?._id as Id<"agentSuggestions">],
    });
    expect(
      (await owner.query(api.entries.get, { entryId, stage: "DRAFT", locale: "en" }))?.data.body,
    ).toBe("A affordable CMS.");
  });
});

describe("agent schedules", () => {
  it("computes the next daily and weekly run", () => {
    const now = Date.UTC(2026, 11, 9, 10, 0); // Wednesday 10:00
    expect(nextScheduledRun({ frequency: "daily", hour: 9, minute: 30 }, now)).toBe(
      Date.UTC(2026, 11, 10, 9, 30),
    );
    expect(nextScheduledRun({ frequency: "weekly", hour: 9, minute: 0, weekday: 1 }, now)).toBe(
      Date.UTC(2026, 11, 14, 9, 0),
    );
  });
});
