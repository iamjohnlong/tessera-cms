import { defineTable } from "convex/server";
import { type Infer, v } from "convex/values";

/**
 * Content agents (AI-03, AI-05; docs/AGENTS.md): the validators and tables shared by schema.ts
 * and the agent modules. Kept apart from the agent code so the schema doesn't import it.
 */

/** The built-in agents; each environment configures each at most once. */
export const AGENT_PRESETS = [
  "translator",
  "seo",
  "summarizer",
  "tagger",
  "linkChecker",
  "contentHealth",
] as const;
export type AgentPreset = (typeof AGENT_PRESETS)[number];

export const agentPresetV = v.union(
  v.literal("translator"),
  v.literal("seo"),
  v.literal("summarizer"),
  v.literal("tagger"),
  v.literal("linkChecker"),
  v.literal("contentHealth"),
);

/** When a scheduled agent runs, in UTC: every day, or one day of the week (0 = Sunday). */
export const agentScheduleV = v.object({
  frequency: v.union(v.literal("daily"), v.literal("weekly")),
  hour: v.number(),
  minute: v.number(),
  weekday: v.optional(v.number()),
});
export type AgentSchedule = Infer<typeof agentScheduleV>;

/** A field an agent writes or checks: stable ids, so renames don't break the configuration. */
export const agentFieldRefV = v.object({ modelId: v.string(), fieldId: v.string() });

/** What people configure about an agent in Settings → AI agents. */
export const agentSettingsV = v.object({
  enabled: v.boolean(),
  /** The models it works on; empty: every model it finds fields to work on in. */
  modelIds: v.array(v.string()),
  /** The fields it writes (or checks); none for a model: the fields it detects by name and type. */
  fields: v.array(agentFieldRefV),
  /** Extra instructions for the model, on top of the preset's and the brand kit's. */
  instructions: v.optional(v.string()),
  /** Translator: the locales it translates into. Others: the locales localized fields are written in (empty: the default locale). */
  targetLocales: v.array(v.string()),
  /** Suggest values only for empty fields. */
  onlyEmpty: v.boolean(),
  schedule: v.optional(agentScheduleV),
  /** Approved changes are collected in a release, so they go live through the release's review. */
  collectInRelease: v.boolean(),
  /** Content health: entries not updated for this many days are reported as stale. */
  staleAfterDays: v.optional(v.number()),
  /** Content health: also ask the model for readability rewrites of long text. */
  readability: v.optional(v.boolean()),
});
export type AgentSettings = Infer<typeof agentSettingsV>;

export const agentTriggerV = v.union(
  v.literal("manual"),
  v.literal("schedule"),
  v.literal("workflow"),
);

export const agentRunStatusV = v.union(
  v.literal("queued"),
  v.literal("running"),
  v.literal("done"),
  v.literal("failed"),
  v.literal("cancelled"),
);
export type AgentRunStatus = Infer<typeof agentRunStatusV>;

export const suggestionKindV = v.union(
  /** A proposed value for a field. */
  v.literal("change"),
  /** Something found (a broken link, missing alt text); `after` is its fix, when there is one. */
  v.literal("finding"),
);

export const suggestionStatusV = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("rejected"),
  /** A later run suggested something else for the same field. */
  v.literal("superseded"),
);
export type SuggestionStatus = Infer<typeof suggestionStatusV>;

export const severityV = v.union(v.literal("info"), v.literal("warning"), v.literal("error"));

/** A validation problem of a suggested value (lib/entryWrites.ts would refuse it). */
export const suggestionProblemV = v.object({
  path: v.string(),
  code: v.string(),
  message: v.string(),
});

/** A suggestion's value inside a component field: the item's id, the inner field's id. */
export const suggestionItemV = v.object({ id: v.string(), fieldId: v.string() });
export type SuggestionItem = Infer<typeof suggestionItemV>;

export const tokenUsageV = v.object({
  calls: v.number(),
  inputTokens: v.number(),
  outputTokens: v.number(),
});

export const agentTables = {
  /** An environment's configuration of one built-in agent. */
  contentAgents: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    preset: agentPresetV,
    ...agentSettingsV.fields,
    /** The open release approved changes are collected in, while there is one. */
    releaseId: v.optional(v.id("releases")),
    /** The scheduled run that's next, and when. */
    scheduleJobId: v.optional(v.id("_scheduled_functions")),
    nextRunAt: v.optional(v.number()),
    updatedBy: v.string(),
    updatedAt: v.number(),
  }).index("by_env_preset", ["environmentId", "preset"]),

  /** One run of an agent over up to 500 entries, processed in batches. */
  agentRuns: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    agentId: v.id("contentAgents"),
    preset: agentPresetV,
    trigger: agentTriggerV,
    /** Who started it; scheduled runs: who set the schedule; workflow runs: who moved the entry. */
    startedBy: v.string(),
    /** What it ran on, in words: "3 entries", "All Posts", "View “Drafts”", "Step “Review”". */
    scope: v.string(),
    status: agentRunStatusV,
    entryIds: v.array(v.id("entries")),
    processed: v.number(),
    suggestions: v.number(),
    findings: v.number(),
    usage: tokenUsageV,
    /** Entries that failed, and why (at most 100 kept). */
    errors: v.array(v.object({ entryId: v.optional(v.id("entries")), message: v.string() })),
    /** Why the whole run stopped. */
    error: v.optional(v.string()),
    jobId: v.optional(v.id("_scheduled_functions")),
    finishedAt: v.optional(v.number()),
  })
    .index("by_env", ["environmentId"])
    .index("by_agent", ["agentId"]),

  /**
   * What an agent proposes for one field of one entry in one locale (or reports about it), and
   * what a person decided. Nothing reaches the entry until someone approves it.
   */
  agentSuggestions: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    runId: v.id("agentRuns"),
    agentId: v.id("contentAgents"),
    preset: agentPresetV,
    entryId: v.id("entries"),
    modelId: v.string(),
    /** The locale it's written in; non-localized fields are the same in every locale. */
    locale: v.string(),
    /** The top-level field, by stable id; absent for findings about the whole entry. */
    fieldId: v.optional(v.string()),
    /**
     * A value inside the field's component items: the item's id and the inner field's stable
     * id (lib/itemPaths.ts). `before` and `after` are then that inner value.
     */
    item: v.optional(suggestionItemV),
    kind: suggestionKindV,
    severity: severityV,
    title: v.string(),
    reasoning: v.string(),
    /** The value (by apiId shapes) when the agent read it. */
    before: v.optional(v.any()),
    /** The proposed value; absent for findings without a fix. */
    after: v.optional(v.any()),
    /** Brand kit issues of the proposed value (AI-05). */
    brandWarnings: v.array(v.string()),
    /** Why the proposed value can't be saved; such suggestions can't be approved. */
    problems: v.array(suggestionProblemV),
    status: suggestionStatusV,
    decidedBy: v.optional(v.string()),
    decidedAt: v.optional(v.number()),
    /** Why approving it failed the last time someone tried. */
    error: v.optional(v.string()),
  })
    .index("by_run", ["runId"])
    .index("by_run_status", ["runId", "status"])
    .index("by_entry_status", ["entryId", "status"]),
};
