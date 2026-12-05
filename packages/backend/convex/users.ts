import { v } from "convex/values";
import { internalMutation } from "./_generated/server";

/** Called by Convex Auth the first time it sees an account. Profiles come in a later phase. */
export const createUser = internalMutation({
  args: {
    method: v.object({
      name: v.literal("usernamePassword"),
      profile: v.object({}),
    }),
  },
  returns: v.id("users"),
  handler: async (ctx) => {
    return await ctx.db.insert("users", {});
  },
});
