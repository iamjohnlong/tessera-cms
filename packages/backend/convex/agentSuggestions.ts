import { type FieldDef, isDeepEqual, type ModelDef, type SchemaSnapshot } from "@tessera-cms/core";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { PRESETS } from "./lib/agentPresets";
import { collectInRelease, isApprovable } from "./lib/agentRuns";
import {
  agentPresetV,
  severityV,
  suggestionKindV,
  suggestionProblemV,
  suggestionStatusV,
} from "./lib/agentsSchema";
import { audit } from "./lib/audit";
import { actorGuard, type ContentGuard } from "./lib/contentRules";
import { describeEntry, localeChain } from "./lib/entryView";
import { DRAFT, updateDraft } from "./lib/entryWrites";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";
import { locateInner, withInnerValues } from "./lib/itemPaths";
import { loadSnapshot } from "./lib/snapshot";
import { usernamesOf } from "./lib/users";

/**
 * Reviewing what content agents suggest (AI-03, AI-05; docs/AGENTS.md). Approving a suggestion
 * writes it to the entry's draft through `updateDraft` as the person approving, so validation,
 * content rules, freezes and workflow locks all apply; the audit log records the agent and run.
 * A suggestion whose value fails validation, or whose field changed since the agent read it,
 * can't be approved. Rejecting just records the decision.
 */

/** At most this many suggestions are approved in one call; bulk approval repeats the call. */
const APPROVE_BATCH = 40;
const REJECT_BATCH = 200;
const LIST_LIMIT = 300;

const suggestionV = v.object({
  _id: v.id("agentSuggestions"),
  _creationTime: v.number(),
  runId: v.id("agentRuns"),
  preset: agentPresetV,
  agentName: v.string(),
  entryId: v.id("entries"),
  modelId: v.string(),
  modelApiId: v.union(v.string(), v.null()),
  locale: v.string(),
  fieldId: v.optional(v.string()),
  fieldApiId: v.optional(v.string()),
  /**
   * A value inside the field's component items, by item id: where it is by id (`blocks[id=…]
   * .heading`), for people ("Blocks › Hero #2 › Heading", by the item's type and position),
   * and the inner field and its component, to show `before`/`after` with. `path` is absent when
   * the item is no longer in the draft.
   */
  target: v.optional(
    v.object({
      itemId: v.string(),
      fieldId: v.string(),
      fieldApiId: v.optional(v.string()),
      componentId: v.optional(v.string()),
      path: v.optional(v.string()),
      labels: v.array(v.string()),
    }),
  ),
  kind: suggestionKindV,
  severity: severityV,
  title: v.string(),
  reasoning: v.string(),
  before: v.optional(v.any()),
  after: v.optional(v.any()),
  brandWarnings: v.array(v.string()),
  problems: v.array(suggestionProblemV),
  status: suggestionStatusV,
  decidedByName: v.optional(v.union(v.string(), v.null())),
  decidedAt: v.optional(v.number()),
  error: v.optional(v.string()),
});

/** The rows the caller may see (content rules: unreadable entries and hidden fields are left out), shaped for the Studio. */
async function present(
  ctx: QueryCtx,
  environment: Doc<"environments">,
  userId: string,
  rows: Doc<"agentSuggestions">[],
) {
  const snapshot = await loadSnapshot(ctx, environment._id);
  const guard = await actorGuard(ctx, environment, userId, snapshot);
  const readable = new Map<string, boolean>();
  // The draft in a locale, read once, to find where item targets are now.
  const drafts = new Map<string, Record<string, unknown>>();
  const targetOf = async (row: Doc<"agentSuggestions">, model: ModelDef, field: FieldDef) => {
    if (!row.item) return undefined;
    const key = `${row.entryId}|${row.locale}`;
    let data = drafts.get(key);
    if (!data) {
      const entry = await ctx.db.get(row.entryId);
      const view =
        entry && (await describeEntry(ctx, { entry, snapshot, stage: DRAFT, chain: [row.locale] }));
      data = view?.data ?? {};
      drafts.set(key, data);
    }
    const found = locateInner(model, snapshot, data, "api", row.item);
    const inner =
      found?.inner ??
      snapshot.models
        .flatMap((candidate) => (candidate.kind === "component" ? candidate.fields : []))
        .find((candidate) => candidate.id === row.item?.fieldId);
    return {
      itemId: row.item.id,
      fieldId: row.item.fieldId,
      ...(inner ? { fieldApiId: inner.apiId } : {}),
      ...(found ? { componentId: found.item.component.id, path: found.path } : {}),
      labels: found?.labels ?? [field.displayName, inner?.displayName ?? row.title],
    };
  };
  const names = await usernamesOf(
    ctx,
    rows.flatMap((row) => (row.decidedBy ? [row.decidedBy] : [])),
  );
  const shown = [];
  for (const row of rows) {
    const model = snapshot.models.find((candidate) => candidate.id === row.modelId);
    const field = model?.fields.find((candidate) => candidate.id === row.fieldId);
    if (model && field && guard.fields(model.id)[field.apiId] === "hidden") continue;
    if (!(await mayRead(ctx, environment, snapshot, guard, row.entryId, readable))) continue;
    shown.push({
      _id: row._id,
      _creationTime: row._creationTime,
      runId: row.runId,
      preset: row.preset,
      agentName: PRESETS[row.preset].name,
      entryId: row.entryId,
      modelId: row.modelId,
      modelApiId: model?.apiId ?? null,
      locale: row.locale,
      ...(row.fieldId ? { fieldId: row.fieldId } : {}),
      ...(field ? { fieldApiId: field.apiId } : {}),
      ...(model && field && row.item ? { target: await targetOf(row, model, field) } : {}),
      kind: row.kind,
      severity: row.severity,
      title: row.title,
      reasoning: row.reasoning,
      ...(row.before !== undefined ? { before: row.before } : {}),
      ...(row.after !== undefined ? { after: row.after } : {}),
      brandWarnings: row.brandWarnings,
      problems: row.problems,
      status: row.status,
      ...(row.decidedBy ? { decidedByName: names.get(row.decidedBy) ?? null } : {}),
      ...(row.decidedAt ? { decidedAt: row.decidedAt } : {}),
      ...(row.error ? { error: row.error } : {}),
    });
  }
  return shown;
}

/** Whether the guard lets the caller read the entry's draft (cached per entry). */
async function mayRead(
  ctx: QueryCtx,
  environment: Doc<"environments">,
  snapshot: SchemaSnapshot,
  guard: ContentGuard,
  entryId: Id<"entries">,
  cache: Map<string, boolean>,
): Promise<boolean> {
  if (!guard.limitsRead) return true;
  const known = cache.get(entryId);
  if (known !== undefined) return known;
  const entry = await ctx.db.get(entryId);
  const described =
    entry &&
    (await describeEntry(ctx, {
      entry,
      snapshot,
      stage: DRAFT,
      chain: localeChain(environment, environment.defaultLocale),
    }));
  const allowed = Boolean(described && guard.view(described));
  cache.set(entryId, allowed);
  return allowed;
}

/** A run's suggestions: those waiting for a decision, or those decided. */
export const forRun = query({
  args: {
    runId: v.id("agentRuns"),
    status: v.union(v.literal("pending"), v.literal("decided")),
  },
  returns: v.object({ items: v.array(suggestionV), more: v.boolean() }),
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) return { items: [], more: false };
    const { userId } = await requirePermission(ctx, run.projectId, "content:read");
    const environment = await ctx.db.get(run.environmentId);
    if (!environment) return { items: [], more: false };
    const rows =
      args.status === "pending"
        ? await ctx.db
            .query("agentSuggestions")
            .withIndex("by_run_status", (q) => q.eq("runId", run._id).eq("status", "pending"))
            .take(LIST_LIMIT + 1)
        : (
            await ctx.db
              .query("agentSuggestions")
              .withIndex("by_run", (q) => q.eq("runId", run._id))
              .order("desc")
              .take(1000)
          )
            .filter((row) => row.status !== "pending")
            .slice(0, LIST_LIMIT + 1);
    return {
      items: await present(ctx, environment, userId, rows.slice(0, LIST_LIMIT)),
      more: rows.length > LIST_LIMIT,
    };
  },
});

/** An entry's suggestions waiting for a decision, from every agent. */
export const forEntry = query({
  args: { entryId: v.id("entries") },
  returns: v.array(suggestionV),
  handler: async (ctx, args) => {
    const entry = await ctx.db.get(args.entryId);
    if (!entry) return [];
    const environment = await ctx.db.get(entry.environmentId);
    if (!environment) return [];
    const { userId } = await requirePermission(ctx, environment.projectId, "content:read");
    const rows = await ctx.db
      .query("agentSuggestions")
      .withIndex("by_entry_status", (q) => q.eq("entryId", entry._id).eq("status", "pending"))
      .take(100);
    return await present(ctx, environment, userId, rows);
  },
});

/** Why a suggestion can't be approved as it is, or null when it can. */
function notApprovable(row: Doc<"agentSuggestions">): string | null {
  if (row.status !== "pending") return "It was already decided";
  if (row.after === undefined) return "It's a report without a fix: dismiss it once handled";
  const [problem] = row.problems;
  if (problem) return `The suggested value isn't valid: ${problem.message}`;
  return null;
}

/** What one approval call wrote: per entry and locale, the API values of the fields saved. */
interface Written {
  entryId: Id<"entries">;
  locale: string;
  data: Record<string, unknown>;
}

/**
 * Approves suggestions, one draft write per entry and locale. Suggestions that can't be
 * approved (invalid, changed since, refused by the write path) keep waiting with the reason in
 * `error`; the others are written and recorded. A value inside a component item is written into
 * the locale's own value of its field, found by item id, so `updateDraft` splits it as any
 * save: shared structure to "*", the locale's localized values to its document.
 */
async function approveRows(
  ctx: MutationCtx,
  userId: string,
  rows: Doc<"agentSuggestions">[],
): Promise<{
  approved: number;
  failed: { id: Id<"agentSuggestions">; message: string }[];
  written: Written[];
}> {
  const written: Written[] = [];
  const failed: { id: Id<"agentSuggestions">; message: string }[] = [];
  const holdBack = async (row: Doc<"agentSuggestions">, message: string) => {
    failed.push({ id: row._id, message });
    await ctx.db.patch(row._id, { error: message });
  };
  const groups = new Map<string, Doc<"agentSuggestions">[]>();
  for (const row of rows) {
    const reason = notApprovable(row);
    if (reason) {
      failed.push({ id: row._id, message: reason });
      continue;
    }
    const key = `${row.entryId}|${row.locale}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  let approved = 0;
  for (const group of groups.values()) {
    const [first] = group;
    if (!first) continue;
    const entry = await ctx.db.get(first.entryId);
    const environment = entry && (await ctx.db.get(entry.environmentId));
    if (!entry || !environment) {
      for (const row of group) await holdBack(row, "The entry no longer exists");
      continue;
    }
    const snapshot = await loadSnapshot(ctx, environment._id);
    const model = snapshot.models.find((candidate) => candidate.id === entry.modelId);
    const current = await describeEntry(ctx, {
      entry,
      snapshot,
      stage: DRAFT,
      chain: [first.locale],
    });
    const data: Record<string, unknown> = {};
    const writing: { row: Doc<"agentSuggestions">; apiId: string }[] = [];
    // What each row targets: a field, or a value inside one (`field/item/inner`).
    const taken: string[] = [];
    const inner = new Map<FieldDef, Map<string, Record<string, unknown>>>();
    for (const row of group) {
      const field = model?.fields.find((candidate) => candidate.id === row.fieldId);
      const key = row.item ? `${row.fieldId}/${row.item.id}/${row.item.fieldId}` : row.fieldId;
      const inside =
        model && row.item && locateInner(model, snapshot, current?.data ?? {}, "api", row.item);
      if (!field || !model) {
        await holdBack(row, "The field no longer exists");
      } else if (
        taken.some(
          (other) =>
            other === key || (row.item ? other === field.id : other.startsWith(`${field.id}/`)),
        )
      ) {
        await holdBack(
          row,
          "Another suggestion for this field is being approved: approve them one at a time",
        );
      } else if (row.item && !inside) {
        await holdBack(
          row,
          `The block in ${field.displayName} it's for was removed: run the agent again for a fresh suggestion`,
        );
      } else if (inside) {
        if (!isDeepEqual(inside.item.data[inside.inner.apiId] ?? null, row.before ?? null)) {
          await holdBack(
            row,
            `${inside.labels.join(" › ")} changed since the agent read it: run the agent again for a fresh suggestion`,
          );
          continue;
        }
        const values = inner.get(field) ?? new Map<string, Record<string, unknown>>();
        values.set(inside.item.id, { ...values.get(inside.item.id), [inside.inner.id]: row.after });
        inner.set(field, values);
        taken.push(key ?? field.id);
        writing.push({ row, apiId: field.apiId });
      } else if (!isDeepEqual(current?.data[field.apiId] ?? null, row.before ?? null)) {
        await holdBack(
          row,
          `${field.displayName} changed since the agent read it: run the agent again for a fresh suggestion`,
        );
      } else {
        data[field.apiId] = row.after;
        taken.push(field.id);
        writing.push({ row, apiId: field.apiId });
      }
    }
    for (const [field, values] of inner) {
      data[field.apiId] = withInnerValues(
        snapshot,
        "api",
        field,
        current?.data[field.apiId],
        values,
      );
    }
    if (writing.length === 0) continue;
    try {
      // The write path validates and enforces freezes, workflow locks and content rules.
      await updateDraft(ctx, { entry, environment, userId, locale: first.locale, data });
    } catch (error) {
      if (!(error instanceof ConvexError)) throw error;
      const message =
        typeof error.data === "object" && error.data !== null && "message" in error.data
          ? String(error.data.message)
          : "The draft couldn't be saved";
      for (const { row } of writing) await holdBack(row, message);
      continue;
    }
    written.push({ entryId: entry._id, locale: first.locale, data });
    const now = Date.now();
    for (const { row, apiId } of writing) {
      await ctx.db.patch(row._id, {
        status: "approved",
        decidedBy: userId,
        decidedAt: now,
        error: undefined,
      });
      await audit(ctx, {
        projectId: row.projectId,
        environmentId: row.environmentId,
        actorId: userId,
        action: "agent.approve",
        targetType: "entry",
        targetId: row.entryId,
        details: {
          agent: PRESETS[row.preset].name,
          runId: row.runId,
          field: apiId,
          locale: row.locale,
        },
      });
      approved += 1;
    }
    // AI-05: approved changes can be collected in a release instead of going live by hand.
    const agent = await ctx.db.get(first.agentId);
    if (agent?.collectInRelease) {
      const fresh = await ctx.db.get(entry._id);
      if (fresh) await collectInRelease(ctx, { agent, entry: fresh, userId });
    }
  }
  return { approved, failed, written };
}

const resultV = v.object({
  approved: v.number(),
  failed: v.array(v.object({ id: v.id("agentSuggestions"), message: v.string() })),
  /** The values saved, per entry and locale (API data): the open editor puts them in its form. */
  written: v.array(v.object({ entryId: v.id("entries"), locale: v.string(), data: v.any() })),
});

/** Approves suggestions (at most 40 at once), writing them to the drafts as the caller. */
export const approve = mutation({
  args: { suggestionIds: v.array(v.id("agentSuggestions")) },
  returns: resultV,
  handler: async (ctx, args) => {
    if (args.suggestionIds.length > APPROVE_BATCH) {
      fail("VALIDATION_FAILED", `Approve at most ${APPROVE_BATCH} suggestions at once`);
    }
    const rows: Doc<"agentSuggestions">[] = [];
    for (const id of new Set(args.suggestionIds)) {
      const row = await ctx.db.get(id);
      if (row) rows.push(row);
    }
    const projectIds = new Set(rows.map((row) => row.projectId));
    if (projectIds.size > 1)
      fail("VALIDATION_FAILED", "Approve suggestions of one project at a time");
    const [first] = rows;
    if (!first) return { approved: 0, failed: [], written: [] };
    const { userId } = await requirePermission(ctx, first.projectId, "content:update");
    return await approveRows(ctx, userId, rows);
  },
});

/**
 * Bulk approval of a run: the next suggestions that can be approved (valid, with a value, not
 * failed before). Call again while `remaining` is above zero.
 */
export const approveRun = mutation({
  args: { runId: v.id("agentRuns") },
  returns: v.object({ ...resultV.fields, remaining: v.number() }),
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (!run) fail("NOT_FOUND", "Run not found");
    const { userId } = await requirePermission(ctx, run.projectId, "content:update");
    const candidates = (
      await ctx.db
        .query("agentSuggestions")
        .withIndex("by_run_status", (q) => q.eq("runId", run._id).eq("status", "pending"))
        .take(1000)
    ).filter(isApprovable);
    const result = await approveRows(ctx, userId, candidates.slice(0, APPROVE_BATCH));
    return { ...result, remaining: Math.max(0, candidates.length - APPROVE_BATCH) };
  },
});

/** Rejects suggestions, or dismisses findings (at most 200 at once). */
export const reject = mutation({
  args: { suggestionIds: v.array(v.id("agentSuggestions")) },
  returns: v.number(),
  handler: async (ctx, args) => {
    if (args.suggestionIds.length > REJECT_BATCH) {
      fail("VALIDATION_FAILED", `Reject at most ${REJECT_BATCH} suggestions at once`);
    }
    const rows: Doc<"agentSuggestions">[] = [];
    for (const id of new Set(args.suggestionIds)) {
      const row = await ctx.db.get(id);
      if (row?.status === "pending") rows.push(row);
    }
    if (new Set(rows.map((row) => row.projectId)).size > 1) {
      fail("VALIDATION_FAILED", "Reject suggestions of one project at a time");
    }
    const [first] = rows;
    if (!first) return 0;
    const { userId } = await requirePermission(ctx, first.projectId, "content:update");
    let rejected = 0;
    const now = Date.now();
    for (const row of rows) {
      await ctx.db.patch(row._id, { status: "rejected", decidedBy: userId, decidedAt: now });
      await audit(ctx, {
        projectId: row.projectId,
        environmentId: row.environmentId,
        actorId: userId,
        action: "agent.reject",
        targetType: "entry",
        targetId: row.entryId,
        details: { agent: PRESETS[row.preset].name, runId: row.runId, title: row.title },
      });
      rejected += 1;
    }
    return rejected;
  },
});
