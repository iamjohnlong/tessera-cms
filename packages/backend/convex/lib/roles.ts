import { OWNER_ROLE, type Permission } from "@tessera-cms/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { requireAll, rolePermissions } from "./access";
import { assertNotBroader, roleRestrictions } from "./contentRules";
import { fail } from "./errors";
import { checkPublishStages, rolePublishStages } from "./stages";

export async function projectRoles(ctx: QueryCtx, projectId: Id<"projects">) {
  return await ctx.db
    .query("roles")
    .withIndex("by_project_key", (q) => q.eq("projectId", projectId))
    .take(500);
}

/** A role of `projectId` the caller may give: one whose permissions they all hold. */
export async function grantableRole(
  ctx: QueryCtx,
  access: { userId: string; permissions: readonly Permission[] },
  projectId: Id<"projects">,
  roleId: Id<"roles">,
): Promise<Doc<"roles">> {
  const role = await ctx.db.get(roleId);
  if (!role || role.projectId !== projectId) fail("NOT_FOUND", "Role not found");
  requireAll(access, rolePermissions(role), `give the ${role.name} role`);
  // Nor more stages to publish to than the caller has (lib/stages.ts).
  await checkPublishStages(ctx, {
    projectId,
    userId: access.userId,
    permissions: rolePermissions(role),
    publishStages: rolePublishStages(role),
  });
  // Nor broader content rules or field access than the caller's (lib/contentRules.ts).
  await assertNotBroader(ctx, {
    projectId,
    userId: access.userId,
    permissions: rolePermissions(role),
    restrictions: roleRestrictions(role),
    what: `give the ${role.name} role`,
  });
  return role;
}

/** Fails when `member` is the project's last owner and is about to stop being one. */
export async function keepAnOwner(ctx: QueryCtx, member: Doc<"projectMembers">) {
  const role = await ctx.db.get(member.roleId);
  if (role?.key !== OWNER_ROLE) return;
  const owners = await ctx.db
    .query("projectMembers")
    .withIndex("by_project_user", (q) => q.eq("projectId", member.projectId))
    .filter((q) => q.eq(q.field("roleId"), member.roleId))
    .take(2);
  if (owners.length < 2) {
    fail("CONFLICT", "A project needs an owner: make someone else an owner first");
  }
}
