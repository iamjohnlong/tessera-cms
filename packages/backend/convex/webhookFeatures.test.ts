import { signWebhook, WEBHOOK_PRESETS } from "@tessera-cms/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type Backend,
  changeSchema,
  errorCode,
  newBackend,
  postModel,
  setupProject,
} from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

/**
 * Webhook sources, payload templates, custom headers, previews and `tessera listen` sessions
 * (docs/WEBHOOKS.md). Signing, filters by model/stage and retries are in webhooks.test.ts.
 */

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

interface Received {
  url: string;
  headers: Headers;
  body: string;
}

function receiver() {
  const received: Received[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      received.push({ url, headers: new Headers(init.headers), body: String(init.body) });
      return new Response("ok", { status: 200 });
    }),
  );
  return received;
}

const webhookSettings = {
  name: "Hook",
  url: "https://hooks.example.com/tessera",
  enabled: true,
  events: ["entry.create", "entry.publish"],
  modelIds: [],
  stages: [],
  includePayload: true,
};

async function setup() {
  vi.useFakeTimers();
  const t = newBackend();
  const project = await setupProject(t);
  await changeSchema(project.owner, project.environmentId, [
    { op: "createModel", model: postModel },
  ]);
  const { token, tokenId } = await project.owner.mutation(api.apiTokens.create, {
    environmentId: project.environmentId,
    name: "Dev laptop",
    permissions: ["content:read", "content:create", "content:publish", "settings:write"],
    stages: ["DRAFT", "PUBLISHED"],
  });
  const run = () => t.finishAllScheduledFunctions(vi.runAllTimers);
  return { t, ...project, token, tokenId, run };
}

/** Creates a Post through the REST API as the token. */
async function createAsToken(t: Backend, token: string, title: string) {
  const response = await t.fetch("/rest/v1/posts", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });
  expect(response.status).toBe(201);
}

describe("webhook sources", () => {
  it("fire only for the sources they watch", async () => {
    const { t, owner, environmentId, token, run } = await setup();
    const received = receiver();
    await owner.mutation(api.webhooks.create, {
      environmentId,
      ...webhookSettings,
      name: "Tokens",
      url: "https://hooks.example.com/tokens",
      events: ["entry.create"],
      sources: ["token"],
    });
    await owner.mutation(api.webhooks.create, {
      environmentId,
      ...webhookSettings,
      name: "Members",
      url: "https://hooks.example.com/members",
      events: ["entry.create"],
      sources: ["member"],
    });
    expect(
      await errorCode(
        owner.mutation(api.webhooks.create, { environmentId, ...webhookSettings, sources: ["x"] }),
      ),
    ).toBe("VALIDATION_FAILED");

    await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "By a member" },
    });
    await createAsToken(t, token, "By a token");
    await run();
    const byUrl = Object.fromEntries(
      received.map((request) => [request.url, JSON.parse(request.body)]),
    );
    expect(received).toHaveLength(2);
    expect(byUrl["https://hooks.example.com/members"]).toMatchObject({
      actor: { type: "member" },
      data: { title: "By a member" },
    });
    expect(byUrl["https://hooks.example.com/tokens"]).toMatchObject({
      actor: { type: "token" },
      data: { title: "By a token" },
    });
  });
});

describe("webhook templates", () => {
  it("send the rendered body, and log templates that can't render without sending", async () => {
    const { owner, environmentId, run } = await setup();
    const received = receiver();
    const webhookId = await owner.mutation(api.webhooks.create, {
      environmentId,
      ...webhookSettings,
      events: ["entry.publish"],
      template: WEBHOOK_PRESETS.slack.template,
      preset: "slack",
    });
    expect(
      await errorCode(
        owner.mutation(api.webhooks.create, {
          environmentId,
          ...webhookSettings,
          template: '{"__proto__":{"x":1}}',
        }),
      ),
    ).toBe("VALIDATION_FAILED");

    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "Hello" },
    });
    await owner.mutation(api.entries.publish, { entryId });
    await run();
    expect(received).toHaveLength(1);
    const body = JSON.parse(received[0]?.body ?? "{}");
    expect(body.text).toBe("entry.publish: Post Hello");
    expect(body.blocks[0].text.text).toContain(
      `/projects/demo/content/Post/${entryId}?env=main|Hello>`,
    );

    // 200 copies of a 2 KB title: over the 256 KB cap, so nothing is sent.
    const big = Array.from({ length: 200 }, (_, index) => `{{ data.title }}${index}`);
    await owner.mutation(api.webhooks.update, {
      webhookId,
      ...webhookSettings,
      events: ["entry.publish"],
      template: JSON.stringify(big),
    });
    await owner.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: { title: "x".repeat(2000) },
    });
    await owner.mutation(api.entries.publish, { entryId });
    await run();
    expect(received).toHaveLength(1);
    const failed = await owner.query(api.webhooks.deliveries, {
      webhookId,
      status: "failed",
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(failed.page).toHaveLength(1);
    expect(failed.page[0]?.responseText).toMatch(/couldn't be rendered.*larger than 256 KB/);
    const succeeded = await owner.query(api.webhooks.deliveries, {
      webhookId,
      status: "succeeded",
      event: "entry.publish",
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(succeeded.page).toHaveLength(1);
  });

  it("preview against a sample event and send tests rendered with the template", async () => {
    const { owner, environmentId, run } = await setup();
    const received = receiver();
    await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "Sample source" },
    });
    const preview = await owner.query(api.webhooks.preview, {
      environmentId,
      event: "entry.publish",
      template: WEBHOOK_PRESETS.discord.template,
      modelIds: [],
      includePayload: true,
    });
    expect("body" in preview && JSON.parse(preview.body).embeds[0].title).toBe("Sample source");
    const broken = await owner.query(api.webhooks.preview, {
      environmentId,
      event: "entry.publish",
      template: '{"a":"{{ data.title | shout }}"}',
      modelIds: [],
      includePayload: true,
    });
    expect(broken).toMatchObject({ error: expect.stringMatching(/Unknown filter/) });

    const webhookId = await owner.mutation(api.webhooks.create, {
      environmentId,
      ...webhookSettings,
      template: '{"kind":"{{ type }}","title":"{{ data.title }}","test":"{{ test }}"}',
    });
    await owner.mutation(api.webhooks.sendTest, { webhookId });
    await run();
    expect(JSON.parse(received[0]?.body ?? "{}")).toEqual({
      kind: "webhook.test",
      title: "Sample source",
      test: true,
    });
  });
});

describe("webhook headers", () => {
  it("are sealed, sent, kept when edited without a value, and can't replace Tessera's", async () => {
    vi.stubEnv("TESSERA_ENCRYPTION_KEY", "test-encryption-key-0123456789abcdef");
    const { t, owner, environmentId, run } = await setup();
    const received = receiver();
    const webhookId = await owner.mutation(api.webhooks.create, {
      environmentId,
      ...webhookSettings,
      events: ["entry.create"],
      headers: [{ name: "Authorization", value: "Bearer s3cret" }],
    });
    const stored = await t.run(async (ctx) => (await ctx.db.get(webhookId))?.headers);
    expect(stored?.[0]?.value).toMatch(/^v1\./);
    const [listed] = await owner.query(api.webhooks.list, { environmentId });
    expect(listed?.headers).toEqual([{ name: "Authorization" }]);
    expect(
      await errorCode(
        owner.mutation(api.webhooks.update, {
          webhookId,
          ...webhookSettings,
          headers: [{ name: "Tessera-Signature", value: "forged" }],
        }),
      ),
    ).toBe("VALIDATION_FAILED");
    await owner.mutation(api.webhooks.update, {
      webhookId,
      ...webhookSettings,
      events: ["entry.create"],
      headers: [{ name: "Authorization" }, { name: "X-Team", value: "web" }],
    });
    await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "Hi" },
    });
    await run();
    expect(received[0]?.headers.get("Authorization")).toBe("Bearer s3cret");
    expect(received[0]?.headers.get("X-Team")).toBe("web");
  });
});

describe("tessera listen", () => {
  async function startSession(t: Backend, token: string) {
    const response = await t.fetch("/management/v1/webhooks/listen", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ forward: "http://localhost:3001/api/webhook", models: ["Post"] }),
    });
    expect(response.status).toBe(200);
    const session: { webhookId: Id<"webhooks">; secret: string; events: string[] } =
      await response.json();
    return session;
  }

  it("queues deliveries for the CLI instead of sending them, and logs its reports", async () => {
    const { t, owner, environmentId, token, run } = await setup();
    const received = receiver();
    const { webhookId, secret } = await startSession(t, token);
    expect(secret).toMatch(/^whsec_/);

    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "Local" },
    });
    await owner.mutation(api.entries.publish, { entryId });
    await t.finishInProgressScheduledFunctions();
    expect(received).toHaveLength(0);

    const pending = await t.query(api.webhookListeners.pending, { token, webhookId });
    expect(pending?.deliveries.map((delivery) => delivery.event)).toEqual([
      "entry.create",
      "entry.publish",
    ]);
    // Only the token's own session is readable.
    const { token: other } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "Other",
      permissions: ["settings:write"],
      stages: ["PUBLISHED"],
    });
    expect(await t.query(api.webhookListeners.pending, { token: other, webhookId })).toBeNull();

    // The CLI signs with the session's secret, forwards, and reports.
    const [first, second] = pending?.deliveries ?? [];
    expect(await signWebhook(secret, 1, first?.body ?? "")).toMatch(/^t=1,v1=/);
    await t.mutation(api.webhookListeners.report, {
      token,
      webhookId,
      deliveryId: first?._id ?? ("" as Id<"webhookDeliveries">),
      ok: true,
      responseStatus: 204,
      durationMs: 12,
    });
    await t.mutation(api.webhookListeners.report, {
      token,
      webhookId,
      deliveryId: second?._id ?? ("" as Id<"webhookDeliveries">),
      ok: false,
      responseText: "connect ECONNREFUSED",
      durationMs: 3,
    });
    const after = await t.query(api.webhookListeners.pending, { token, webhookId });
    expect(after?.deliveries).toEqual([]);
    const log = await owner.query(api.webhooks.deliveries, {
      webhookId,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(log.page.map((delivery) => delivery.status).sort()).toEqual(["failed", "succeeded"]);

    // Listen sessions aren't configuration.
    const settings = await t.fetch("/management/v1/settings", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect((await settings.json()).settings.webhooks).toEqual([]);
    await run();
  });

  it("stay alive while the CLI beats, and end when it stops", async () => {
    const { t, owner, environmentId, token } = await setup();
    receiver();
    const { webhookId } = await startSession(t, token);

    vi.advanceTimersByTime(60_000);
    expect(await t.mutation(api.webhookListeners.heartbeat, { token, webhookId })).toBeTypeOf(
      "number",
    );
    // Past the first end (90 s): the heartbeat moved it.
    vi.advanceTimersByTime(40_000);
    await t.finishInProgressScheduledFunctions();
    expect(await t.query(api.webhookListeners.pending, { token, webhookId })).not.toBeNull();

    // No more beats: the session ends, its webhook goes, events no longer queue.
    vi.advanceTimersByTime(60_000);
    await t.finishInProgressScheduledFunctions();
    expect(await t.query(api.webhookListeners.pending, { token, webhookId })).toBeNull();
    expect(await t.mutation(api.webhookListeners.heartbeat, { token, webhookId })).toBeNull();
    expect(await owner.query(api.webhooks.list, { environmentId })).toEqual([]);

    // Stopping ends a session at once.
    const second = await startSession(t, token);
    await t.mutation(api.webhookListeners.stop, { token, webhookId: second.webhookId });
    expect(await owner.query(api.webhooks.list, { environmentId })).toEqual([]);
  });

  it("need a token that may change settings", async () => {
    const { t, owner, environmentId } = await setup();
    const { token } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "Reader",
      permissions: ["content:read"],
      stages: ["PUBLISHED"],
    });
    const response = await t.fetch("/management/v1/webhooks/listen", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ forward: "http://localhost:3001/api/webhook" }),
    });
    expect(response.status).toBe(403);
  });
});
