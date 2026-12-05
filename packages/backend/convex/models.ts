import { schemaSnapshotV } from "@tessera/core";
import { v } from "convex/values";
import { query } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { fail } from "./lib/errors";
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
