import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import { authenticateToken } from "./lib/apiTokens";
import { startClone } from "./lib/environmentClone";
import {
  diffEnvironments,
  findAlias,
  listAliases,
  promoteAlias,
  proposeFromEnvironment,
  resolveEnvironment,
  rollbackAlias,
} from "./lib/environments";
import { fail } from "./lib/errors";
import { TOKEN_ACTOR } from "./lib/webhooks";

/**
 * The management API's environment endpoints (lib/environmentsHttp.ts; docs/ENVIRONMENTS.md),
 * for `tessera env …`: list, clone, promote and roll back aliases, and diff schemas. A token
 * acts on its project; environments are named by apiId or alias. Errors are thrown as
 * ConvexErrors and answered with the status their code implies.
 */

/** The token's row, when it has `permission`. */
async function tokenWith(
  ctx: QueryCtx,
  secret: string,
  permission: string,
): Promise<Doc<"apiTokens">> {
  const token = await authenticateToken(ctx, secret);
  if (!token) fail("UNAUTHENTICATED", "Invalid or expired API token");
  if (!token.permissions.includes(permission)) {
    fail("FORBIDDEN", `This token can't do this: give it ${permission}`);
  }
  return token;
}

/**
 * Without `environments:manage`, a token's clones, promotions and rollbacks may touch only its
 * own environment: every environment named here (source, target, the alias's current and
 * previous environment) must be it.
 */
function assertEnvironmentScope(
  token: Doc<"apiTokens">,
  ...environmentIds: (Id<"environments"> | null | undefined)[]
): void {
  if (token.permissions.includes("environments:manage")) return;
  for (const id of environmentIds) {
    if (id && id !== token.environmentId) {
      fail(
        "FORBIDDEN",
        "This token can act only on its own environment: give it environments:manage",
      );
    }
  }
}

const cloneView = (clone: Doc<"environmentClones">) => ({
  id: clone._id,
  status: clone.status,
  phase: clone.phase,
  copied: clone.copied,
  ...(clone.error !== undefined ? { error: clone.error } : {}),
});

const aliasJson = (alias: {
  name: string;
  environment: string;
  previousEnvironment: string | null;
}) => ({
  alias: alias.name,
  environment: alias.environment,
  previousEnvironment: alias.previousEnvironment,
});

export const list = internalQuery({
  args: { token: v.string() },
  returns: v.any(),
  handler: async (ctx, args) => {
    const token = await tokenWith(ctx, args.token, "content:read");
    const [environments, aliases] = await Promise.all([
      ctx.db
        .query("environments")
        .withIndex("by_project_apiId", (q) => q.eq("projectId", token.projectId))
        .take(100),
      listAliases(ctx, token.projectId),
    ]);
    return {
      environments: environments.map((environment) => ({
        id: environment._id,
        apiId: environment.apiId,
        displayName: environment.displayName,
        isPrimary: environment.isPrimary,
        schemaVersion: environment.schemaVersion,
        aliases: aliases
          .filter((alias) => alias.environmentId === environment._id)
          .map((alias) => alias.name),
      })),
      aliases: aliases.map((alias) => ({
        name: alias.name,
        environment: alias.environment,
        previousEnvironment: alias.previousEnvironment,
        updatedAt: alias.updatedAt,
      })),
    };
  },
});

export const clone = internalMutation({
  args: {
    token: v.string(),
    from: v.string(),
    apiId: v.string(),
    displayName: v.optional(v.string()),
    includeContent: v.boolean(),
    includeVersions: v.boolean(),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    const token = await tokenWith(ctx, args.token, "settings:write");
    const source = await resolveEnvironment(ctx, token.projectId, args.from);
    assertEnvironmentScope(token, source._id);
    const { environmentId, cloneId } = await startClone(ctx, {
      source,
      apiId: args.apiId,
      displayName: args.displayName ?? args.apiId,
      includeContent: args.includeContent,
      includeVersions: args.includeVersions,
      includeFreezes: false,
      userId: `${TOKEN_ACTOR}${token._id}`,
    });
    const row = await ctx.db.get(cloneId);
    if (!row) fail("NOT_FOUND", "Clone not found");
    return { environment: { id: environmentId, apiId: args.apiId }, clone: cloneView(row) };
  },
});

export const cloneStatus = internalQuery({
  args: { token: v.string(), id: v.string() },
  returns: v.any(),
  handler: async (ctx, args) => {
    const token = await tokenWith(ctx, args.token, "content:read");
    const cloneId = ctx.db.normalizeId("environmentClones", args.id);
    const row = cloneId ? await ctx.db.get(cloneId) : null;
    if (!row || row.projectId !== token.projectId) fail("NOT_FOUND", "Clone not found");
    return { clone: cloneView(row) };
  },
});

export const promote = internalMutation({
  args: { token: v.string(), alias: v.string(), environment: v.string() },
  returns: v.any(),
  handler: async (ctx, args) => {
    const token = await tokenWith(ctx, args.token, "settings:write");
    const environment = await resolveEnvironment(ctx, token.projectId, args.environment);
    const existing = await findAlias(ctx, token.projectId, args.alias);
    assertEnvironmentScope(token, environment._id, existing?.environmentId);
    return aliasJson(
      await promoteAlias(ctx, {
        name: args.alias,
        environment,
        actorId: `${TOKEN_ACTOR}${token._id}`,
      }),
    );
  },
});

export const rollback = internalMutation({
  args: { token: v.string(), alias: v.string() },
  returns: v.any(),
  handler: async (ctx, args) => {
    const token = await tokenWith(ctx, args.token, "settings:write");
    const alias = await findAlias(ctx, token.projectId, args.alias);
    if (!alias) fail("NOT_FOUND", `Alias "${args.alias}" not found`);
    assertEnvironmentScope(token, alias.environmentId, alias.previousEnvironmentId);
    return aliasJson(await rollbackAlias(ctx, alias, `${TOKEN_ACTOR}${token._id}`));
  },
});

export const diff = internalQuery({
  args: { token: v.string(), from: v.string(), to: v.string() },
  returns: v.any(),
  handler: async (ctx, args) => {
    const token = await tokenWith(ctx, args.token, "content:read");
    const [from, to] = await Promise.all([
      resolveEnvironment(ctx, token.projectId, args.from),
      resolveEnvironment(ctx, token.projectId, args.to),
    ]);
    return await diffEnvironments(ctx, from, to);
  },
});

export const proposeDiff = internalMutation({
  args: { token: v.string(), from: v.string(), to: v.string(), title: v.optional(v.string()) },
  returns: v.any(),
  handler: async (ctx, args) => {
    const token = await tokenWith(ctx, args.token, "schema:write");
    const [from, to] = await Promise.all([
      resolveEnvironment(ctx, token.projectId, args.from),
      resolveEnvironment(ctx, token.projectId, args.to),
    ]);
    const { changesetId, diff } = await proposeFromEnvironment(ctx, {
      from,
      to,
      userId: `${TOKEN_ACTOR}${token._id}`,
      ...(args.title !== undefined ? { title: args.title } : {}),
    });
    return {
      changesetId,
      environment: to.apiId,
      ops: diff.ops.length,
      destructive: diff.destructive,
    };
  },
});
