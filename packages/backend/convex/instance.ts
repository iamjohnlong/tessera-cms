import { v } from "convex/values";
import { components } from "./_generated/api";
import { getInstanceRole } from "./lib/access";
import { requireUserId } from "./lib/auth";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";

const instanceRoleV = v.union(v.literal("owner"), v.literal("admin"), v.literal("member"));

/** Joins the install after sign-in. The first user becomes the owner. Idempotent. */
export const ensureMember = mutation({
  args: {},
  returns: instanceRoleV,
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const existing = await ctx.db
      .query("instanceMembers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    if (existing?.deactivatedAt !== undefined) fail("FORBIDDEN", "This account is deactivated");
    if (existing) return existing.role;
    const anyMember = await ctx.db.query("instanceMembers").first();
    const role = anyMember ? "member" : "owner";
    await ctx.db.insert("instanceMembers", { userId, role });
    return role;
  },
});

/** The caller's username and instance role (null before `ensureMember` ran). */
export const me = query({
  args: {},
  returns: v.object({
    userId: v.string(),
    username: v.union(v.string(), v.null()),
    role: v.union(instanceRoleV, v.null()),
  }),
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const [username, role] = await Promise.all([
      ctx.runQuery(components.authUsername.public.getUsername, { userId }),
      getInstanceRole(ctx, userId),
    ]);
    return { userId, username, role };
  },
});
