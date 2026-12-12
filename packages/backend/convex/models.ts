import { schemaSnapshotV } from "@tessera-cms/core";
import { v } from "convex/values";
import { requirePermission } from "./lib/access";
import { fail } from "./lib/errors";
import { query } from "./lib/functions";
import { loadSnapshot } from "./lib/snapshot";

export const getSnapshot = query({
  args: { environmentId: v.id("environments") },
  returns: v.object({ snapshot: schemaSnapshotV, schemaVersion: v.number() }),
  handler: async (ctx, { environmentId }) => {
    const environment = await ctx.db.get(environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    await requirePermission(ctx, environment.projectId, "content:read");
    return {
      snapshot: await loadSnapshot(ctx, environmentId),
      schemaVersion: environment.schemaVersion,
    };
  },
});
