import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { requireUserId } from "./lib/auth";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";

/**
 * A user's own Studio preferences, kept with the user so they follow them to another browser
 * (docs/STUDIO-I18N.md). `language` is the interface language; null follows the browser.
 */

const LANGUAGE_PATTERN = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

export const get = query({
  args: {},
  returns: v.object({ language: v.union(v.string(), v.null()) }),
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const user = await ctx.db.get(userId as Id<"users">);
    return { language: user?.language ?? null };
  },
});

export const setLanguage = mutation({
  args: { language: v.union(v.string(), v.null()) },
  returns: v.null(),
  handler: async (ctx, { language }) => {
    const userId = await requireUserId(ctx);
    if (language !== null && !LANGUAGE_PATTERN.test(language)) {
      fail("VALIDATION_FAILED", "That isn't a language code", { field: "language" });
    }
    await ctx.db.patch(userId as Id<"users">, { language: language ?? undefined });
    return null;
  },
});
