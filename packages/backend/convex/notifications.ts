import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, type QueryCtx, query } from "./_generated/server";
import { requireUserId } from "./lib/auth";
import { usernamesOf } from "./lib/users";

/** The caller's latest notifications, newest first, with what to show and where they lead. */
export const list = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("notifications"),
      kind: v.union(
        v.literal("mention"),
        v.literal("reply"),
        v.literal("workflow"),
        v.literal("aiBudget"),
      ),
      actor: v.union(v.string(), v.null()),
      projectSlug: v.string(),
      environmentApiId: v.string(),
      /** Absent on project-wide notifications (`aiBudget`), which lead to the project's settings. */
      modelApiId: v.optional(v.string()),
      entryId: v.optional(v.id("entries")),
      excerpt: v.string(),
      createdAt: v.number(),
      read: v.boolean(),
    }),
  ),
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const rows = await ctx.db
      .query("notifications")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .order("desc")
      .take(30);
    const names = await usernamesOf(
      ctx,
      rows.flatMap((row) => (row.kind === "aiBudget" ? [] : [row.actorId])),
    );
    const items = await Promise.all(
      rows.map(async (row) => {
        const { entryId } = row;
        // AI budget warnings (lib/aiBudgets.ts) belong to the project, not an entry.
        if (row.kind === "aiBudget" || !entryId) return await projectNotice(ctx, row, userId);
        const [comment, entry, project] = await Promise.all([
          row.commentId ? ctx.db.get(row.commentId) : null,
          ctx.db.get(entryId),
          ctx.db.get(row.projectId),
        ]);
        // Someone who left the project no longer sees where its notifications lead.
        const member = await ctx.db
          .query("projectMembers")
          .withIndex("by_project_user", (q) =>
            q.eq("projectId", row.projectId).eq("userId", userId),
          )
          .unique();
        // Mentions and replies show their comment; workflow moves carry their own message.
        const body = comment?.body ?? row.message;
        if (body === undefined || !entry || !project || !member) return null;
        const [environment, model] = await Promise.all([
          ctx.db.get(entry.environmentId),
          ctx.db
            .query("models")
            .withIndex("by_env_modelId", (q) =>
              q.eq("environmentId", entry.environmentId).eq("modelId", entry.modelId),
            )
            .unique(),
        ]);
        if (!environment || !model) return null;
        return {
          _id: row._id,
          kind: row.kind,
          actor: names.get(row.actorId) ?? null,
          projectSlug: project.slug,
          environmentApiId: environment.apiId,
          modelApiId: model.apiId,
          entryId,
          excerpt: body.length > 140 ? `${body.slice(0, 140)}…` : body,
          createdAt: row._creationTime,
          read: row.readAt !== undefined,
        };
      }),
    );
    return items.filter((item) => item !== null);
  },
});

/** A project-wide notification (an AI budget warning), for a member of the project. */
async function projectNotice(ctx: QueryCtx, row: Doc<"notifications">, userId: string) {
  const [project, member, environments] = await Promise.all([
    ctx.db.get(row.projectId),
    ctx.db
      .query("projectMembers")
      .withIndex("by_project_user", (q) => q.eq("projectId", row.projectId).eq("userId", userId))
      .unique(),
    ctx.db
      .query("environments")
      .withIndex("by_project_apiId", (q) => q.eq("projectId", row.projectId))
      .collect(),
  ]);
  const environment = environments.find((candidate) => candidate.isPrimary) ?? environments[0];
  if (!project || !member || !environment || row.message === undefined) return null;
  return {
    _id: row._id,
    kind: row.kind,
    actor: null,
    projectSlug: project.slug,
    environmentApiId: environment.apiId,
    excerpt: row.message,
    createdAt: row._creationTime,
    read: row.readAt !== undefined,
  };
}

export const unreadCount = query({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const unread = await ctx.db
      .query("notifications")
      .withIndex("by_user_unread", (q) => q.eq("userId", userId).eq("readAt", undefined))
      .take(100);
    return unread.length;
  },
});

/** Marks one notification read, or all of them when `notificationId` is left out. */
export const markRead = mutation({
  args: { notificationId: v.optional(v.id("notifications")) },
  returns: v.null(),
  handler: async (ctx, { notificationId }) => {
    const userId = await requireUserId(ctx);
    const now = Date.now();
    if (notificationId) {
      const row = await ctx.db.get(notificationId);
      if (row && row.userId === userId && row.readAt === undefined) {
        await ctx.db.patch(notificationId, { readAt: now });
      }
      return null;
    }
    const unread = await ctx.db
      .query("notifications")
      .withIndex("by_user_unread", (q) => q.eq("userId", userId).eq("readAt", undefined))
      .take(500);
    for (const row of unread) await ctx.db.patch(row._id, { readAt: now });
    return null;
  },
});
