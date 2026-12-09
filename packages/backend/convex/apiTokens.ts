import { PERMISSIONS, type Permission } from "@tessera/core";
import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { requirePermission } from "./lib/access";
import {
  generateSecret,
  hashToken,
  isLastUseStale,
  TOKEN_LOOKUP_LENGTH,
  TOKEN_PREFIX,
} from "./lib/apiTokens";
import { onAppTokenRevoked } from "./lib/apps";
import { audit } from "./lib/audit";
import { assertNotBroader, roleRestrictions } from "./lib/contentRules";
import { cacheTag, enqueuePurge } from "./lib/delivery";
import { findAlias } from "./lib/environments";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";

/**
 * Tokens act on content and, for the CLI, on the schema, settings (config as code) and custom
 * roles (members:manage); members themselves, the audit log and the project need a signed-in
 * member.
 */
const TOKEN_PERMISSIONS: Partial<Record<string, Permission>> = Object.fromEntries(
  PERMISSIONS.filter(
    (permission) =>
      permission.startsWith("content:") ||
      permission.startsWith("settings:") ||
      permission === "schema:write" ||
      permission === "members:manage",
  ).map((p) => [p, p]),
);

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
  /** The custom role whose content rules and field access the token follows. */
  roleId: v.optional(v.id("roles")),
  /** The environment alias the token follows (ENV-02); it reads whatever the alias points at. */
  alias: v.optional(v.string()),
  /** The app installation this is the token of ("App: <name>", docs/APPS.md). */
  appInstallationId: v.optional(v.id("appInstallations")),
});

export const list = query({
  args: { projectId: v.id("projects") },
  returns: v.array(tokenV),
  handler: async (ctx, { projectId }) => {
    await requirePermission(ctx, projectId, "settings:read");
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
    /** A custom role whose content rules and field access the token follows. */
    roleId: v.optional(v.id("roles")),
    /**
     * An environment alias of the project (e.g. `production`) for the token to follow: it reads
     * whatever environment the alias points at, also after a promotion. `environmentId` is
     * then ignored.
     */
    alias: v.optional(v.string()),
  },
  returns: v.object({ tokenId: v.id("apiTokens"), token: v.string() }),
  handler: async (ctx, args) => {
    const named = await ctx.db.get(args.environmentId);
    if (!named) fail("NOT_FOUND", "Environment not found");
    const alias =
      args.alias === undefined ? null : await findAlias(ctx, named.projectId, args.alias);
    if (args.alias !== undefined && !alias) fail("NOT_FOUND", `Alias "${args.alias}" not found`);
    const environment = alias ? await ctx.db.get(alias.environmentId) : named;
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
    // Content permissions (lib/contentRules.ts): a token can follow a custom role's rules and
    // field access; it can't have permissions that role lacks, nor go beyond the creator's.
    const role = args.roleId ? await ctx.db.get(args.roleId) : null;
    if (args.roleId && (!role || role.projectId !== environment.projectId)) {
      fail("NOT_FOUND", "Role not found");
    }
    if (role) {
      if (role.system) fail("VALIDATION_FAILED", "A token can follow a custom role only");
      const beyond = args.permissions.filter(
        (permission) => !role.permissions.includes(permission),
      );
      if (beyond.length > 0) {
        fail("VALIDATION_FAILED", `${role.name} doesn't allow ${beyond.join(", ")}`);
      }
    }
    await assertNotBroader(ctx, {
      projectId: environment.projectId,
      userId: access.userId,
      permissions: args.permissions,
      restrictions: role ? roleRestrictions(role) : null,
      what: role ? "create this token" : "create a token without a role",
    });

    const token = generateSecret(TOKEN_PREFIX);
    const tokenId = await ctx.db.insert("apiTokens", {
      projectId: environment.projectId,
      environmentId: environment._id,
      name,
      prefix: token.slice(0, TOKEN_LOOKUP_LENGTH),
      hash: await hashToken(token),
      permissions: [...new Set(args.permissions)],
      stages: [...new Set(args.stages)],
      ...(args.expiresAt !== undefined ? { expiresAt: args.expiresAt } : {}),
      ...(role ? { roleId: role._id } : {}),
      ...(alias ? { alias: alias.name } : {}),
      createdBy: access.userId,
    });
    await audit(ctx, {
      projectId: environment.projectId,
      environmentId: environment._id,
      actorId: access.userId,
      action: "token.create",
      targetType: "apiToken",
      targetId: tokenId,
      details: {
        name,
        permissions: args.permissions,
        stages: args.stages,
        ...(role ? { role: role.name } : {}),
        ...(alias ? { alias: alias.name } : {}),
      },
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
    // CDN purges (lib/delivery.ts): the edge mustn't keep answering the revoked token.
    await enqueuePurge(ctx, token.environmentId, [cacheTag.token(tokenId)], "token.revoke");
    // Apps (lib/apps.ts): an app's token takes its users' session tokens with it.
    await onAppTokenRevoked(ctx, token);
    return null;
  },
});

/** Records that a token was used; called by the HTTP APIs after a successful request. */
export const touch = internalMutation({
  args: { tokenId: v.id("apiTokens") },
  returns: v.null(),
  handler: async (ctx, { tokenId }) => {
    const token = await ctx.db.get(tokenId);
    if (token && isLastUseStale(token)) {
      await ctx.db.patch(tokenId, { lastUsedAt: Date.now() });
    }
    return null;
  },
});
