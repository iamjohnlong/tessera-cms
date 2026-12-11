import type { OrderedQuery } from "convex/server";
import { type Infer, v } from "convex/values";
import type { DataModel, Doc } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { actorNames, entryLabeler, type Labeler } from "./lib/entryLabels";
import { fail } from "./lib/errors";
import { query } from "./lib/functions";

/**
 * The activity feed (COL-06, docs/COLLABORATION.md): readable timelines of an entry, a model or
 * an environment, newest first, from the `activity` table (lib/activity.ts). Entries the reader
 * may not read and rows on fields hidden from them are left out. Consecutive saves by one
 * person read "edited 12 times".
 */

/** The most rows one timeline returns. */
export const MAX_ACTIVITY = 200;

/** What a row is about, for its icon. */
const kindV = v.union(
  v.literal("create"),
  v.literal("edit"),
  v.literal("publish"),
  v.literal("unpublish"),
  v.literal("delete"),
  v.literal("restore"),
  v.literal("workflow"),
  v.literal("schedule"),
  v.literal("agent"),
  v.literal("comment"),
  v.literal("task"),
  v.literal("move"),
);

const itemV = v.object({
  id: v.id("activity"),
  action: v.string(),
  kind: kindV,
  /** What the actor did, as a phrase after their name: "published 3 locales". */
  summary: v.string(),
  /** The summary's parts, for a client that words it in another language (the Studio). */
  parts: v.record(v.string(), v.union(v.string(), v.number())),
  /** A comment's text or a task's title. */
  excerpt: v.union(v.string(), v.null()),
  actor: v.object({ id: v.string(), name: v.string() }),
  at: v.number(),
  count: v.number(),
  entry: v.union(
    v.object({
      id: v.id("entries"),
      modelApiId: v.string(),
      modelName: v.string(),
      title: v.union(v.string(), v.null()),
      deleted: v.boolean(),
    }),
    v.null(),
  ),
  taskId: v.union(v.id("tasks"), v.null()),
});

type Kind =
  | "create"
  | "edit"
  | "publish"
  | "unpublish"
  | "delete"
  | "restore"
  | "workflow"
  | "schedule"
  | "agent"
  | "comment"
  | "task"
  | "move";

const text = (value: unknown) => (typeof value === "string" ? value : "");
const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/**
 * The values `describe` puts into its English summary, by name. `locales` and `fields` come
 * ready to append (" (en, de)"); an empty string means the detail is absent.
 */
function summaryParts(
  row: Doc<"activity">,
  environment: Doc<"environments">,
  fieldName: (field: string) => string,
): Record<string, string | number> {
  const details: Record<string, unknown> = row.details ?? {};
  const order = environment.locales.map((locale) => locale.code);
  const locales = strings(details.locales).sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const fields = strings(details.fields).map(fieldName);
  return {
    count: row.count,
    stage:
      environment.stages.find((candidate) => candidate.apiId === details.stage)?.displayName ??
      text(details.stage),
    locales: locales.length > 0 ? ` (${locales.join(", ")})` : "",
    field: text(details.field) ? fieldName(text(details.field)) : "",
    fields: fields.length > 0 ? ` (${fields.join(", ")})` : "",
    variant: text(details.variant),
    from: text(details.from),
    to: text(details.to),
    /** Restores: "revision" (with `stage` and `revision`) or "snapshot"; older rows hold text. */
    version: text(details.version),
    revision: typeof details.revision === "number" ? details.revision : "",
    agent: text(details.agent),
    scheduled: text(details.action) || "publish",
    reply: details.reply === true ? "yes" : "no",
  };
}

/** A row in words: its icon and the phrase after the actor's name. */
function describe(
  row: Doc<"activity">,
  environment: Doc<"environments">,
  fieldName: (field: string) => string,
): { kind: Kind; summary: string; excerpt: string | null } {
  const details: Record<string, unknown> = row.details ?? {};
  const stage = (apiId: unknown) =>
    environment.stages.find((candidate) => candidate.apiId === apiId)?.displayName ?? text(apiId);
  const order = environment.locales.map((locale) => locale.code);
  const locales = strings(details.locales).sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const inLocales = locales.length > 0 ? ` (${locales.join(", ")})` : "";
  const on = text(details.field) ? ` on ${fieldName(text(details.field))}` : "";
  const scheduled = text(details.action) || "publish";
  switch (row.action) {
    case "entry.create":
      return { kind: "create", summary: "created the entry", excerpt: null };
    case "entry.edit":
      return {
        kind: "edit",
        summary: `edited the draft${row.count === 1 ? "" : ` ${row.count} times`}${inLocales}`,
        excerpt: null,
      };
    case "entry.publish":
      return {
        kind: "publish",
        summary: `published to ${stage(details.stage)}${inLocales}`,
        excerpt: null,
      };
    case "entry.unpublish":
      return {
        kind: "unpublish",
        summary: `unpublished from ${stage(details.stage)}${inLocales}`,
        excerpt: null,
      };
    // Variants (lib/variants.ts): `variant` is its name, or its segments' names.
    case "variant.publish":
      return {
        kind: "publish",
        summary: `published variant ${text(details.variant) || "a variant"} to ${stage(details.stage)}${inLocales}`,
        excerpt: null,
      };
    case "variant.unpublish":
      return {
        kind: "unpublish",
        summary: `unpublished variant ${text(details.variant) || "a variant"} from ${stage(details.stage)}`,
        excerpt: null,
      };
    case "variant.delete":
      return {
        kind: "delete",
        summary: `deleted variant ${text(details.variant) || "a variant"}`,
        excerpt: null,
      };
    case "entry.delete":
      return { kind: "delete", summary: "moved the entry to the trash", excerpt: null };
    case "entry.restore":
      return { kind: "restore", summary: "restored the entry from the trash", excerpt: null };
    case "entry.restoreVersion":
      return {
        kind: "restore",
        summary:
          details.version === "revision"
            ? `restored revision ${String(details.revision)} from ${stage(details.stage)}`
            : details.version === "snapshot"
              ? "restored a draft snapshot"
              : "restored an earlier version",
        excerpt: null,
      };
    case "entry.duplicate":
      return { kind: "create", summary: "created the entry as a duplicate", excerpt: null };
    case "entry.copy":
      return {
        kind: "create",
        summary: "copied the entry from another environment",
        excerpt: null,
      };
    case "entry.transition":
      return {
        kind: "workflow",
        summary: `moved the entry from ${text(details.from)} to ${text(details.to)}`,
        excerpt: text(details.comment) || null,
      };
    case "entry.move":
      return { kind: "move", summary: "moved the entry in the tree", excerpt: null };
    case "schedule.create":
      return { kind: "schedule", summary: `scheduled a ${scheduled}`, excerpt: null };
    case "schedule.update":
      return { kind: "schedule", summary: `rescheduled a ${scheduled}`, excerpt: null };
    case "schedule.cancel":
      return { kind: "schedule", summary: `cancelled a scheduled ${scheduled}`, excerpt: null };
    case "schedule.fail":
      return {
        kind: "schedule",
        summary: `'s scheduled ${scheduled} failed`,
        excerpt: text(details.message) || null,
      };
    case "agent.approve": {
      const fields = strings(details.fields).map(fieldName);
      return {
        kind: "agent",
        summary: `approved ${plural(row.count, "suggestion")} from ${text(details.agent) || "an agent"}${fields.length > 0 ? ` (${fields.join(", ")})` : ""}`,
        excerpt: null,
      };
    }
    // Agent changes made through the Studio's page agent or MCP (lib/agentChanges.ts).
    case "entry.agentEdit": {
      const fields = strings(details.fields).map(fieldName);
      return {
        kind: "agent",
        summary: `let an agent edit the draft${fields.length > 0 ? ` (${fields.join(", ")})` : ""}${inLocales}`,
        excerpt: null,
      };
    }
    case "entry.agentUndo": {
      const fields = strings(details.fields).map(fieldName);
      return {
        kind: "agent",
        summary: `undid an agent's change${fields.length > 0 ? ` (${fields.join(", ")})` : ""}${inLocales}`,
        excerpt: null,
      };
    }
    case "agent.reject":
      return {
        kind: "agent",
        summary: `rejected ${plural(row.count, "suggestion")} from ${text(details.agent) || "an agent"}`,
        excerpt: null,
      };
    case "comment.add":
      return {
        kind: "comment",
        summary: details.reply === true ? `replied to a thread${on}` : `commented${on}`,
        excerpt: text(details.excerpt) || null,
      };
    case "task.create":
      return { kind: "task", summary: `created a task${on}`, excerpt: text(details.title) || null };
    case "task.complete":
      return { kind: "task", summary: "completed a task", excerpt: text(details.title) || null };
    case "task.reopen":
      return { kind: "task", summary: "reopened a task", excerpt: text(details.title) || null };
    default:
      return { kind: "edit", summary: row.action, excerpt: null };
  }
}

const scopeV = v.union(
  v.object({ kind: v.literal("entry"), entryId: v.id("entries") }),
  v.object({ kind: v.literal("model"), modelApiId: v.string() }),
  v.object({ kind: v.literal("environment") }),
);

/**
 * A timeline: of one entry, one model's entries, or the whole environment (the project's
 * feed). `limit` (default 30, at most `MAX_ACTIVITY`) caps the rows looked at; `more` says
 * whether there are older ones. Needs `content:read`.
 */
export const list = query({
  args: {
    environmentId: v.id("environments"),
    scope: scopeV,
    limit: v.optional(v.number()),
  },
  returns: v.object({ items: v.array(itemV), more: v.boolean() }),
  handler: async (ctx, args) => {
    const environment = await ctx.db.get(args.environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    const { userId } = await requirePermission(ctx, environment.projectId, "content:read");
    const limit = Math.max(1, Math.min(args.limit ?? 30, MAX_ACTIVITY));
    const labeler = await entryLabeler(ctx, environment, userId);
    const rows = await timeline(ctx, environment, args.scope, labeler, limit + 1);
    const visible = rows.slice(0, limit);

    const names = await actorNames(
      ctx,
      visible.map((row) => row.actorId),
    );
    // Consecutive saves are already grouped as they're written (lib/activity.ts).
    const items: Infer<typeof itemV>[] = [];
    for (const row of visible) {
      const entry = row.entryId ? await labeler.entry(row.entryId, row.modelId) : null;
      const model = labeler.snapshot.models.find((candidate) => candidate.id === row.modelId);
      const fieldName = (apiId: string) =>
        model?.fields.find((field) => field.apiId === apiId)?.displayName ?? apiId;
      items.push({
        id: row._id,
        action: row.action,
        ...describe(row, environment, fieldName),
        parts: summaryParts(row, environment, fieldName),
        actor: { id: row.actorId, name: names.get(row.actorId) ?? "Someone" },
        at: row.at,
        count: row.count,
        entry,
        taskId: row.action.startsWith("task.")
          ? ctx.db.normalizeId("tasks", row.subjectId ?? "")
          : null,
      });
    }
    return { items, more: rows.length > limit };
  },
});

/**
 * Up to `want` rows of the scope the reader may see, newest first. Reads in pages and skips
 * hidden rows, looking at no more than 4× `want` rows in all.
 */
async function timeline(
  ctx: QueryCtx,
  environment: Doc<"environments">,
  scope: Infer<typeof scopeV>,
  labeler: Labeler,
  want: number,
): Promise<Doc<"activity">[]> {
  let source: OrderedQuery<DataModel["activity"]>;
  if (scope.kind === "entry") {
    const entry = await ctx.db.get(scope.entryId);
    if (!entry || entry.environmentId !== environment._id) fail("NOT_FOUND", "Entry not found");
    // An entry the reader can't read has no timeline for them.
    if (!(await labeler.entry(entry._id))) fail("NOT_FOUND", "Entry not found");
    source = ctx.db
      .query("activity")
      .withIndex("by_entry", (q) => q.eq("entryId", scope.entryId))
      .order("desc");
  } else if (scope.kind === "model") {
    const model = labeler.snapshot.models.find((m) => m.apiId === scope.modelApiId);
    if (!model) fail("NOT_FOUND", `No model "${scope.modelApiId}"`);
    source = ctx.db
      .query("activity")
      .withIndex("by_env_model", (q) =>
        q.eq("environmentId", environment._id).eq("modelId", model.id),
      )
      .order("desc");
  } else {
    source = ctx.db
      .query("activity")
      .withIndex("by_env", (q) => q.eq("environmentId", environment._id))
      .order("desc");
  }
  const kept: Doc<"activity">[] = [];
  let looked = 0;
  for await (const row of source) {
    looked += 1;
    if (looked > want * 4) break;
    if (
      labeler.hidden(
        row.modelId,
        typeof row.details?.field === "string" ? row.details.field : undefined,
      )
    ) {
      continue;
    }
    if (row.entryId && !(await labeler.entry(row.entryId, row.modelId))) continue;
    kept.push(row);
    if (kept.length >= want) break;
  }
  return kept;
}
