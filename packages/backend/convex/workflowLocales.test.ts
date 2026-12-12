import { newId } from "@tessera-cms/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addMember,
  type Backend,
  changeSchema,
  errorCode,
  newBackend,
  postModel,
  setupProject,
} from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { WorkflowStep } from "./lib/workflowsSchema";

/**
 * Per-locale workflows (L10N-07, docs/WORKFLOWS.md): each locale moves through the steps on
 * its own, steps may apply to some locales only, and a workflow may govern some locales.
 */

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Draft → Legal review (de only) → Review → Approved (publishes). */
function steps(): WorkflowStep[] {
  const [draft, legal, review, approved] = [newId("wfs"), newId("wfs"), newId("wfs"), newId("wfs")];
  const open = { roleKeys: [], tokenIds: [], publishStages: [] };
  return [
    { id: draft, apiId: "DRAFT", name: "Draft", color: "#64748b", editable: true, ...open },
    {
      id: legal,
      apiId: "LEGAL",
      name: "Legal review",
      color: "#7c3aed",
      editable: false,
      returnToStepId: draft,
      locales: ["de"],
      ...open,
    },
    {
      id: review,
      apiId: "REVIEW",
      name: "Review",
      color: "#d97706",
      editable: false,
      returnToStepId: draft,
      ...open,
    },
    {
      id: approved,
      apiId: "APPROVED",
      name: "Approved",
      color: "#16a34a",
      editable: false,
      returnToStepId: draft,
      ...open,
      roleKeys: ["owner"],
      publishStages: ["PUBLISHED"],
    },
  ];
}

async function setup(t: Backend, options: { locales?: string[]; openSteps?: boolean } = {}) {
  const { owner, projectId, environmentId } = await setupProject(t);
  await owner.mutation(api.environments.updateLocales, {
    environmentId,
    defaultLocale: "en",
    locales: [
      { code: "en", displayName: "English", fallbacks: [] },
      { code: "de", displayName: "German", fallbacks: ["en"] },
      { code: "fr", displayName: "French", fallbacks: ["en"] },
    ],
  });
  await changeSchema(owner, environmentId, [{ op: "createModel", model: postModel }]);
  await owner.mutation(api.workflows.create, {
    environmentId,
    name: "Localized review",
    modelIds: [postModel.id],
    overrideRoleKeys: [],
    // API tokens may enter steps without roles only.
    steps: options.openSteps ? steps().map((step) => ({ ...step, roleKeys: [] })) : steps(),
    perLocale: true,
    ...(options.locales ? { locales: options.locales } : {}),
  });
  const entryId = await owner.mutation(api.entries.create, {
    environmentId,
    modelApiId: "Post",
    data: { title: "Hello", slug: "hello", body: "Shared" },
  });
  await owner.mutation(api.entries.update, {
    entryId,
    locale: "de",
    data: { title: "Hallo" },
  });
  await owner.mutation(api.entries.update, {
    entryId,
    locale: "fr",
    data: { title: "Bonjour" },
  });
  const stateIn = async (locale: string) => {
    const state = await owner.query(api.workflows.entryState, { entryId, locale });
    if (!state) throw new Error("no workflow");
    return {
      ...state,
      step: state.steps.find((step) => step.id === state.currentStepId)?.apiId,
      moves: state.moves.map((move) => state.steps.find((step) => step.id === move.stepId)?.apiId),
    };
  };
  const move = (locale: string | undefined, step: string) =>
    owner.mutation(api.workflows.move, { entryId, step, ...(locale ? { locale } : {}) });
  const published = (locale: string) =>
    owner.query(api.entries.get, { entryId, stage: "PUBLISHED", locale });
  return { owner, projectId, environmentId, entryId, stateIn, move, published };
}

describe("per-locale workflows", () => {
  it("moves each locale on its own, with locale-only steps", { timeout: 30_000 }, async () => {
    const t = newBackend();
    const { stateIn, move, published, entryId, owner } = await setup(t);

    // German goes through legal review; English skips it.
    expect((await stateIn("de")).moves).toEqual(["LEGAL"]);
    expect((await stateIn("en")).moves).toEqual(["REVIEW"]);
    expect(await errorCode(move(undefined, "REVIEW"))).toBe("VALIDATION_FAILED");
    expect(await errorCode(move("en", "LEGAL"))).toBe("NOT_FOUND");

    await move("de", "LEGAL");
    await move("en", "REVIEW");
    await move("en", "APPROVED");
    // English is published; German is in legal review and isn't.
    expect((await published("en"))?.data.title).toBe("Hello");
    expect((await published("de"))?.localizations).toEqual(["en"]);
    const de = await stateIn("de");
    expect(de.step).toBe("LEGAL");
    expect(de.localeSteps.map((row) => row.locale)).toEqual(["en", "de", "fr"]);
    expect((await stateIn("en")).step).toBe("APPROVED");
    expect((await stateIn("fr")).step).toBe("DRAFT");

    // Publishing German directly is refused: its step doesn't publish.
    const blocked = owner.mutation(api.entries.publish, { entryId, locales: ["de"] });
    expect(await errorCode(blocked)).toBe("WORKFLOW_REQUIRED");
    await move("de", "REVIEW");
    await move("de", "APPROVED");
    expect((await published("de"))?.data.title).toBe("Hallo");

    const history = (await stateIn("de")).history;
    expect(history.map((row) => [row.locale, row.to])).toEqual([
      ["de", "Approved"],
      ["de", "Review"],
      ["en", "Approved"],
      ["en", "Review"],
      ["de", "Legal review"],
    ]);
  });

  it("locks a locale in a locked step, and shared values while any locale is", async () => {
    const t = newBackend();
    const { owner, entryId, move } = await setup(t);
    await move("de", "LEGAL");

    // German is locked; English and French aren't.
    const editGerman = owner.mutation(api.entries.update, {
      entryId,
      locale: "de",
      data: { title: "Servus" },
    });
    expect(await errorCode(editGerman)).toBe("WORKFLOW_LOCKED");
    await owner.mutation(api.entries.update, { entryId, locale: "en", data: { title: "Hi" } });
    await owner.mutation(api.entries.update, { entryId, locale: "fr", data: { title: "Salut" } });
    // A shared (not localized) field is part of German's content under review.
    const editShared = owner.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: { body: "Changed for everyone" },
    });
    expect(await errorCode(editShared)).toBe("WORKFLOW_LOCKED");

    await move("de", "DRAFT");
    await owner.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: { body: "Changed for everyone" },
    });
    const draft = await owner.query(api.entries.get, { entryId, stage: "DRAFT", locale: "de" });
    expect(draft?.data).toMatchObject({ title: "Hallo", body: "Changed for everyone" });
  });

  it("leaves locales the workflow doesn't govern free", async () => {
    const t = newBackend();
    const { owner, entryId, stateIn, move, published } = await setup(t, { locales: ["de"] });
    expect((await stateIn("en")).governed).toBe(false);
    expect((await stateIn("en")).moves).toEqual([]);
    expect(await errorCode(move("en", "REVIEW"))).toBe("VALIDATION_FAILED");

    // English and French publish directly; German needs the workflow.
    await owner.mutation(api.entries.publish, { entryId, locales: ["en", "fr"] });
    expect((await published("fr"))?.data.title).toBe("Bonjour");
    const german = owner.mutation(api.entries.publish, { entryId, locales: ["de"] });
    expect(await errorCode(german)).toBe("WORKFLOW_REQUIRED");
    await move("de", "LEGAL");
    // English stays editable while German is locked; shared values don't.
    await owner.mutation(api.entries.update, { entryId, locale: "en", data: { title: "Hi" } });
    const shared = owner.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: { body: "Changed" },
    });
    expect(await errorCode(shared)).toBe("WORKFLOW_LOCKED");
  });

  it("lists waiting locales and checks locale settings", async () => {
    const t = newBackend();
    const { owner, environmentId, projectId, move } = await setup(t);
    await move("de", "LEGAL");
    const waiting = await owner.query(api.workflows.waiting, { environmentId });
    expect(waiting.map((item) => [item.locale, item.step.name, item.next])).toEqual([
      ["de", "Legal review", "Review"],
    ]);

    const editor = await addMember(t, projectId, "editor", "editor");
    expect(await editor.query(api.workflows.waiting, { environmentId })).toHaveLength(1);

    const [workflow] = await owner.query(api.workflows.list, { environmentId });
    if (!workflow) throw new Error("no workflow");
    const { _id, updatedBy: _by, canOverride: _override, ...fields } = workflow;
    const update = (changes: Partial<typeof fields>) =>
      owner.mutation(api.workflows.update, { workflowId: _id, ...fields, ...changes });
    expect(await errorCode(update({ locales: ["xx"] }))).toBe("VALIDATION_FAILED");
    // Locale steps need a per-locale workflow.
    expect(await errorCode(update({ perLocale: false }))).toBe("VALIDATION_FAILED");
    await update({ locales: ["de", "fr"] });
    const [updated] = await owner.query(api.workflows.list, { environmentId });
    expect(updated).toMatchObject({ locales: ["de", "fr"], perLocale: true });
  });
});

describe("workflows for every locale", () => {
  it("keep one shared state, as before", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setupProject(t);
    await changeSchema(owner, environmentId, [{ op: "createModel", model: postModel }]);
    const shared = steps().map(({ locales: _locales, ...step }) => step);
    await owner.mutation(api.workflows.create, {
      environmentId,
      name: "Editorial",
      modelIds: [postModel.id],
      overrideRoleKeys: [],
      steps: shared,
    });
    const entryId: Id<"entries"> = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "Hello", slug: "hello" },
    });
    await owner.mutation(api.workflows.move, { entryId, step: "LEGAL" });
    const state = await owner.query(api.workflows.entryState, { entryId, locale: "en" });
    expect(state).toMatchObject({ perLocale: false, locale: null, localeSteps: [] });
    const edit = owner.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: { title: "Hi" },
    });
    expect(await errorCode(edit)).toBe("WORKFLOW_LOCKED");
  });
});

describe("per-locale moves through the content APIs", () => {
  it("move the named locales over GraphQL, REST and MCP", { timeout: 60_000 }, async () => {
    const t = newBackend();
    const { owner, environmentId, entryId, stateIn, published } = await setup(t, {
      openSteps: true,
    });
    const { token } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "Localization vendor",
      permissions: ["content:read", "content:update", "content:publish"],
      stages: ["DRAFT", "PUBLISHED"],
    });
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
    const graphql = async (query: string) =>
      (
        await t.fetch("/graphql", { method: "POST", headers, body: JSON.stringify({ query }) })
      ).json();
    const rest = async (body: unknown) => {
      const response = await t.fetch(`/rest/v1/posts/${entryId}/transition`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    };
    const mcp = async (args: Record<string, unknown>) => {
      const response = await t.fetch("/mcp", {
        method: "POST",
        headers,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "move_entry_step", arguments: { model: "Post", id: entryId, ...args } },
        }),
      });
      const { result } = await response.json();
      return { isError: result.isError === true, text: String(result.content[0].text) };
    };

    // GraphQL: without locales it names them instead of guessing.
    const unnamed = await graphql(
      `mutation { moveToPostStep(where: { id: "${entryId}" }, step: "LEGAL") { id } }`,
    );
    expect(unnamed.errors?.[0]?.message).toContain("name the locale to move (en, de, fr)");
    const moved = await graphql(
      `mutation { moveToPostStep(where: { id: "${entryId}" }, step: "LEGAL", locales: [de]) { id title } }`,
    );
    expect(moved.errors).toBeUndefined();
    expect(moved.data.moveToPostStep.title).toBe("Hallo");
    expect((await stateIn("de")).step).toBe("LEGAL");
    expect((await stateIn("en")).step).toBe("DRAFT");

    // REST: `locale`, or `locales`; a publishing step publishes that locale only.
    expect((await rest({ step: "REVIEW", locale: "en" })).status).toBe(200);
    const approved = await rest({ step: "APPROVED", locales: ["en"] });
    expect(approved.body.data).toMatchObject({
      to: "APPROVED",
      publishedTo: ["PUBLISHED"],
      locales: [{ locale: "en", from: "REVIEW", to: "APPROVED", publishedTo: ["PUBLISHED"] }],
    });
    expect((await published("en"))?.data.title).toBe("Hello");
    expect((await published("de"))?.localizations).toEqual(["en"]);
    const missing = await rest({ step: "REVIEW" });
    expect(missing.status).toBe(422);
    expect(missing.body.error.details).toEqual({ locales: ["en", "de", "fr"] });

    // MCP: several locales at once, all or none.
    const both = await mcp({ step: "REVIEW", locales: ["de", "fr"] });
    expect(both.isError).toBe(false);
    expect((await stateIn("de")).step).toBe("REVIEW");
    expect((await stateIn("fr")).step).toBe("REVIEW");
    // All or nothing: an unknown locale after German rolls German's move back too.
    const refused = await mcp({ step: "DRAFT", locales: ["de", "xx"] });
    expect(refused.isError).toBe(true);
    expect((await stateIn("de")).step).toBe("REVIEW");
    expect((await mcp({ step: "APPROVED" })).text).toContain("en, de, fr");

    // Each move is recorded, audited and sent to webhooks with its locale.
    const rows = await t.run(async (ctx) => {
      const transitions = await ctx.db
        .query("entryTransitions")
        .withIndex("by_entry", (q) => q.eq("entryId", entryId))
        .collect();
      const audits = await ctx.db.query("auditLog").collect();
      return {
        transitions: transitions.map((row) => [
          row.locale,
          row.toName,
          row.actorId.startsWith("token:"),
        ]),
        audited: audits
          .filter((row) => row.action === "entry.transition")
          .map((row) => (row.details as { locale?: string }).locale),
      };
    });
    expect(rows.transitions).toEqual([
      ["de", "Legal review", true],
      ["en", "Review", true],
      ["en", "Approved", true],
      ["de", "Review", true],
      ["fr", "Review", true],
    ]);
    expect(rows.audited).toEqual(["de", "en", "en", "de", "fr"]);
  });

  it("rolls every locale back when a later one fails to publish", { timeout: 60_000 }, async () => {
    const t = newBackend();
    const { owner, environmentId, entryId, stateIn, published } = await setup(t, {
      openSteps: true,
    });
    await owner.mutation(api.webhooks.create, {
      environmentId,
      name: "Hook",
      url: "https://hooks.example.com/tessera",
      enabled: true,
      events: ["entry.transition", "entry.publish"],
      modelIds: [],
      stages: [],
      includePayload: false,
    });
    // French has no title of its own: its draft can't be published.
    await owner.mutation(api.entries.update, { entryId, locale: "fr", data: { title: "" } });
    const { token } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "Vendor",
      permissions: ["content:read", "content:update", "content:publish"],
      stages: ["DRAFT", "PUBLISHED"],
    });
    const transition = async (body: unknown) => {
      const response = await t.fetch(`/rest/v1/posts/${entryId}/transition`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    };
    expect((await transition({ step: "REVIEW", locales: ["en", "fr"] })).status).toBe(200);
    const counts = () =>
      t.run(async (ctx) => ({
        transitions: (
          await ctx.db
            .query("entryTransitions")
            .withIndex("by_entry", (q) => q.eq("entryId", entryId))
            .collect()
        ).length,
        audits: (await ctx.db.query("auditLog").collect()).filter((row) =>
          ["entry.transition", "entry.publish"].includes(row.action),
        ).length,
        deliveries: (await ctx.db.query("webhookDeliveries").collect()).length,
      }));
    const before = await counts();

    // English publishes, then French fails to: neither moves, nothing is recorded or sent.
    const failed = await transition({ step: "APPROVED", locales: ["en", "fr"] });
    expect(failed.status).toBe(422);
    expect(failed.body.error.message).toMatch(/^fr: /);
    expect(failed.body.error.details).toMatchObject({ locale: "fr" });
    expect(failed.body.error.details.moved).toBeUndefined();
    expect((await stateIn("en")).step).toBe("REVIEW");
    expect((await stateIn("fr")).step).toBe("REVIEW");
    expect(await published("en")).toBeNull();
    expect(await counts()).toEqual(before);

    // GraphQL and MCP requests roll back the same way.
    const graphql = await t.fetch("/graphql", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        query: `mutation { moveToPostStep(where: { id: "${entryId}" }, step: "APPROVED", locales: [en, fr]) { id } }`,
      }),
    });
    const { errors } = await graphql.json();
    expect(errors?.[0]?.message).toMatch(/^fr: /);
    const mcp = await t.fetch("/mcp", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "move_entry_step",
          arguments: { model: "Post", id: entryId, step: "APPROVED", locales: ["en", "fr"] },
        },
      }),
    });
    expect((await mcp.json()).result.isError).toBe(true);
    expect((await stateIn("en")).step).toBe("REVIEW");
    expect(await counts()).toEqual(before);
  });

  it("refuses a locale for workflows that move entries as a whole", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setupProject(t);
    await changeSchema(owner, environmentId, [{ op: "createModel", model: postModel }]);
    await owner.mutation(api.workflows.create, {
      environmentId,
      name: "Editorial",
      modelIds: [postModel.id],
      overrideRoleKeys: [],
      steps: steps().map(({ locales: _locales, ...step }) => ({ ...step, roleKeys: [] })),
    });
    const entryId: Id<"entries"> = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "Hello", slug: "hello" },
    });
    const move = owner.mutation(api.workflows.move, { entryId, step: "LEGAL", locale: "en" });
    expect(await errorCode(move)).toBe("VALIDATION_FAILED");
  });
});
