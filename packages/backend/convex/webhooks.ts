import { SIGNATURE_HEADER, signWebhook, WEBHOOK_EVENTS } from "@tessera/core";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
  mutation,
  type QueryCtx,
  query,
} from "./_generated/server";
import { requirePermission } from "./lib/access";
import { audit } from "./lib/audit";
import { fail } from "./lib/errors";
import { queueDelivery } from "./lib/webhooks";

/**
 * Webhooks: an environment's subscriptions to content events, and their deliveries. Each
 * delivery is a signed POST; failures (no 2xx answer within the timeout) are retried with
 * growing delays, and every attempt is logged so admins can inspect and redeliver it.
 */

/** Waits before the 2nd, 3rd… attempt; the last failure marks the delivery failed. */
const RETRY_DELAYS_MS = [30_000, 2 * 60_000, 10 * 60_000, 60 * 60_000, 6 * 60 * 60_000];
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;
const TIMEOUT_MS = 10_000;
const MAX_RESPONSE_TEXT = 2048;
/** Deliveries are kept this long. */
const RETENTION_MS = 30 * 24 * 60 * 60_000;
const PURGE_BATCH = 200;

const webhookArgs = {
  name: v.string(),
  url: v.string(),
  enabled: v.boolean(),
  events: v.array(v.string()),
  modelIds: v.array(v.string()),
  stages: v.array(v.string()),
  includePayload: v.boolean(),
};

const webhookV = v.object({
  _id: v.id("webhooks"),
  _creationTime: v.number(),
  ...webhookArgs,
  secret: v.string(),
  lastDelivery: v.union(
    v.object({
      status: v.string(),
      responseStatus: v.optional(v.number()),
      at: v.number(),
    }),
    v.null(),
  ),
});

const deliveryV = v.object({
  _id: v.id("webhookDeliveries"),
  _creationTime: v.number(),
  event: v.string(),
  body: v.string(),
  status: v.string(),
  attempts: v.number(),
  nextAttemptAt: v.optional(v.number()),
  lastAttemptAt: v.optional(v.number()),
  responseStatus: v.optional(v.number()),
  responseText: v.optional(v.string()),
  durationMs: v.optional(v.number()),
});

/** `whsec_` and 32 random bytes, base64url. */
function newSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return `whsec_${btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")}`;
}

async function environmentOf(ctx: QueryCtx, environmentId: Id<"environments">) {
  const environment = await ctx.db.get(environmentId);
  if (!environment) fail("NOT_FOUND", "Environment not found");
  return environment;
}

/** The webhook, once the caller is allowed to manage the project's settings. */
async function managedWebhook(ctx: QueryCtx, webhookId: Id<"webhooks">) {
  const webhook = await ctx.db.get(webhookId);
  if (!webhook) fail("NOT_FOUND", "Webhook not found");
  const { userId } = await requirePermission(ctx, webhook.projectId, "settings:write");
  return { webhook, userId };
}

/** Checks a webhook's settings against the environment; fails on the field at fault. */
async function checkSettings(
  ctx: QueryCtx,
  environment: Doc<"environments">,
  args: { name: string; url: string; events: string[]; modelIds: string[]; stages: string[] },
) {
  const name = args.name.trim();
  if (!name || name.length > 100) {
    fail("VALIDATION_FAILED", "Give the webhook a name (up to 100 characters)", { field: "name" });
  }
  let url: URL | undefined;
  try {
    url = new URL(args.url.trim());
  } catch {
    url = undefined;
  }
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) {
    fail("VALIDATION_FAILED", "Enter an http(s) URL", { field: "url" });
  }
  if (args.events.length === 0) {
    fail("VALIDATION_FAILED", "Choose at least one event", { field: "events" });
  }
  for (const event of args.events) {
    if (!WEBHOOK_EVENTS.some((known) => known === event)) {
      fail("VALIDATION_FAILED", `"${event}" isn't an event`, { field: "events" });
    }
  }
  const models = await ctx.db
    .query("models")
    .withIndex("by_env_modelId", (q) => q.eq("environmentId", environment._id))
    .collect();
  for (const modelId of args.modelIds) {
    if (!models.some((model) => model.modelId === modelId && model.kind !== "component")) {
      fail("VALIDATION_FAILED", "A chosen model doesn't exist", { field: "modelIds" });
    }
  }
  for (const stage of args.stages) {
    if (!environment.stages.some((candidate) => candidate.apiId === stage)) {
      fail("VALIDATION_FAILED", `Stage "${stage}" doesn't exist`, { field: "stages" });
    }
  }
  return { name, url: url.toString() };
}

export const list = query({
  args: { environmentId: v.id("environments") },
  returns: v.array(webhookV),
  handler: async (ctx, { environmentId }) => {
    const environment = await environmentOf(ctx, environmentId);
    const { permissions } = await requirePermission(ctx, environment.projectId, "settings:read");
    // Only those who may change webhooks see their signing secrets.
    const canWrite = permissions.includes("settings:write");
    const webhooks = await ctx.db
      .query("webhooks")
      .withIndex("by_env", (q) => q.eq("environmentId", environmentId))
      .take(100);
    return await Promise.all(
      webhooks.map(async ({ projectId: _p, environmentId: _e, createdBy: _c, ...webhook }) => {
        const last = await ctx.db
          .query("webhookDeliveries")
          .withIndex("by_webhook", (q) => q.eq("webhookId", webhook._id))
          .order("desc")
          .first();
        return {
          ...webhook,
          secret: canWrite ? webhook.secret : "",
          lastDelivery: last
            ? {
                status: last.status,
                ...(last.responseStatus !== undefined
                  ? { responseStatus: last.responseStatus }
                  : {}),
                at: last.lastAttemptAt ?? last._creationTime,
              }
            : null,
        };
      }),
    );
  },
});

export interface WebhookSettings {
  name: string;
  url: string;
  enabled: boolean;
  events: string[];
  modelIds: string[];
  stages: string[];
  includePayload: boolean;
}

/** A signing secret given by its owner (config as code reads it from an env var), checked. */
function checkSecret(secret: string): string {
  if (secret.length < 16 || secret.length > 256 || /\s/.test(secret)) {
    fail("VALIDATION_FAILED", "A webhook secret is 16–256 characters without spaces", {
      field: "secret",
    });
  }
  return secret;
}

/**
 * Adds a webhook as `actorId`, who may change settings. Its secret is new, unless one is given
 * (config as code).
 */
export async function createWebhook(
  ctx: MutationCtx,
  environment: Doc<"environments">,
  actorId: string,
  args: WebhookSettings,
  secret?: string,
): Promise<Id<"webhooks">> {
  const checked = await checkSettings(ctx, environment, args);
  const webhookId = await ctx.db.insert("webhooks", {
    projectId: environment.projectId,
    environmentId: environment._id,
    ...args,
    ...checked,
    events: [...new Set(args.events)],
    secret: secret === undefined ? newSecret() : checkSecret(secret),
    createdBy: actorId,
  });
  await audit(ctx, {
    projectId: environment.projectId,
    environmentId: environment._id,
    actorId,
    action: "webhook.create",
    targetType: "webhook",
    targetId: webhookId,
    details: { name: checked.name, url: checked.url, events: args.events },
  });
  return webhookId;
}

export const create = mutation({
  args: { environmentId: v.id("environments"), ...webhookArgs },
  returns: v.id("webhooks"),
  handler: async (ctx, { environmentId, ...args }) => {
    const environment = await environmentOf(ctx, environmentId);
    const { userId } = await requirePermission(ctx, environment.projectId, "settings:write");
    return await createWebhook(ctx, environment, userId, args);
  },
});

/** Replaces a webhook's settings as `actorId`; `secret`, when given, replaces its secret too. */
export async function updateWebhook(
  ctx: MutationCtx,
  webhook: Doc<"webhooks">,
  actorId: string,
  args: WebhookSettings,
  secret?: string,
): Promise<void> {
  const environment = await environmentOf(ctx, webhook.environmentId);
  const checked = await checkSettings(ctx, environment, args);
  await ctx.db.patch(webhook._id, {
    ...args,
    ...checked,
    events: [...new Set(args.events)],
    ...(secret === undefined ? {} : { secret: checkSecret(secret) }),
  });
  await audit(ctx, {
    projectId: webhook.projectId,
    environmentId: webhook.environmentId,
    actorId,
    action: "webhook.update",
    targetType: "webhook",
    targetId: webhook._id,
    details: {
      name: checked.name,
      url: checked.url,
      events: args.events,
      enabled: args.enabled,
      ...(secret === undefined ? {} : { replacedSecret: true }),
    },
  });
}

export const update = mutation({
  args: { webhookId: v.id("webhooks"), ...webhookArgs },
  returns: v.null(),
  handler: async (ctx, { webhookId, ...args }) => {
    const { webhook, userId } = await managedWebhook(ctx, webhookId);
    await updateWebhook(ctx, webhook, userId, args);
    return null;
  },
});

/** Replaces the signing secret; receivers need the new one from now on. */
export const rotateSecret = mutation({
  args: { webhookId: v.id("webhooks") },
  returns: v.string(),
  handler: async (ctx, { webhookId }) => {
    const { webhook, userId } = await managedWebhook(ctx, webhookId);
    const secret = newSecret();
    await ctx.db.patch(webhookId, { secret });
    await audit(ctx, {
      projectId: webhook.projectId,
      environmentId: webhook.environmentId,
      actorId: userId,
      action: "webhook.update",
      targetType: "webhook",
      targetId: webhookId,
      details: { rotatedSecret: true },
    });
    return secret;
  },
});

/** Deletes a webhook as `actorId`; its delivery log goes in the background. */
export async function removeWebhook(
  ctx: MutationCtx,
  webhook: Doc<"webhooks">,
  actorId: string,
): Promise<void> {
  await ctx.db.delete(webhook._id);
  await ctx.scheduler.runAfter(0, internal.webhooks.purgeDeliveries, { webhookId: webhook._id });
  await audit(ctx, {
    projectId: webhook.projectId,
    environmentId: webhook.environmentId,
    actorId,
    action: "webhook.delete",
    targetType: "webhook",
    targetId: webhook._id,
    details: { name: webhook.name },
  });
}

export const remove = mutation({
  args: { webhookId: v.id("webhooks") },
  returns: v.null(),
  handler: async (ctx, { webhookId }) => {
    const { webhook, userId } = await managedWebhook(ctx, webhookId);
    await removeWebhook(ctx, webhook, userId);
    return null;
  },
});

/** Sends a `webhook.test` event, to check that the receiver answers and verifies it. */
export const sendTest = mutation({
  args: { webhookId: v.id("webhooks") },
  returns: v.id("webhookDeliveries"),
  handler: async (ctx, { webhookId }) => {
    const { webhook, userId } = await managedWebhook(ctx, webhookId);
    const environment = await environmentOf(ctx, webhook.environmentId);
    const project = await ctx.db.get(webhook.projectId);
    const body = JSON.stringify({
      id: `evt_${crypto.randomUUID().replace(/-/g, "")}`,
      type: "webhook.test",
      createdAt: new Date().toISOString(),
      project: { id: webhook.projectId, slug: project?.slug ?? null },
      environment: environment.apiId,
      actor: { type: "member", id: userId },
    });
    return await queueDelivery(ctx, webhook, "webhook.test", body);
  },
});

/** A webhook's deliveries, newest first. */
export const deliveries = query({
  args: { webhookId: v.id("webhooks"), paginationOpts: paginationOptsValidator },
  returns: paginationResultValidator(deliveryV),
  handler: async (ctx, { webhookId, paginationOpts }) => {
    const webhook = await ctx.db.get(webhookId);
    if (!webhook) fail("NOT_FOUND", "Webhook not found");
    await requirePermission(ctx, webhook.projectId, "settings:read");
    const result = await ctx.db
      .query("webhookDeliveries")
      .withIndex("by_webhook", (q) => q.eq("webhookId", webhookId))
      .order("desc")
      .paginate({ ...paginationOpts, numItems: Math.min(paginationOpts.numItems, 50) });
    return {
      ...result,
      page: result.page.map(
        ({ projectId: _p, environmentId: _e, webhookId: _w, ...delivery }) => delivery,
      ),
    };
  },
});

/** Sends a delivery's event again, as a new delivery with the same body. */
export const redeliver = mutation({
  args: { deliveryId: v.id("webhookDeliveries") },
  returns: v.id("webhookDeliveries"),
  handler: async (ctx: MutationCtx, { deliveryId }) => {
    const delivery = await ctx.db.get(deliveryId);
    if (!delivery) fail("NOT_FOUND", "Delivery not found");
    const { webhook } = await managedWebhook(ctx, delivery.webhookId);
    return await queueDelivery(ctx, webhook, delivery.event, delivery.body);
  },
});

export const forSending = internalQuery({
  args: { deliveryId: v.id("webhookDeliveries") },
  returns: v.union(
    v.object({
      body: v.string(),
      event: v.string(),
      attempts: v.number(),
      url: v.string(),
      secret: v.string(),
      enabled: v.boolean(),
    }),
    v.null(),
  ),
  handler: async (ctx, { deliveryId }) => {
    const delivery = await ctx.db.get(deliveryId);
    const webhook = delivery ? await ctx.db.get(delivery.webhookId) : null;
    if (!delivery || !webhook) return null;
    return {
      body: delivery.body,
      event: delivery.event,
      attempts: delivery.attempts,
      url: webhook.url,
      secret: webhook.secret,
      enabled: webhook.enabled,
    };
  },
});

/** Logs an attempt; failures are retried after a growing delay until attempts run out. */
export const recordAttempt = internalMutation({
  args: {
    deliveryId: v.id("webhookDeliveries"),
    ok: v.boolean(),
    retry: v.boolean(),
    responseStatus: v.optional(v.number()),
    responseText: v.optional(v.string()),
    durationMs: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, { deliveryId, ok, retry, ...result }) => {
    const delivery = await ctx.db.get(deliveryId);
    if (!delivery) return null;
    const attempts = delivery.attempts + 1;
    const delay = RETRY_DELAYS_MS[attempts - 1];
    const now = Date.now();
    const retrying = !ok && retry && delay !== undefined;
    await ctx.db.patch(deliveryId, {
      ...result,
      attempts,
      lastAttemptAt: now,
      status: ok ? "succeeded" : retrying ? "retrying" : "failed",
      nextAttemptAt: retrying ? now + delay : undefined,
    });
    if (retrying) await ctx.scheduler.runAfter(delay, internal.webhooks.deliver, { deliveryId });
    return null;
  },
});

/** One attempt: a signed POST, answered with 2xx within the timeout to count as delivered. */
export const deliver = internalAction({
  args: { deliveryId: v.id("webhookDeliveries") },
  returns: v.null(),
  handler: async (ctx, { deliveryId }) => {
    const delivery = await ctx.runQuery(internal.webhooks.forSending, { deliveryId });
    if (!delivery) return null;
    if (!delivery.enabled) {
      await ctx.runMutation(internal.webhooks.recordAttempt, {
        deliveryId,
        ok: false,
        retry: false,
        responseText: "The webhook is disabled",
        durationMs: 0,
      });
      return null;
    }
    const timestamp = Math.floor(Date.now() / 1000);
    const started = Date.now();
    try {
      const response = await fetch(delivery.url, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "Tessera-Webhooks/1",
          "Tessera-Event": delivery.event,
          "Tessera-Delivery": deliveryId,
          [SIGNATURE_HEADER]: await signWebhook(delivery.secret, timestamp, delivery.body),
        },
        body: delivery.body,
      });
      const text = (await response.text().catch(() => "")).slice(0, MAX_RESPONSE_TEXT);
      await ctx.runMutation(internal.webhooks.recordAttempt, {
        deliveryId,
        ok: response.status >= 200 && response.status < 300,
        retry: true,
        responseStatus: response.status,
        responseText: text,
        durationMs: Date.now() - started,
      });
    } catch (error) {
      const timedOut = error instanceof Error && error.name === "TimeoutError";
      await ctx.runMutation(internal.webhooks.recordAttempt, {
        deliveryId,
        ok: false,
        retry: true,
        responseText: timedOut
          ? `No answer within ${TIMEOUT_MS / 1000} seconds`
          : `Couldn't connect: ${error instanceof Error ? error.message : String(error)}`,
        durationMs: Date.now() - started,
      });
    }
    return null;
  },
});

/** Deletes a removed webhook's deliveries, a batch per run. */
export const purgeDeliveries = internalMutation({
  args: { webhookId: v.id("webhooks") },
  returns: v.null(),
  handler: async (ctx, { webhookId }) => {
    const rows = await ctx.db
      .query("webhookDeliveries")
      .withIndex("by_webhook", (q) => q.eq("webhookId", webhookId))
      .take(PURGE_BATCH);
    for (const row of rows) await ctx.db.delete(row._id);
    if (rows.length === PURGE_BATCH) {
      await ctx.scheduler.runAfter(0, internal.webhooks.purgeDeliveries, { webhookId });
    }
    return null;
  },
});

/** Deletes deliveries older than the retention period, oldest first; runs from a cron. */
export const purgeOldDeliveries = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const cutoff = Date.now() - RETENTION_MS;
    const rows = await ctx.db
      .query("webhookDeliveries")
      .withIndex("by_creation_time", (q) => q.lt("_creationTime", cutoff))
      .take(PURGE_BATCH);
    for (const row of rows) await ctx.db.delete(row._id);
    if (rows.length === PURGE_BATCH) {
      await ctx.scheduler.runAfter(0, internal.webhooks.purgeOldDeliveries, {});
    }
    return null;
  },
});
