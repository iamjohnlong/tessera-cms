import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { cloneBatch } from "./lib/environmentClone";

/**
 * Runs an environment clone (lib/environmentClone.ts) one batch per transaction, rescheduling
 * itself until it's done. A batch that fails marks the clone failed with the reason; what the
 * batch wrote stays and is skipped or overwritten when the clone is resumed.
 */
export const step = internalMutation({
  args: { cloneId: v.id("environmentClones") },
  returns: v.null(),
  handler: async (ctx, { cloneId }) => {
    const clone = await ctx.db.get(cloneId);
    if (clone?.status !== "running") return null;
    if (!(await ctx.db.get(clone.targetEnvironmentId))) return null;
    if (!(await ctx.db.get(clone.sourceEnvironmentId))) {
      await ctx.db.patch(cloneId, {
        status: "failed",
        error: "The source environment was deleted",
        updatedAt: Date.now(),
      });
      return null;
    }
    try {
      const patch = await cloneBatch(ctx, clone);
      await ctx.db.patch(cloneId, { ...patch, updatedAt: Date.now() });
      if (patch.status !== "done") {
        await ctx.scheduler.runAfter(0, internal.environmentClones.step, { cloneId });
      }
    } catch (error) {
      const data: unknown = error instanceof ConvexError ? error.data : null;
      await ctx.db.patch(cloneId, {
        status: "failed",
        error:
          typeof data === "object" && data !== null && "message" in data
            ? String(data.message)
            : error instanceof Error
              ? error.message
              : String(error),
        updatedAt: Date.now(),
      });
    }
    return null;
  },
});
