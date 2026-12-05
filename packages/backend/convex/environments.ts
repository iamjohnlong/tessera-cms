import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { audit } from "./lib/audit";
import { fail } from "./lib/errors";

const LOCALE_CODE_PATTERN = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

const localeV = v.object({
  code: v.string(),
  displayName: v.string(),
  fallbacks: v.array(v.string()),
});

export const listByProject = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    await requirePermission(ctx, projectId, "content:read");
    return await ctx.db
      .query("environments")
      .withIndex("by_project_apiId", (q) => q.eq("projectId", projectId))
      .take(100);
  },
});

export const updateLocales = mutation({
  args: {
    environmentId: v.id("environments"),
    defaultLocale: v.string(),
    locales: v.array(localeV),
  },
  returns: v.null(),
  handler: async (ctx, { environmentId, defaultLocale, locales }) => {
    const environment = await ctx.db.get(environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    const { userId } = await requirePermission(ctx, environment.projectId, "settings:write");

    const codes = new Set<string>();
    for (const locale of locales) {
      if (!LOCALE_CODE_PATTERN.test(locale.code)) {
        fail("VALIDATION_FAILED", `"${locale.code}" is not a valid locale code`);
      }
      if (codes.has(locale.code))
        fail("VALIDATION_FAILED", `Locale "${locale.code}" is listed twice`);
      codes.add(locale.code);
    }
    if (!codes.has(defaultLocale)) {
      fail("VALIDATION_FAILED", `The default locale "${defaultLocale}" must be in the list`);
    }
    const fallbacksOf = new Map(locales.map((locale) => [locale.code, locale.fallbacks]));
    for (const locale of locales) {
      for (const fallback of locale.fallbacks) {
        if (fallback === locale.code || !codes.has(fallback)) {
          fail(
            "VALIDATION_FAILED",
            `Locale "${locale.code}" has an invalid fallback "${fallback}"`,
          );
        }
      }
      // Walk the fallback graph from this locale; reaching it again is a cycle.
      const stack = [...locale.fallbacks];
      const seen = new Set<string>();
      while (stack.length > 0) {
        const code = stack.pop() as string;
        if (code === locale.code) {
          fail("VALIDATION_FAILED", `The fallbacks of "${locale.code}" form a cycle`);
        }
        if (seen.has(code)) continue;
        seen.add(code);
        stack.push(...(fallbacksOf.get(code) ?? []));
      }
    }

    for (const removed of environment.locales.filter((locale) => !codes.has(locale.code))) {
      const inUse = await ctx.db
        .query("entryDocuments")
        .withIndex("by_env_locale", (q) =>
          q.eq("environmentId", environmentId).eq("locale", removed.code),
        )
        .first();
      if (inUse) {
        fail("LOCALE_IN_USE", `Locale "${removed.code}" still has content; delete it first`, {
          locale: removed.code,
        });
      }
    }

    await ctx.db.patch(environmentId, { defaultLocale, locales });
    await audit(ctx, {
      projectId: environment.projectId,
      environmentId,
      actorId: userId,
      action: "locales.update",
      targetType: "environment",
      targetId: environmentId,
      details: { defaultLocale, locales: [...codes] },
    });
    return null;
  },
});
