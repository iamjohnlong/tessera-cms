import type { Value } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { activityFromAudit } from "./activity";
import type { AUDIT_ACTIONS } from "./auditActions";

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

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
  const auditId = await ctx.db.insert("auditLog", entry);
  // Activity feed: entry actions also show on the entry's, model's and project's timelines.
  await activityFromAudit(ctx, entry, { id: auditId });
}
