import type { ModelDef } from "@tessera-cms/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { audit } from "./audit";

/**
 * Agent changes (AI-10, docs/AI.md): draft saves an agent made, through the Studio's page agent
 * (the Copilot, or a browser agent over WebMCP) or the MCP server. Each agent save gets a draft
 * history row of its own (`draftHistory.source: "agent"`), with the fields' values from before
 * the agent's first change, so it can be undone field by field (convex/agentChanges.ts). The
 * save is audited as `entry.agentEdit`, which the activity feed shows.
 */

/** Agent saves within this long of the same person's last agent row (same locale) join it. */
export const AGENT_ROW_WINDOW_MS = 5 * 60 * 1000;

/**
 * Records an agent's save in `locale`: `fields` (apiIds) the agent changed, `before` their API
 * values from before the save, `stored` the whole draft after it (as `draftHistory.data`).
 */
export async function recordAgentDraft(
  ctx: MutationCtx,
  args: {
    entry: Doc<"entries">;
    model: ModelDef;
    locale: string;
    fields: readonly string[];
    before: Record<string, unknown>;
    stored: Record<string, unknown>;
    userId: string;
    now: number;
  },
): Promise<Id<"draftHistory">> {
  const ids = args.fields.flatMap((apiId) => {
    const field = args.model.fields.find((candidate) => candidate.apiId === apiId);
    return field ? [[apiId, field.id] as const] : [];
  });
  const latest = await ctx.db
    .query("draftHistory")
    .withIndex("by_entry_author", (q) =>
      q.eq("entryId", args.entry._id).eq("createdBy", args.userId),
    )
    .order("desc")
    .first();
  // Values before the agent's first change of each field: an earlier save of the row keeps its own.
  const joins =
    latest?.source === "agent" &&
    latest.undoneAt === undefined &&
    latest.locale === args.locale &&
    args.now - latest._creationTime < AGENT_ROW_WINDOW_MS;
  const previous: Record<string, unknown> = joins ? { ...(latest.previous ?? {}) } : {};
  for (const [apiId, fieldId] of ids) {
    if (!(fieldId in previous)) previous[fieldId] = args.before[apiId] ?? null;
  }
  let rowId: Id<"draftHistory">;
  if (joins && latest) {
    await ctx.db.patch(latest._id, { data: args.stored, previous, updatedAt: args.now });
    rowId = latest._id;
  } else {
    rowId = await ctx.db.insert("draftHistory", {
      entryId: args.entry._id,
      locale: args.locale,
      data: args.stored,
      createdBy: args.userId,
      updatedAt: args.now,
      source: "agent",
      previous,
    });
  }
  await audit(ctx, {
    projectId: args.entry.projectId,
    environmentId: args.entry.environmentId,
    actorId: args.userId,
    action: "entry.agentEdit",
    targetType: "entry",
    targetId: args.entry._id,
    details: { locales: [args.locale], fields: ids.map(([apiId]) => apiId), change: rowId },
  });
  return rowId;
}
