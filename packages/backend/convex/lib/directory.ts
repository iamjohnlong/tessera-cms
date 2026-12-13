import type { Value } from "convex/values";
import { components } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { rolePermissions } from "./access";
import { audit } from "./audit";
import { requireUserId } from "./auth";
import { fail } from "./errors";
import { revokeApiToken } from "./tokenAdmin";

/**
 * The instance directory shared by SSO, SCIM and the Organization page (docs/SSO.md):
 * instance-admin checks, the instance audit log, deactivation, and project access from SCIM
 * groups.
 */

/** How the audit logs name a SCIM token as the actor: `scim:<token id>`. */
export const SCIM_ACTOR = "scim:";

export type InstanceAuditAction =
  | "sso.update"
  | "sso.remove"
  | "sso.signIn"
  | "user.provision"
  | "user.update"
  | "user.deactivate"
  | "user.reactivate"
  | "user.delete"
  | "scimToken.create"
  | "scimToken.revoke"
  | "group.create"
  | "group.update"
  | "group.delete"
  // Studio theming (convex/branding.ts, docs/THEMING.md)
  | "branding.update"
  // The sign-up policy (convex/instance.ts, docs/AUTH.md)
  | "signups.update";

export async function instanceAudit(
  ctx: MutationCtx,
  entry: {
    actorId: string;
    action: InstanceAuditAction;
    targetType: string;
    targetId: string;
    details?: Value;
  },
): Promise<void> {
  await ctx.db.insert("instanceAuditLog", entry);
}

export async function instanceMember(ctx: QueryCtx, userId: string) {
  return await ctx.db
    .query("instanceMembers")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
}

/**
 * The caller, when they are an active instance owner (or admin, with `allowAdmin`).
 * Others get FORBIDDEN.
 */
export async function requireInstanceAdmin(
  ctx: QueryCtx,
  options: { allowAdmin: boolean },
): Promise<{ userId: string; role: "owner" | "admin" }> {
  const userId = await requireUserId(ctx);
  const member = await instanceMember(ctx, userId);
  const allowed =
    member !== null &&
    member.deactivatedAt === undefined &&
    (member.role === "owner" || (options.allowAdmin && member.role === "admin"));
  if (!allowed || member === null) {
    fail(
      "FORBIDDEN",
      options.allowAdmin
        ? "Only instance owners and admins can do this"
        : "Only instance owners can do this",
    );
  }
  return { userId, role: member.role === "owner" ? "owner" : "admin" };
}

/** Joins a user to the instance: the first member is the owner, later ones get `role`. */
export async function ensureInstanceMember(
  ctx: MutationCtx,
  userId: string,
  role: "admin" | "member",
): Promise<void> {
  if (await instanceMember(ctx, userId)) return;
  const anyMember = await ctx.db.query("instanceMembers").first();
  await ctx.db.insert("instanceMembers", { userId, role: anyMember ? role : "owner" });
}

/** Signs the user out everywhere: revokes every Convex Auth session. */
async function revokeSessions(ctx: MutationCtx, userId: string): Promise<number> {
  const sessions = await ctx.runQuery(components.auth.public.listSessions, { userId });
  if (sessions.length === 0) return 0;
  const revoked = await ctx.runMutation(components.auth.public.revokeSessions, {
    sessionIds: sessions.map((session) => session.sessionId),
  });
  return revoked.length;
}

/**
 * Deactivates a user: no sign-in (users.onSignIn refuses), every session revoked, every
 * project membership removed (each audited in its project). The user record, group
 * memberships and history stay, so audit attribution keeps working and reactivation can
 * restore SCIM-granted access, but not the API tokens and MCP grants revoked here. The last
 * active instance owner can't be deactivated.
 */
export async function deactivateUser(
  ctx: MutationCtx,
  userId: string,
  actorId: string,
  reason: string,
): Promise<void> {
  const member = await instanceMember(ctx, userId);
  if (member?.deactivatedAt !== undefined) return;
  if (member?.role === "owner") {
    const owners = await ctx.db
      .query("instanceMembers")
      .filter((q) =>
        q.and(q.eq(q.field("role"), "owner"), q.eq(q.field("deactivatedAt"), undefined)),
      )
      .take(2);
    if (owners.length < 2) {
      fail("CONFLICT", "The instance needs an active owner: make someone else an owner first");
    }
  }
  const now = Date.now();
  if (member) await ctx.db.patch(member._id, { deactivatedAt: now });
  else await ctx.db.insert("instanceMembers", { userId, role: "member", deactivatedAt: now });

  const memberships = await ctx.db
    .query("projectMembers")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  for (const membership of memberships) {
    await ctx.db.delete(membership._id);
    await audit(ctx, {
      projectId: membership.projectId,
      actorId,
      action: "member.remove",
      targetType: "user",
      targetId: userId,
      details: { reason },
    });
  }
  const managed = await ctx.db
    .query("scimMemberships")
    .withIndex("by_user_project", (q) => q.eq("userId", userId))
    .collect();
  for (const row of managed) await ctx.db.delete(row._id);
  const sessions = await revokeSessions(ctx, userId);
  const tokens = await revokeUserTokens(ctx, userId, actorId);
  const scimTokens = await revokeScimTokens(ctx, userId, actorId);
  await instanceAudit(ctx, {
    actorId,
    action: "user.deactivate",
    targetType: "user",
    targetId: userId,
    details: { reason, projects: memberships.length, sessions, tokens, scimTokens },
  });
}

/**
 * Revokes the SCIM tokens `userId` created. A token outliving its owner's deactivation could
 * reactivate them (`PATCH active=true`) and grant project roles through groups. Few rows: the
 * table holds one token per identity provider.
 */
async function revokeScimTokens(
  ctx: MutationCtx,
  userId: string,
  actorId: string,
): Promise<number> {
  const tokens = await ctx.db
    .query("scimTokens")
    .filter((q) => q.eq(q.field("createdBy"), userId))
    .collect();
  for (const token of tokens) {
    await ctx.db.delete(token._id);
    await instanceAudit(ctx, {
      actorId,
      action: "scimToken.revoke",
      targetType: "scimToken",
      targetId: token._id,
      details: { name: token.name, reason: "user.deactivate" },
    });
  }
  return tokens.length;
}

/**
 * Revokes every API token `userId` created (playground and preview tokens included) and every
 * MCP OAuth grant they approved, one `token.revoke` audit entry each so admins can see what
 * stopped working. Reactivating doesn't bring them back. Returns how many went.
 */
async function revokeUserTokens(
  ctx: MutationCtx,
  userId: string,
  actorId: string,
): Promise<number> {
  const created = await ctx.db
    .query("apiTokens")
    .withIndex("by_created_by", (q) => q.eq("createdBy", userId))
    .collect();
  const granted = await ctx.db
    .query("apiTokens")
    .withIndex("by_oauth_user", (q) => q.eq("oauth.userId", userId))
    .collect();
  const ids = new Set([...created, ...granted].map((token) => token._id));
  const admin = { kind: "user", userId: actorId, permissions: [] } as const;
  for (const id of ids) {
    // Revoking an app's token takes its session tokens with it, so re-read each one.
    const token = await ctx.db.get(id);
    if (token) await revokeApiToken(ctx, admin, token, "user.deactivate");
  }
  return ids.size;
}

/** Lets a deactivated user sign in again and restores the project roles their groups grant. */
export async function reactivateUser(
  ctx: MutationCtx,
  userId: string,
  actorId: string,
): Promise<void> {
  const member = await instanceMember(ctx, userId);
  if (!member || member.deactivatedAt === undefined) return;
  await ctx.db.patch(member._id, { deactivatedAt: undefined });
  await syncGroupAccess(ctx, userId, actorId);
  await instanceAudit(ctx, {
    actorId,
    action: "user.reactivate",
    targetType: "user",
    targetId: userId,
  });
}

/** `tessera:<projectSlug>:<roleKey>`: the group name convention that grants a project role. */
const GROUP_MAPPING = /^tessera:([a-z0-9](?:[a-z0-9-]*[a-z0-9])?):([A-Za-z0-9_-]+)$/;

/** The project and role a group name maps to, or null (other groups grant nothing). */
export function parseGroupMapping(displayName: string) {
  const match = GROUP_MAPPING.exec(displayName.trim());
  return match?.[1] && match[2] ? { projectSlug: match[1], roleKey: match[2] } : null;
}

/**
 * Brings the user's project roles in line with their mapped SCIM groups. In each project a
 * mapped group names, the user gets the role with the most permissions among their groups
 * (taking over a membership they already had). A membership SCIM granted goes when no group
 * grants it any more; memberships made in the Studio are never removed here.
 */
export async function syncGroupAccess(
  ctx: MutationCtx,
  userId: string,
  actorId: string,
): Promise<void> {
  const member = await instanceMember(ctx, userId);
  const active = member?.deactivatedAt === undefined;
  const groupRows = active
    ? await ctx.db
        .query("scimGroupMembers")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .collect()
    : [];
  const granted = new Map<Id<"projects">, Doc<"roles">>();
  for (const row of groupRows) {
    const group = await ctx.db.get(row.groupId);
    const mapping = group ? parseGroupMapping(group.displayName) : null;
    if (!mapping) continue;
    const project = await ctx.db
      .query("projects")
      .withIndex("by_slug", (q) => q.eq("slug", mapping.projectSlug))
      .unique();
    if (!project) continue;
    const role = await ctx.db
      .query("roles")
      .withIndex("by_project_key", (q) => q.eq("projectId", project._id).eq("key", mapping.roleKey))
      .unique();
    if (!role) continue;
    const best = granted.get(project._id);
    if (!best || rolePermissions(role).length > rolePermissions(best).length) {
      granted.set(project._id, role);
    }
  }

  const managed = await ctx.db
    .query("scimMemberships")
    .withIndex("by_user_project", (q) => q.eq("userId", userId))
    .collect();
  for (const row of managed) {
    if (granted.has(row.projectId)) continue;
    await ctx.db.delete(row._id);
    const membership = await ctx.db
      .query("projectMembers")
      .withIndex("by_project_user", (q) => q.eq("projectId", row.projectId).eq("userId", userId))
      .unique();
    if (!membership) continue;
    await ctx.db.delete(membership._id);
    await audit(ctx, {
      projectId: row.projectId,
      actorId,
      action: "member.remove",
      targetType: "user",
      targetId: userId,
      details: { source: "scim" },
    });
  }

  for (const [projectId, role] of granted) {
    const membership = await ctx.db
      .query("projectMembers")
      .withIndex("by_project_user", (q) => q.eq("projectId", projectId).eq("userId", userId))
      .unique();
    if (!membership) {
      await ctx.db.insert("projectMembers", { projectId, userId, roleId: role._id });
      await audit(ctx, {
        projectId,
        actorId,
        action: "member.join",
        targetType: "user",
        targetId: userId,
        details: { source: "scim", role: role.key },
      });
    } else if (membership.roleId !== role._id) {
      const previous = await ctx.db.get(membership.roleId);
      await ctx.db.patch(membership._id, { roleId: role._id });
      await audit(ctx, {
        projectId,
        actorId,
        action: "member.role",
        targetType: "user",
        targetId: userId,
        details: { source: "scim", from: previous?.key ?? null, to: role.key },
      });
    }
    if (!managed.some((row) => row.projectId === projectId)) {
      await ctx.db.insert("scimMemberships", { projectId, userId });
    }
  }
}
