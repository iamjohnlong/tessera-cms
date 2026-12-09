import { v } from "convex/values";
import { components } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { requireAll, requirePermission } from "./lib/access";
import { audit } from "./lib/audit";
import { requireUserId } from "./lib/auth";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";
import { grantableRole, keepAnOwner } from "./lib/roles";

/** A project's members, with their usernames and roles; every member may see them. */
export const list = query({
  args: { projectId: v.id("projects") },
  returns: v.array(
    v.object({
      userId: v.string(),
      username: v.union(v.string(), v.null()),
      roleId: v.id("roles"),
      roleName: v.string(),
      joinedAt: v.number(),
    }),
  ),
  handler: async (ctx, { projectId }) => {
    await requirePermission(ctx, projectId, "content:read");
    const members = await ctx.db
      .query("projectMembers")
      .withIndex("by_project_user", (q) => q.eq("projectId", projectId))
      .take(1000);
    const rows = await Promise.all(
      members.map(async (member) => {
        const [username, role] = await Promise.all([
          ctx.runQuery(components.authUsername.public.getUsername, { userId: member.userId }),
          ctx.db.get(member.roleId),
        ]);
        return {
          userId: member.userId,
          username,
          roleId: member.roleId,
          roleName: role?.name ?? "—",
          joinedAt: member._creationTime,
        };
      }),
    );
    return rows.sort((a, b) => (a.username ?? "").localeCompare(b.username ?? ""));
  },
});

async function membership(ctx: MutationCtx, projectId: Id<"projects">, userId: string) {
  const member = await ctx.db
    .query("projectMembers")
    .withIndex("by_project_user", (q) => q.eq("projectId", projectId).eq("userId", userId))
    .unique();
  if (!member) fail("NOT_FOUND", "Member not found");
  return member;
}

/** Gives a member another role. The caller must hold every permission of both roles. */
export const changeRole = mutation({
  args: { projectId: v.id("projects"), userId: v.string(), roleId: v.id("roles") },
  returns: v.null(),
  handler: async (ctx, { projectId, userId, roleId }) => {
    const access = await requirePermission(ctx, projectId, "members:manage");
    const member = await membership(ctx, projectId, userId);
    if (member.roleId === roleId) return null;
    const current = await ctx.db.get(member.roleId);
    requireAll(access, current?.permissions ?? [], `change a ${current?.name ?? ""} member's role`);
    const role = await grantableRole(ctx, access, projectId, roleId);
    await keepAnOwner(ctx, member);
    await ctx.db.patch(member._id, { roleId });
    await audit(ctx, {
      projectId,
      actorId: access.userId,
      action: "member.role",
      targetType: "user",
      targetId: userId,
      details: { from: current?.key ?? null, to: role.key },
    });
    return null;
  },
});

/**
 * Removes a member. Anyone may leave; removing someone else needs members:manage and every
 * permission they hold. The last owner can't go.
 */
export const remove = mutation({
  args: { projectId: v.id("projects"), userId: v.string() },
  returns: v.null(),
  handler: async (ctx, { projectId, userId }) => {
    const callerId = await requireUserId(ctx);
    const leaving = callerId === userId;
    const access = await requirePermission(
      ctx,
      projectId,
      leaving ? "content:read" : "members:manage",
    );
    const member = await membership(ctx, projectId, userId);
    if (!leaving) {
      const role = await ctx.db.get(member.roleId);
      requireAll(access, role?.permissions ?? [], `remove a ${role?.name ?? ""} member`);
    }
    await keepAnOwner(ctx, member);
    await ctx.db.delete(member._id);
    await audit(ctx, {
      projectId,
      actorId: access.userId,
      action: "member.remove",
      targetType: "user",
      targetId: userId,
      details: { left: leaving },
    });
    return null;
  },
});
