import { type Infer, v } from "convex/values";

/**
 * Review workflows (WF-01): the validators shared by schema.ts and convex/workflows.ts. Kept
 * apart from lib/workflows.ts so the schema doesn't import server code.
 */

/** One step of a workflow, in order. `id` is stable; `apiId` is what the APIs move entries by. */
export const workflowStepV = v.object({
  id: v.string(),
  /** Upper-case, like a stage's: `IN_REVIEW`. */
  apiId: v.string(),
  name: v.string(),
  /** A hex color for the step's pill. */
  color: v.string(),
  /** Role keys that may move entries into this step; empty with no tokens: anyone who may edit. */
  roleKeys: v.array(v.string()),
  /** API tokens that may move entries into this step. */
  tokenIds: v.array(v.id("apiTokens")),
  /** Whether entries in this step can be edited; when false their drafts are locked. */
  editable: v.boolean(),
  /** Where "Send back" moves an entry from this step (a reject). */
  returnToStepId: v.optional(v.string()),
  /** Moving an entry into this step publishes its draft to these stages, in the same transaction. */
  publishStages: v.array(v.string()),
  /** Content agents (docs/AGENTS.md) that run on an entry when it enters this step. */
  agentIds: v.optional(v.array(v.id("contentAgents"))),
  /**
   * Per-locale workflows (L10N-07): the step applies to these locales only; other locales skip
   * it. Absent: every locale.
   */
  locales: v.optional(v.array(v.string())),
});
export type WorkflowStep = Infer<typeof workflowStepV>;
