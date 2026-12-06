import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { requireUserId } from "./auth";
import { fail } from "./errors";

export const PERMISSIONS = [
  "project:admin",
  "members:manage",
  "settings:write",
  "schema:write",
  "content:read",
  "content:create",
  "content:update",
  "content:delete",
  "content:publish",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const CONTENT_PERMISSIONS = PERMISSIONS.filter((permission) => permission.startsWith("content:"));

export const SYSTEM_ROLES: Record<string, { name: string; permissions: readonly Permission[] }> = {
  owner: { name: "Owner", permissions: PERMISSIONS },
  admin: { name: "Admin", permissions: PERMISSIONS },
  developer: {
    name: "Developer",
    permissions: PERMISSIONS.filter((p) => p !== "project:admin" && p !== "members:manage"),
  },
  editor: { name: "Editor", permissions: CONTENT_PERMISSIONS },
  contributor: {
    name: "Contributor",
    permissions: ["content:read", "content:create", "content:update"],
  },
  viewer: { name: "Viewer", permissions: ["content:read"] },
};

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
