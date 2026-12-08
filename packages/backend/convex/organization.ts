import { v } from "convex/values";
import { components } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import {
  deactivateUser,
  instanceMember,
  reactivateUser,
  requireInstanceAdmin,
} from "./lib/directory";
import { fail } from "./lib/errors";

/**
 * The Organization page's member list (docs/SSO.md): everyone in the install, their instance
 * role, how they are provisioned and when they last signed in; deactivate and reactivate.
 */

export const members = query({
  args: {},
  returns: v.object({
    callerId: v.string(),
    callerRole: v.union(v.literal("owner"), v.literal("admin")),
    members: v.array(
      v.object({
        userId: v.string(),
        username: v.union(v.string(), v.null()),
        email: v.union(v.string(), v.null()),
        role: v.union(v.literal("owner"), v.literal("admin"), v.literal("member")),
        deactivatedAt: v.union(v.number(), v.null()),
        lastSignInAt: v.union(v.number(), v.null()),
        joinedAt: v.number(),
        scim: v.boolean(),
        sso: v.boolean(),
      }),
    ),
  }),
  handler: async (ctx) => {
    const caller = await requireInstanceAdmin(ctx, { allowAdmin: true });
    const rows = await ctx.db.query("instanceMembers").take(1000);
    const members = await Promise.all(
      rows.map(async (row) => {
        const [username, identities, scim, sso] = await Promise.all([
          ctx.runQuery(components.authUsername.public.getUsername, { userId: row.userId }),
          ctx.db
            .query("authIdentities")
            .withIndex("by_user_method", (q) => q.eq("userId", row.userId))
            .collect(),
          ctx.db
            .query("scimUsers")
            .withIndex("by_user", (q) => q.eq("userId", row.userId))
            .unique(),
          ctx.db
            .query("ssoAccounts")
            .withIndex("by_user", (q) => q.eq("userId", row.userId))
            .first(),
        ]);
        const lastSignIn = Math.max(0, ...identities.map((identity) => identity.lastSignInAt));
        return {
          userId: row.userId,
          username,
          email:
            scim?.email ??
            sso?.email ??
            identities.find((identity) => identity.email)?.email ??
            null,
          role: row.role,
          deactivatedAt: row.deactivatedAt ?? null,
          lastSignInAt: lastSignIn > 0 ? lastSignIn : null,
          joinedAt: row._creationTime,
          scim: scim !== null && scim.deletedAt === undefined,
          sso: sso !== null,
        };
      }),
    );
    return {
      callerId: caller.userId,
      callerRole: caller.role,
      members: members.sort((a, b) => (a.username ?? "").localeCompare(b.username ?? "")),
    };
  },
});

/**
 * Deactivates a member: signed out everywhere, no sign-in, no project roles. Owners and admins
 * may; only owners may deactivate an owner; nobody deactivates themselves.
 */
export const deactivate = mutation({
  args: { userId: v.string() },
  returns: v.null(),
  handler: async (ctx, { userId }) => {
    const caller = await requireInstanceAdmin(ctx, { allowAdmin: true });
    if (userId === caller.userId) fail("CONFLICT", "You can't deactivate yourself");
    const member = await instanceMember(ctx, userId);
    if (!member) fail("NOT_FOUND", "Member not found");
    if (member.role === "owner" && caller.role !== "owner") {
      fail("FORBIDDEN", "Only instance owners can deactivate an owner");
    }
    await deactivateUser(ctx, userId, caller.userId, "studio");
    return null;
  },
});

export const reactivate = mutation({
  args: { userId: v.string() },
  returns: v.null(),
  handler: async (ctx, { userId }) => {
    const caller = await requireInstanceAdmin(ctx, { allowAdmin: true });
    const member = await instanceMember(ctx, userId);
    if (!member) fail("NOT_FOUND", "Member not found");
    if (member.role === "owner" && caller.role !== "owner") {
      fail("FORBIDDEN", "Only instance owners can reactivate an owner");
    }
    await reactivateUser(ctx, userId, caller.userId);
    return null;
  },
});
