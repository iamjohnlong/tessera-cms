import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { getInstanceRole } from "./lib/access";
import { requireUserId } from "./lib/auth";

const instanceRoleV = v.union(v.literal("owner"), v.literal("admin"), v.literal("member"));

/** Joins the install after sign-in. The first user becomes the owner. Idempotent. */
export const ensureMember = mutation({
  args: {},
  returns: instanceRoleV,
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const existing = await getInstanceRole(ctx, userId);
    if (existing) return existing;
    const anyMember = await ctx.db.query("instanceMembers").first();
    const role = anyMember ? "member" : "owner";
    await ctx.db.insert("instanceMembers", { userId, role });
    return role;
  },
});

/** The caller's instance role, or null before `ensureMember` ran. */
export const me = query({
  args: {},
  returns: v.object({ userId: v.string(), role: v.union(instanceRoleV, v.null()) }),
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    return { userId, role: await getInstanceRole(ctx, userId) };
  },
});
