import { defineTable } from "convex/server";
import { type Infer, v } from "convex/values";

/**
 * Tasks (COL-04), the activity feed (COL-06) and dashboard preferences (ED-13); docs in
 * docs/COLLABORATION.md and docs/DASHBOARD.md. `schema.ts` spreads them in.
 */

export const taskStatusV = v.union(v.literal("open"), v.literal("done"));
export type TaskStatus = Infer<typeof taskStatusV>;

/** Which due-date notification a task's assignees got last (lib/tasks.ts `notifyDue`). */
export const dueNoticeV = v.union(v.literal("none"), v.literal("dueSoon"), v.literal("overdue"));

export const collaborationTables = {
  /**
   * A to-do in a project's environment, optionally about an entry (and one of its fields, in a
   * locale). `dueNotice` records which due-date notification went out, so each goes once.
   */
  tasks: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    entryId: v.optional(v.id("entries")),
    /** The entry's model, for per-model lists and permission checks. */
    modelId: v.optional(v.string()),
    /** A top-level field of the entry, by apiId. */
    field: v.optional(v.string()),
    locale: v.optional(v.string()),
    /** The comment thread it was made from ("Turn into task"). */
    commentId: v.optional(v.id("comments")),
    title: v.string(),
    /** Plain text; `@username` mentions notify project members. */
    description: v.string(),
    assigneeIds: v.array(v.string()),
    dueAt: v.optional(v.number()),
    status: taskStatusV,
    createdBy: v.string(),
    updatedAt: v.number(),
    completedBy: v.optional(v.string()),
    completedAt: v.optional(v.number()),
    dueNotice: dueNoticeV,
  })
    .index("by_env_status_due", ["environmentId", "status", "dueAt"])
    .index("by_entry", ["entryId", "status"])
    .index("by_notice", ["status", "dueNotice", "dueAt"]),

  /** One row per (task, assignee): "My tasks" without scanning every task. Mirrors the task. */
  taskAssignees: defineTable({
    taskId: v.id("tasks"),
    userId: v.string(),
    environmentId: v.id("environments"),
    status: taskStatusV,
    dueAt: v.optional(v.number()),
  })
    .index("by_user_env_status_due", ["userId", "environmentId", "status", "dueAt"])
    .index("by_task", ["taskId"]),

  /**
   * The activity feed: what people did to content, for per-entry, per-model and per-environment
   * timelines. Fed by `audit()` for entry actions (lib/audit.ts), by draft saves, comments and
   * tasks (lib/activity.ts). Consecutive saves (and agent approvals) of one person on one entry
   * share a row: `count` says how many, `at` is the latest.
   */
  activity: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    entryId: v.optional(v.id("entries")),
    modelId: v.optional(v.string()),
    actorId: v.string(),
    /** An audit action (`entry.publish`), or `entry.edit`, `comment.add`, `task.*`. */
    action: v.string(),
    details: v.optional(v.record(v.string(), v.any())),
    count: v.number(),
    at: v.number(),
    /** The comment or task the row is about, so it goes when they're deleted. */
    subjectId: v.optional(v.string()),
  })
    .index("by_entry", ["entryId", "at"])
    .index("by_env_model", ["environmentId", "modelId", "at"])
    .index("by_env", ["environmentId", "at"])
    .index("by_subject", ["subjectId"]),

  /**
   * The sources already in `activity` (an audit row, a comment, a publish), each once: live
   * hooks and the backfill (convex/activityBackfill.ts) both check here, so nothing doubles.
   */
  activitySources: defineTable({ key: v.string() }).index("by_key", ["key"]),

  /** A member's dashboard: the widgets they hid. */
  dashboardPreferences: defineTable({
    userId: v.string(),
    projectId: v.id("projects"),
    hidden: v.array(v.string()),
  }).index("by_user_project", ["userId", "projectId"]),
};
