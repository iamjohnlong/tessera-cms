import type { WithoutSystemFields } from "convex/server";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { emailSettings } from "./email";
import type { Channel, NotificationKind } from "./emailSchema";

/**
 * Notifying someone (COL-05, docs/NOTIFICATIONS.md): every notification goes through `notify`,
 * which follows the recipient's channel for its kind. "off" drops it, "inApp" puts it in the
 * bell, "email" also emails it (convex/notificationEmails.ts batches and digests the emails).
 */

/** The channel of a kind nobody chose one for. */
export const DEFAULT_CHANNELS: Record<NotificationKind, Channel> = {
  mention: "email",
  reply: "email",
  workflow: "email",
  taskAssigned: "email",
  taskDue: "email",
  taskOverdue: "email",
  taskCompleted: "inApp",
  publishFailed: "email",
  aiBudget: "email",
};

export async function preferencesOf(
  ctx: QueryCtx,
  userId: string,
): Promise<Doc<"notificationPreferences"> | null> {
  return await ctx.db
    .query("notificationPreferences")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
}

export const channelOf = (
  preferences: Doc<"notificationPreferences"> | null,
  kind: NotificationKind,
): Channel => preferences?.channels[kind] ?? DEFAULT_CHANNELS[kind];

/** Notifies `row.userId` of something, on the channels they chose for its kind. */
export async function notify(
  ctx: MutationCtx,
  row: WithoutSystemFields<Doc<"notifications">>,
): Promise<void> {
  const channel = channelOf(await preferencesOf(ctx, row.userId), row.kind);
  if (channel === "off") return;
  const notificationId = await ctx.db.insert("notifications", row);
  if (channel === "email" && emailSettings()) {
    await ctx.scheduler.runAfter(0, internal.notificationEmails.dispatch, { notificationId });
  }
}

/**
 * Tells whoever planned a scheduled publish or ran a release that it failed: about the entry
 * when there is one, else about the project (the notification leads to the Scheduled page).
 */
export async function notifyPublishFailed(
  ctx: MutationCtx,
  failure: {
    projectId: Id<"projects">;
    userId: string;
    entryId?: Id<"entries">;
    message: string;
  },
): Promise<void> {
  const entry = failure.entryId ? await ctx.db.get(failure.entryId) : null;
  await notify(ctx, {
    userId: failure.userId,
    projectId: failure.projectId,
    kind: "publishFailed",
    ...(entry ? { entryId: entry._id } : {}),
    message: failure.message,
    actorId: failure.userId,
  });
}
