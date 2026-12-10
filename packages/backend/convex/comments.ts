import { v } from "convex/values";
import { components } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { commentActivity, forgetActivity } from "./lib/activity";
import { assertEntryAccess, contentGuard } from "./lib/contentRules";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";
import { notify as notifyUser } from "./lib/notify";
import { usernamesOf } from "./lib/users";

/**
 * Comments on entries and their fields. A comment starts a thread or replies to one; threads are
 * resolved and reopened as a whole. `@username` mentions project members, who get a
 * notification, as do the others in a thread when someone replies.
 */

const MAX_BODY = 5000;
const MENTION = /(^|[^\w@])@([A-Za-z0-9_.-]{3,64})/g;

async function entryFor(
  ctx: QueryCtx,
  entryId: Id<"entries">,
  check: { action: "read" | "comment"; field?: string | undefined } = { action: "read" },
) {
  const entry = await ctx.db.get(entryId);
  if (!entry) fail("NOT_FOUND", "Entry not found");
  const access = await requirePermission(ctx, entry.projectId, "content:read");
  // Content permissions: the role must read (or comment on) the entry in one of its locales,
  // and see the field a comment is on (lib/contentRules.ts).
  const environment = await ctx.db.get(entry.environmentId);
  if (!environment) fail("NOT_FOUND", "Entry not found");
  const guard = await contentGuard(ctx, {
    environment,
    principal: { kind: "user", userId: access.userId },
  });
  await assertEntryAccess(ctx, guard, { entry, ...check });
  return { entry, access, guard };
}

/** Members of the project that `@names` in `body` name, by user id. */
async function mentionedMembers(ctx: MutationCtx, projectId: Id<"projects">, body: string) {
  const names = new Set([...body.matchAll(MENTION)].map((match) => match[2] ?? ""));
  const ids: string[] = [];
  for (const username of names) {
    const userId = await ctx.runQuery(components.authUsername.public.getUserIdByUsername, {
      username,
    });
    if (!userId) continue;
    const member = await ctx.db
      .query("projectMembers")
      .withIndex("by_project_user", (q) => q.eq("projectId", projectId).eq("userId", userId))
      .unique();
    if (member) ids.push(userId);
  }
  return ids;
}

export const add = mutation({
  args: {
    entryId: v.id("entries"),
    body: v.string(),
    field: v.optional(v.string()),
    parentId: v.optional(v.id("comments")),
  },
  returns: v.id("comments"),
  handler: async (ctx, { entryId, field, parentId, ...args }) => {
    const { entry, access, guard } = await entryFor(ctx, entryId, { action: "comment", field });
    const body = args.body.trim();
    if (!body) fail("VALIDATION_FAILED", "Write something first");
    if (body.length > MAX_BODY)
      fail("VALIDATION_FAILED", `Keep comments under ${MAX_BODY} characters`);
    let parent: Doc<"comments"> | null = null;
    if (parentId) {
      parent = await ctx.db.get(parentId);
      const hidden = parent?.field && guard.fields(entry.modelId)[parent.field] === "hidden";
      if (!parent || parent.entryId !== entryId || parent.parentId || hidden) {
        fail("NOT_FOUND", "That thread doesn't exist on this entry");
      }
    }
    const mentions = await mentionedMembers(ctx, entry.projectId, body);
    const commentId = await ctx.db.insert("comments", {
      projectId: entry.projectId,
      entryId,
      // Replies belong to their thread's field.
      ...(parent?.field ? { field: parent.field } : field && !parent ? { field } : {}),
      ...(parent ? { parentId: parent._id } : {}),
      body,
      authorId: access.userId,
      mentions,
    });
    // Activity feed (lib/activity.ts): the comment shows on the entry's timeline.
    const comment = await ctx.db.get(commentId);
    if (comment) await commentActivity(ctx, comment, entry);

    const notify = new Map<string, "mention" | "reply">();
    if (parent) {
      const replies = await ctx.db
        .query("comments")
        .withIndex("by_parent", (q) => q.eq("parentId", parent._id))
        .take(200);
      for (const comment of [parent, ...replies]) notify.set(comment.authorId, "reply");
      // Replying reopens a resolved thread.
      if (parent.resolvedAt) {
        await ctx.db.patch(parent._id, { resolvedAt: undefined, resolvedBy: undefined });
      }
    }
    for (const userId of mentions) notify.set(userId, "mention");
    notify.delete(access.userId);
    for (const [userId, kind] of notify) {
      await notifyUser(ctx, {
        userId,
        projectId: entry.projectId,
        kind,
        entryId,
        commentId,
        actorId: access.userId,
      });
    }
    return commentId;
  },
});

/** Resolves or reopens a thread. */
export const resolve = mutation({
  args: { commentId: v.id("comments"), resolved: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { commentId, resolved }) => {
    const comment = await ctx.db.get(commentId);
    if (!comment) fail("NOT_FOUND", "Comment not found");
    if (comment.parentId) fail("VALIDATION_FAILED", "Resolve the thread, not a reply");
    const { access } = await entryFor(ctx, comment.entryId);
    await ctx.db.patch(
      commentId,
      resolved
        ? { resolvedAt: Date.now(), resolvedBy: access.userId }
        : { resolvedAt: undefined, resolvedBy: undefined },
    );
    return null;
  },
});

/** Deletes a comment (a thread with its replies); only its author can. */
export const remove = mutation({
  args: { commentId: v.id("comments") },
  returns: v.null(),
  handler: async (ctx, { commentId }) => {
    const comment = await ctx.db.get(commentId);
    if (!comment) return null;
    const { access } = await entryFor(ctx, comment.entryId);
    if (comment.authorId !== access.userId)
      fail("FORBIDDEN", "Only its author can delete a comment");
    const replies = await ctx.db
      .query("comments")
      .withIndex("by_parent", (q) => q.eq("parentId", commentId))
      .collect();
    for (const doomed of [comment, ...replies]) {
      const notes = await ctx.db
        .query("notifications")
        .withIndex("by_comment", (q) => q.eq("commentId", doomed._id))
        .collect();
      for (const note of notes) await ctx.db.delete(note._id);
      await forgetActivity(ctx, doomed._id);
      await ctx.db.delete(doomed._id);
    }
    return null;
  },
});

const commentV = v.object({
  _id: v.id("comments"),
  body: v.string(),
  author: v.union(v.string(), v.null()),
  authorId: v.string(),
  createdAt: v.number(),
});

/** An entry's threads, oldest first, each with its replies and who resolved it. */
export const list = query({
  args: { entryId: v.id("entries") },
  returns: v.array(
    v.object({
      ...commentV.fields,
      field: v.union(v.string(), v.null()),
      resolvedAt: v.union(v.number(), v.null()),
      resolvedBy: v.union(v.string(), v.null()),
      replies: v.array(commentV),
    }),
  ),
  handler: async (ctx, { entryId }) => {
    const { entry, guard } = await entryFor(ctx, entryId);
    // Threads on fields hidden from the caller are left out.
    const limited = guard.fields(entry.modelId);
    const all = await ctx.db
      .query("comments")
      .withIndex("by_entry", (q) => q.eq("entryId", entryId))
      .take(1000);
    const names = await usernamesOf(ctx, [
      ...all.map((comment) => comment.authorId),
      ...all.flatMap((comment) => (comment.resolvedBy ? [comment.resolvedBy] : [])),
    ]);
    const view = (comment: Doc<"comments">) => ({
      _id: comment._id,
      body: comment.body,
      author: names.get(comment.authorId) ?? null,
      authorId: comment.authorId,
      createdAt: comment._creationTime,
    });
    return all
      .filter(
        (comment) => !comment.parentId && !(comment.field && limited[comment.field] === "hidden"),
      )
      .map((thread) => ({
        ...view(thread),
        field: thread.field ?? null,
        resolvedAt: thread.resolvedAt ?? null,
        resolvedBy: thread.resolvedBy ? (names.get(thread.resolvedBy) ?? null) : null,
        replies: all.filter((reply) => reply.parentId === thread._id).map(view),
      }));
  },
});

/** Usernames of the project's members, for @mention suggestions. */
export const mentionable = query({
  args: { entryId: v.id("entries") },
  returns: v.array(v.string()),
  handler: async (ctx, { entryId }) => {
    const { entry } = await entryFor(ctx, entryId);
    const members = await ctx.db
      .query("projectMembers")
      .withIndex("by_project_user", (q) => q.eq("projectId", entry.projectId))
      .take(1000);
    const names = await usernamesOf(
      ctx,
      members.map((member) => member.userId),
    );
    return [...names.values()].filter((name) => name !== null).sort();
  },
});
