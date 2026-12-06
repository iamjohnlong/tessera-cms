import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { PERMISSIONS, type Permission, requirePermission } from "./lib/access";
import { generateToken, hashToken, TOKEN_LOOKUP_LENGTH } from "./lib/apiTokens";
import { audit } from "./lib/audit";
import { fail } from "./lib/errors";

/** Tokens act on content only; project and schema administration needs a signed-in member. */
const TOKEN_PERMISSIONS: Partial<Record<string, Permission>> = Object.fromEntries(
  PERMISSIONS.filter((permission) => permission.startsWith("content:")).map((p) => [p, p]),
);

/** `lastUsedAt` is refreshed at most this often, so busy tokens don't write on every request. */
const LAST_USED_RESOLUTION_MS = 60_000;

const tokenV = v.object({
  _id: v.id("apiTokens"),
  _creationTime: v.number(),
  environmentId: v.id("environments"),
  name: v.string(),
  prefix: v.string(),
  permissions: v.array(v.string()),
  stages: v.array(v.string()),
  expiresAt: v.optional(v.number()),
  lastUsedAt: v.optional(v.number()),
});

export const list = query({
  args: { projectId: v.id("projects") },
  returns: v.array(tokenV),
  handler: async (ctx, { projectId }) => {
    await requirePermission(ctx, projectId, "settings:write");
    const tokens = await ctx.db
      .query("apiTokens")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .take(500);
    // Preview tokens are listed and revoked from the preview settings.
    return tokens
      .filter((token) => token.kind === undefined)
      .map(
        ({ projectId: _p, hash: _h, createdBy: _c, kind: _k, defaultStage: _d, ...token }) => token,
      );
  },
});

/** Creates a token and returns its secret, which is never shown again. */
export const create = mutation({
  args: {
    environmentId: v.id("environments"),
    name: v.string(),
    permissions: v.array(v.string()),
    stages: v.array(v.string()),
    expiresAt: v.optional(v.number()),
  },
  returns: v.object({ tokenId: v.id("apiTokens"), token: v.string() }),
  handler: async (ctx, args) => {
    const environment = await ctx.db.get(args.environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    const access = await requirePermission(ctx, environment.projectId, "settings:write");
    const name = args.name.trim();
    if (!name || name.length > 100)
      fail("VALIDATION_FAILED", "Give the token a name (up to 100 characters)");
    if (args.permissions.length === 0) fail("VALIDATION_FAILED", "Choose at least one permission");
    for (const permission of args.permissions) {
      const known = TOKEN_PERMISSIONS[permission];
      if (!known) fail("VALIDATION_FAILED", `"${permission}" can't be granted to a token`);
      // Nobody can mint a token stronger than themselves.
      if (!access.permissions.includes(known)) {
        fail("FORBIDDEN", `Your role doesn't allow ${permission}, so a token can't have it`);
      }
    }
    if (args.stages.length === 0) fail("VALIDATION_FAILED", "Choose at least one stage");
    for (const stage of args.stages) {
      if (!environment.stages.some((candidate) => candidate.apiId === stage)) {
        fail("VALIDATION_FAILED", `Stage "${stage}" doesn't exist`);
      }
    }
    if (args.expiresAt !== undefined && args.expiresAt <= Date.now()) {
      fail("VALIDATION_FAILED", "The expiry must be in the future");
    }

    const token = generateToken();
    const tokenId = await ctx.db.insert("apiTokens", {
      projectId: environment.projectId,
      environmentId: environment._id,
      name,
      prefix: token.slice(0, TOKEN_LOOKUP_LENGTH),
      hash: await hashToken(token),
      permissions: [...new Set(args.permissions)],
      stages: [...new Set(args.stages)],
      ...(args.expiresAt !== undefined ? { expiresAt: args.expiresAt } : {}),
      createdBy: access.userId,
    });
    await audit(ctx, {
      projectId: environment.projectId,
      environmentId: environment._id,
      actorId: access.userId,
      action: "token.create",
      targetType: "apiToken",
      targetId: tokenId,
      details: { name, permissions: args.permissions, stages: args.stages },
    });
    return { tokenId, token };
  },
});

export const revoke = mutation({
  args: { tokenId: v.id("apiTokens") },
  returns: v.null(),
  handler: async (ctx, { tokenId }) => {
    const token = await ctx.db.get(tokenId);
    if (!token) fail("NOT_FOUND", "Token not found");
    const { userId } = await requirePermission(ctx, token.projectId, "settings:write");
    await ctx.db.delete(tokenId);
    await audit(ctx, {
      projectId: token.projectId,
      environmentId: token.environmentId,
      actorId: userId,
      action: "token.revoke",
      targetType: "apiToken",
      targetId: tokenId,
      details: { name: token.name },
    });
    return null;
  },
});

/** Records that a token was used; called by the HTTP APIs after a successful request. */
export const touch = internalMutation({
  args: { tokenId: v.id("apiTokens") },
  returns: v.null(),
  handler: async (ctx, { tokenId }) => {
    const token = await ctx.db.get(tokenId);
    const now = Date.now();
    if (token && (token.lastUsedAt ?? 0) < now - LAST_USED_RESOLUTION_MS) {
      await ctx.db.patch(tokenId, { lastUsedAt: now });
    }
    return null;
  },
});
