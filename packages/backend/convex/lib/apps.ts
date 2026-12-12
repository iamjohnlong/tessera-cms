import { APP_SCOPE_INFO, type AppScope } from "@tessera-cms/app-sdk/manifest";
import type { Permission } from "@tessera-cms/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { generateSecret, hashToken, TOKEN_LOOKUP_LENGTH, TOKEN_PREFIX } from "./apiTokens";
import { restrictingRoleId } from "./contentRules";
import { cacheTag, enqueuePurge } from "./delivery";

/**
 * Apps (EXT-01, convex/apps.ts, docs/APPS.md): what an installation's tokens may do. An app gets
 * the scopes it asked for that the installer holds; each person using it gets the scopes they
 * hold too, so an app never does more than both its installation and its user may.
 */

/** How long a session token (an app's API access while someone uses it) lasts. */
export const APP_SESSION_TTL_MS = 60 * 60 * 1000;

/**
 * The Content API permission each scope gives a token. Reading assets needs content:read there;
 * the schema endpoint takes any token, so `schema:read` adds nothing.
 */
const TOKEN_PERMISSION: Record<AppScope, Permission | null> = {
  "content:read": "content:read",
  "content:create": "content:create",
  "content:update": "content:update",
  "content:delete": "content:delete",
  "content:publish": "content:publish",
  "assets:read": "content:read",
  "schema:read": null,
};

/** The scopes of `scopes` that someone holding `held` may grant (or use). */
export const grantedScopes = (scopes: readonly AppScope[], held: readonly string[]): AppScope[] =>
  scopes.filter((scope) => held.includes(APP_SCOPE_INFO[scope].permission));

/** The token permissions `scopes` give. */
export const tokenPermissions = (scopes: readonly AppScope[]): Permission[] => [
  ...new Set(scopes.flatMap((scope) => TOKEN_PERMISSION[scope] ?? [])),
];

/** Inserts a token of an installation: its own, or a session's (expiring). */
export async function insertAppToken(
  ctx: MutationCtx,
  fields: {
    installation: Doc<"appInstallations">;
    environment: Doc<"environments">;
    name: string;
    permissions: readonly string[];
    userId: string;
    session?: { expiresAt: number };
  },
): Promise<{ tokenId: Id<"apiTokens">; token: string }> {
  const { installation, environment } = fields;
  const token = generateSecret(TOKEN_PREFIX);
  // Content permissions: a restricted member's app reads what they can (lib/contentRules.ts).
  const roleId = await restrictingRoleId(ctx, environment.projectId, fields.userId);
  const tokenId = await ctx.db.insert("apiTokens", {
    projectId: environment.projectId,
    environmentId: environment._id,
    name: fields.name,
    prefix: token.slice(0, TOKEN_LOOKUP_LENGTH),
    hash: await hashToken(token),
    permissions: [...fields.permissions],
    stages: environment.stages.map((stage) => stage.apiId),
    createdBy: fields.userId,
    appInstallationId: installation._id,
    ...(fields.session ? { kind: "appSession" as const, expiresAt: fields.session.expiresAt } : {}),
    ...(roleId ? { roleId } : {}),
  });
  return { tokenId, token };
}

/**
 * Deletes an installation's tokens: its session tokens, and with `all` its own token too. The
 * edge mustn't keep answering them (lib/delivery.ts).
 */
export async function deleteAppTokens(
  ctx: MutationCtx,
  installationId: Id<"appInstallations">,
  which: "sessions" | "all",
  reason: string,
): Promise<number> {
  const tokens = await ctx.db
    .query("apiTokens")
    .withIndex("by_app_installation", (q) => q.eq("appInstallationId", installationId))
    .collect();
  let deleted = 0;
  for (const token of tokens) {
    if (which === "sessions" && token.kind !== "appSession") continue;
    await ctx.db.delete(token._id);
    await enqueuePurge(ctx, token.environmentId, [cacheTag.token(token._id)], reason);
    deleted++;
  }
  return deleted;
}

/** The installation's own token, or null once revoked. */
export async function installationToken(
  ctx: QueryCtx,
  installation: Doc<"appInstallations">,
): Promise<Doc<"apiTokens"> | null> {
  const token = installation.tokenId ? await ctx.db.get(installation.tokenId) : null;
  return token?.appInstallationId === installation._id ? token : null;
}

/**
 * Called when an installation's own token is revoked from the API tokens list: its sessions go
 * with it, and the installation forgets it (Settings → Apps offers a new one).
 */
export async function onAppTokenRevoked(ctx: MutationCtx, token: Doc<"apiTokens">): Promise<void> {
  if (!token.appInstallationId || token.kind !== undefined) return;
  await deleteAppTokens(ctx, token.appInstallationId, "sessions", "token.revoke");
  const installation = await ctx.db.get(token.appInstallationId);
  if (installation?.tokenId === token._id) {
    await ctx.db.patch(installation._id, { tokenId: undefined, updatedAt: Date.now() });
  }
}
