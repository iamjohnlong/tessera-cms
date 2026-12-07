import type { Value } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export type AuditAction =
  | "project.create"
  | "member.join"
  | "member.role"
  | "member.remove"
  | "role.create"
  | "role.update"
  | "role.delete"
  | "invitation.create"
  | "invitation.revoke"
  | "locales.update"
  | "schema.apply"
  | "entry.create"
  | "entry.publish"
  | "entry.unpublish"
  | "entry.delete"
  | "token.create"
  | "token.revoke"
  | "previewUrl.create"
  | "previewUrl.update"
  | "previewUrl.remove"
  | "previewLink.create"
  | "previewLink.revoke"
  | "asset.create"
  | "asset.delete"
  | "webhook.create"
  | "webhook.update"
  | "webhook.delete"
  | "preset.create"
  | "preset.delete"
  | "glossary.update"
  | "publicAccess.update";

export async function audit(
  ctx: MutationCtx,
  entry: {
    projectId: Id<"projects">;
    environmentId?: Id<"environments">;
    actorId: string;
    action: AuditAction;
    targetType: string;
    targetId: string;
    details?: Value;
  },
): Promise<void> {
  await ctx.db.insert("auditLog", entry);
}
