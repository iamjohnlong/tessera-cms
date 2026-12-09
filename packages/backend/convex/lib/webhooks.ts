import type { WebhookEvent } from "@tessera/core";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { cacheTag, enqueuePurge } from "./delivery";

/** The actor id prefix of changes made with an API token. */
export const TOKEN_ACTOR = "token:";

/** Payloads larger than this are sent without the entry's data. */
const MAX_BODY_LENGTH = 256 * 1024;

export interface WebhookEventInput {
  environment: Doc<"environments">;
  event: WebhookEvent;
  actorId: string;
  entry?: {
    id: Id<"entries">;
    modelId: string;
    modelApiId: string;
    /** The stage the event happened in; null for deletes, which affect every stage. */
    stage: string | null;
    locales?: string[];
  };
  asset?: {
    id: Id<"assets">;
    fileName: string;
    mimeType: string;
    /** `asset.replace`: the new and the previous file's SHA-256 (hex) and the previous name. */
    sha256?: string;
    previousSha256?: string;
    previousFileName?: string;
  };
  /** `environment.promote` (convex/environments.ts): the alias and where it pointed before. */
  alias?: { name: string; from: string | null; to: string; rollback: boolean };
  /** `entry.transition` (lib/workflows.ts): the workflow and the steps the entry moved between. */
  transition?: {
    workflow: { id: Id<"workflows">; name: string };
    from: { apiId: string; name: string };
    to: { apiId: string; name: string };
    comment: string | null;
    publishedTo: string[];
  };
  /** The entry's data in the event's stage, loaded only when a webhook wants it. */
  loadData?: () => Promise<unknown>;
}

/** Whether a webhook wants this event. */
function matches(webhook: Doc<"webhooks">, input: WebhookEventInput): boolean {
  if (!webhook.enabled || !webhook.events.includes(input.event)) return false;
  const { entry } = input;
  if (!entry) return true;
  if (webhook.modelIds.length > 0 && !webhook.modelIds.includes(entry.modelId)) return false;
  return (
    webhook.stages.length === 0 || entry.stage === null || webhook.stages.includes(entry.stage)
  );
}

/** Queues a delivery of `body` to a webhook and schedules its first attempt. */
export async function queueDelivery(
  ctx: MutationCtx,
  webhook: Doc<"webhooks">,
  event: string,
  body: string,
): Promise<Id<"webhookDeliveries">> {
  const deliveryId = await ctx.db.insert("webhookDeliveries", {
    projectId: webhook.projectId,
    environmentId: webhook.environmentId,
    webhookId: webhook._id,
    event,
    body,
    status: "pending",
    attempts: 0,
  });
  await ctx.scheduler.runAfter(0, internal.webhooks.deliver, { deliveryId });
  return deliveryId;
}

/**
 * Sends an event to the environment's webhooks that listen for it. Deliveries are queued in
 * the same transaction as the change, so an event goes out exactly when the change commits.
 */
export async function emitWebhookEvent(ctx: MutationCtx, input: WebhookEventInput): Promise<void> {
  // CDN purges (lib/delivery.ts): cached reads through the alias now mean another environment.
  if (input.event === "environment.promote") {
    const environmentId = input.environment._id;
    await enqueuePurge(ctx, environmentId, [cacheTag.environment(environmentId)], input.event);
  }
  const webhooks = (
    await ctx.db
      .query("webhooks")
      .withIndex("by_env", (q) => q.eq("environmentId", input.environment._id))
      .take(100)
  ).filter((webhook) => matches(webhook, input));
  if (webhooks.length === 0) return;

  const project = await ctx.db.get(input.environment.projectId);
  const base = {
    id: `evt_${crypto.randomUUID().replace(/-/g, "")}`,
    type: input.event,
    createdAt: new Date().toISOString(),
    project: { id: input.environment.projectId, slug: project?.slug ?? null },
    environment: input.environment.apiId,
    // API tokens act as `token:<id>`; everyone else is a member.
    actor: input.actorId.startsWith(TOKEN_ACTOR)
      ? { type: "token", id: input.actorId.slice(TOKEN_ACTOR.length) }
      : { type: "member", id: input.actorId },
    ...(input.entry
      ? {
          entry: {
            id: input.entry.id,
            model: input.entry.modelApiId,
            stage: input.entry.stage,
            ...(input.entry.locales ? { locales: input.entry.locales } : {}),
          },
        }
      : {}),
    ...(input.asset ? { asset: input.asset } : {}),
    ...(input.transition ? { transition: input.transition } : {}),
    ...(input.alias ? { alias: input.alias } : {}),
  };
  const plain = JSON.stringify(base);
  let withData: string | undefined;
  for (const webhook of webhooks) {
    let body = plain;
    if (webhook.includePayload && input.loadData) {
      withData ??= JSON.stringify({ ...base, data: (await input.loadData()) ?? null });
      body =
        withData.length <= MAX_BODY_LENGTH
          ? withData
          : JSON.stringify({ ...base, dataTruncated: true });
    }
    await queueDelivery(ctx, webhook, input.event, body);
  }
}
