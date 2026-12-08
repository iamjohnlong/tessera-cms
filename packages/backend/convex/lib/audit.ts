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
  // Versions, trash, duplicate, copy and templates (convex/versions.ts, trash.ts, entryCopies.ts)
  | "entry.restoreVersion"
  | "entry.restore"
  | "entry.purge"
  | "entry.duplicate"
  | "entry.copy"
  | "template.create"
  | "template.delete"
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
  // Brand kit (convex/brandKit.ts)
  | "brandKit.update"
  | "publicAccess.update"
  // Stages (convex/stages.ts)
  | "stage.create"
  | "stage.update"
  | "stage.reorder"
  | "stage.delete"
  // Scheduling and releases (convex/scheduling.ts, releases.ts)
  | "schedule.create"
  | "schedule.update"
  | "schedule.cancel"
  | "schedule.fail"
  | "release.create"
  | "release.update"
  | "release.delete"
  | "release.merge"
  | "release.schedule"
  | "release.run"
  | "release.item.remove"
  // Content freeze and find & replace (convex/freezes.ts, findReplace.ts)
  | "freeze.create"
  | "freeze.update"
  | "freeze.end"
  | "freeze.delete"
  | "freeze.override"
  | "freeze.bypass"
  | "content.replace"
  // Review workflows (convex/workflows.ts, lib/workflows.ts)
  | "workflow.create"
  | "workflow.update"
  | "workflow.delete"
  | "entry.transition";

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
