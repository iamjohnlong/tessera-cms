import { PERMISSIONS, type Permission } from "@tessera/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { requireUserId } from "./auth";
import { fail } from "./errors";

/**
 * Fails unless the caller holds every one of `permissions`: nobody hands out, or takes away,
 * more than they have themselves.
 */
export function requireAll(access: Access, permissions: readonly string[], action: string): void {
  const missing = permissions.filter(
    (permission) => !access.permissions.some((held) => held === permission),
  );
  if (missing.length > 0) {
    fail("FORBIDDEN", `You can't ${action}: it needs ${missing.join(", ")}, which you don't have`);
  }
}

export type InstanceRole = Doc<"instanceMembers">["role"];

export async function getInstanceRole(
  ctx: QueryCtx | MutationCtx,
  userId: string,
): Promise<InstanceRole | null> {
  const member = await ctx.db
    .query("instanceMembers")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  return member?.role ?? null;
}

export interface Access {
  userId: string;
  /** All permissions the caller holds in the project. */
  permissions: readonly Permission[];
}

/**
 * Authorizes the caller for one project permission. Instance owners and admins pass every
 * check. Non-members get NOT_FOUND so private projects don't leak; members without the
 * permission get FORBIDDEN. A deleted project is NOT_FOUND for everyone, so nothing writes into
 * an environment while it is being purged.
 */
export async function requirePermission(
  ctx: QueryCtx | MutationCtx,
  projectId: Id<"projects">,
  permission: Permission,
): Promise<Access> {
  const userId = await requireUserId(ctx);
  if (!(await ctx.db.get(projectId))) fail("NOT_FOUND", "Project not found");
  const instanceRole = await getInstanceRole(ctx, userId);
  if (instanceRole === "owner" || instanceRole === "admin") {
    return { userId, permissions: PERMISSIONS };
  }
  const member = await ctx.db
    .query("projectMembers")
    .withIndex("by_project_user", (q) => q.eq("projectId", projectId).eq("userId", userId))
    .unique();
  if (!member) fail("NOT_FOUND", "Project not found");
  const role = await ctx.db.get(member.roleId);
  const permissions = (role?.permissions ?? []) as Permission[];
  if (!permissions.includes(permission)) {
    fail("FORBIDDEN", `Your role doesn't allow ${permission}`);
  }
  return { userId, permissions };
}
