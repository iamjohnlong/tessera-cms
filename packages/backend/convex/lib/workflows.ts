import { isDeepEqual } from "@tessera-cms/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { rolePermissions } from "./access";
import { NEUTRAL_LOCALE } from "./entryStore";
import { fail } from "./errors";
import { roleKeysOf } from "./freezes";
import { TOKEN_ACTOR } from "./webhooks";
import type { WorkflowStep } from "./workflowsSchema";

/**
 * Review workflows (WF-01). A workflow applies to some models of an environment and has ordered
 * steps; every entry of those models is in one step (`entries.workflowStepId`, the first step
 * when absent or no longer in the workflow). Steps say who may move entries into them, whether
 * drafts are editable there, and which stages moving in publishes to.
 *
 * The write path (lib/entryWrites.ts) calls three hooks from here: `assertEditable` and
 * `assertSharedEditable` in updateDraft (a locked step refuses edits) and `assertPublishAllowed`
 * in publishEntry (under a workflow, publishing happens through steps, except for override
 * roles). Moving entries is in lib/workflowMoves.ts.
 *
 * Locales (L10N-07, docs/WORKFLOWS.md): a workflow may govern only some locales (`locales`);
 * the others are edited and published as if there were no workflow. With `perLocale`, each
 * locale of an entry has its own step (`entryLocaleSteps`; absent: the entry's shared step,
 * else the locale's first step), so German can be in review while English is published, and
 * steps may apply to some locales only (`step.locales`). Values shared by every locale (the
 * "*" document) belong to each governed locale's content: changing them is refused while any
 * governed locale is in a locked step.
 */

/** A workflow's locale settings, as far as these helpers read them. */
type LocaleScope = Pick<Doc<"workflows">, "locales" | "perLocale">;

/** Whether the workflow governs `locale`. */
export const governsLocale = (workflow: LocaleScope, locale: string): boolean =>
  !workflow.locales || workflow.locales.includes(locale);

/** The steps `locale` goes through: per-locale workflows skip steps meant for other locales. */
export function stepsFor(workflow: Doc<"workflows">, locale: string | null): WorkflowStep[] {
  if (!workflow.perLocale || locale === null) return workflow.steps;
  return workflow.steps.filter((step) => !step.locales || step.locales.includes(locale));
}

/** The locales of the environment the workflow governs. */
export const governedLocales = (workflow: LocaleScope, environment: Doc<"environments">) =>
  environment.locales.map((locale) => locale.code).filter((code) => governsLocale(workflow, code));

/** The workflow `modelId` is in, if any. */
export async function workflowOfModel(
  ctx: QueryCtx | MutationCtx,
  environmentId: Id<"environments">,
  modelId: string,
): Promise<Doc<"workflows"> | null> {
  const workflows = await ctx.db
    .query("workflows")
    .withIndex("by_env", (q) => q.eq("environmentId", environmentId))
    .collect();
  return workflows.find((workflow) => workflow.modelIds.includes(modelId)) ?? null;
}

/**
 * The step `entry` is in: its recorded step, or the first one. Per-locale workflows pass the
 * locale and its own recorded step (`entryLocaleSteps`), which wins over the shared one.
 */
export function currentStep(
  workflow: Doc<"workflows">,
  entry: Pick<Doc<"entries">, "workflowStepId">,
  locale: string | null = null,
  localeStepId?: string,
): WorkflowStep {
  const steps = stepsFor(workflow, locale);
  const step =
    steps.find((candidate) => candidate.id === localeStepId) ??
    steps.find((candidate) => candidate.id === entry.workflowStepId) ??
    steps[0];
  if (!step) fail("NOT_FOUND", `The workflow "${workflow.name}" has no steps`);
  return step;
}

/** The per-locale steps recorded for an entry, by locale. */
export async function localeStepsOf(
  ctx: QueryCtx | MutationCtx,
  entryId: Id<"entries">,
): Promise<Doc<"entryLocaleSteps">[]> {
  return await ctx.db
    .query("entryLocaleSteps")
    .withIndex("by_entry_locale", (q) => q.eq("entryId", entryId))
    .collect();
}

/**
 * The step `entry` is in for `locale`: per-locale workflows read the locale's own step, others
 * the entry's shared one.
 */
export async function entryStep(
  ctx: QueryCtx | MutationCtx,
  workflow: Doc<"workflows">,
  entry: Doc<"entries">,
  locale: string | null,
): Promise<WorkflowStep> {
  if (!workflow.perLocale || locale === null) return currentStep(workflow, entry);
  const row = await ctx.db
    .query("entryLocaleSteps")
    .withIndex("by_entry_locale", (q) => q.eq("entryId", entry._id).eq("locale", locale))
    .unique();
  return currentStep(workflow, entry, locale, row?.stepId);
}

/** The step after `step` (for `locale`, in per-locale workflows), if any. */
export function nextStep(
  workflow: Doc<"workflows">,
  step: WorkflowStep,
  locale: string | null = null,
): WorkflowStep | undefined {
  const steps = stepsFor(workflow, locale);
  return steps[steps.findIndex((candidate) => candidate.id === step.id) + 1];
}

/** Who acts in a workflow: a member's role keys, or an API token. */
export interface WorkflowActor {
  roleKeys: string[];
  tokenId: string | null;
}

/** `actorId` (a member, or `token:<id>`) as a workflow actor. */
export async function workflowActor(
  ctx: QueryCtx | MutationCtx,
  projectId: Id<"projects">,
  actorId: string,
): Promise<WorkflowActor> {
  if (actorId.startsWith(TOKEN_ACTOR)) {
    return { roleKeys: [], tokenId: actorId.slice(TOKEN_ACTOR.length) };
  }
  return { roleKeys: await roleKeysOf(ctx, projectId, actorId), tokenId: null };
}

/** Whether the actor may move entries to any step, and publish outside the workflow. */
export function isOverride(workflow: Doc<"workflows">, actor: WorkflowActor): boolean {
  return (
    actor.tokenId === null && workflow.overrideRoleKeys.some((key) => actor.roleKeys.includes(key))
  );
}

/**
 * Whether the actor may move entries into `step`: a step without roles or tokens is open to
 * everyone who may edit content (checked separately).
 */
export function mayEnter(step: WorkflowStep, actor: WorkflowActor): boolean {
  if (step.roleKeys.length === 0 && step.tokenIds.length === 0) return true;
  if (actor.tokenId !== null) return step.tokenIds.some((id) => id === actor.tokenId);
  return step.roleKeys.some((key) => actor.roleKeys.includes(key));
}

/** The moves the actor may make from `from`: on to the next step, back to its return step, or (override) anywhere. */
export function allowedTargets(
  workflow: Doc<"workflows">,
  from: WorkflowStep,
  actor: WorkflowActor,
  locale: string | null = null,
): { step: WorkflowStep; kind: "next" | "return" | "override" }[] {
  const steps = stepsFor(workflow, locale);
  const next = nextStep(workflow, from, locale);
  const back = steps.find((step) => step.id === from.returnToStepId);
  const moves: { step: WorkflowStep; kind: "next" | "return" | "override" }[] = [];
  if (next && mayEnter(next, actor)) moves.push({ step: next, kind: "next" });
  // Whoever may approve (move on) may also reject.
  if (back && back.id !== from.id && (mayEnter(back, actor) || (next && mayEnter(next, actor)))) {
    moves.push({ step: back, kind: "return" });
  }
  if (isOverride(workflow, actor)) {
    for (const step of steps) {
      if (step.id !== from.id && !moves.some((move) => move.step.id === step.id)) {
        moves.push({ step, kind: "override" });
      }
    }
  }
  return moves;
}

/** WORKFLOW_LOCKED for an entry in `step`, which can't be edited. */
function failLocked(
  workflow: Doc<"workflows">,
  step: WorkflowStep,
  locale: string | null,
  shared: boolean,
): never {
  const where = locale && workflow.perLocale ? ` in ${locale}` : "";
  fail(
    "WORKFLOW_LOCKED",
    shared
      ? `The values every locale shares can't change while the entry is in "${step.name}"${where} (${workflow.name}); move it back to a step that allows editing`
      : `This entry is in "${step.name}"${where} (${workflow.name}), where it can't be edited; move it back to a step that allows editing`,
    {
      workflowId: workflow._id,
      step: { apiId: step.apiId, name: step.name },
      ...(locale && workflow.perLocale ? { locale } : {}),
    },
  );
}

/**
 * Write-path hook (updateDraft, co-editing): fails with WORKFLOW_LOCKED when the entry is in a
 * step whose drafts can't be edited, for `locale` (in per-locale workflows; locales the workflow
 * doesn't govern are never locked). Without a locale, or `"*"`, the shared values are edited:
 * see `assertSharedEditable`. Nobody edits there, override roles included: they move it back
 * first.
 */
export async function assertEditable(
  ctx: QueryCtx | MutationCtx,
  args: { entry: Doc<"entries">; environment: Doc<"environments">; locale?: string | undefined },
): Promise<void> {
  const workflow = await workflowOfModel(ctx, args.environment._id, args.entry.modelId);
  if (!workflow) return;
  const locale = args.locale === undefined || args.locale === NEUTRAL_LOCALE ? null : args.locale;
  if (locale === null) {
    await assertSharedUnlocked(ctx, workflow, args.entry, args.environment);
    return;
  }
  if (!governsLocale(workflow, locale)) return;
  const step = await entryStep(ctx, workflow, args.entry, locale);
  if (!step.editable) failLocked(workflow, step, locale, false);
}

/** Fails when any governed locale of the entry is in a locked step (shared values are theirs). */
async function assertSharedUnlocked(
  ctx: QueryCtx | MutationCtx,
  workflow: Doc<"workflows">,
  entry: Doc<"entries">,
  environment: Doc<"environments">,
): Promise<void> {
  const locales = governedLocales(workflow, environment);
  if (locales.length === 0) return;
  if (!workflow.perLocale) {
    const step = currentStep(workflow, entry);
    if (!step.editable) failLocked(workflow, step, null, true);
    return;
  }
  const rows = await localeStepsOf(ctx, entry._id);
  for (const locale of locales) {
    const own = rows.find((row) => row.locale === locale)?.stepId;
    const step = currentStep(workflow, entry, locale, own);
    if (!step.editable) failLocked(workflow, step, locale, true);
  }
}

/**
 * Write-path hook (updateDraft, after the save is split): when the save changes values every
 * locale shares (`before`/`after`: the "*" document's data), they must be editable in every
 * locale the workflow governs.
 */
export async function assertSharedEditable(
  ctx: QueryCtx | MutationCtx,
  args: {
    entry: Doc<"entries">;
    environment: Doc<"environments">;
    before: Record<string, unknown>;
    after: Record<string, unknown>;
  },
): Promise<void> {
  if (isDeepEqual(args.before, args.after)) return;
  const workflow = await workflowOfModel(ctx, args.environment._id, args.entry.modelId);
  if (!workflow) return;
  await assertSharedUnlocked(ctx, workflow, args.entry, args.environment);
}

/**
 * Write-path hook (publishEntry): under a workflow, entries are published by moving them into a
 * step that publishes to the stage. A publish is allowed when the entry is in a step whose
 * "publish to" stages include `toStage` (per-locale workflows: each published locale it
 * governs), or the publisher has an override role; anything else (the Publish button, the APIs,
 * bulk actions, schedules, releases) fails with WORKFLOW_REQUIRED. Locales the workflow doesn't
 * govern publish freely. `locales`: the published locales; absent: every locale with a draft.
 */
export async function assertPublishAllowed(
  ctx: MutationCtx,
  args: {
    entry: Doc<"entries">;
    environment: Doc<"environments">;
    userId: string;
    toStage: string;
    locales?: string[] | undefined;
  },
): Promise<void> {
  const workflow = await workflowOfModel(ctx, args.environment._id, args.entry.modelId);
  if (!workflow) return;
  // The step as of now: a move records the new step before it publishes.
  const entry = (await ctx.db.get(args.entry._id)) ?? args.entry;
  const published =
    args.locales ??
    (
      await ctx.db
        .query("entryDocuments")
        // The draft's locales: what publishing copies without `locales`.
        .withIndex("by_entry_stage_locale", (q) => q.eq("entryId", entry._id).eq("stage", "DRAFT"))
        .collect()
    )
      .map((doc) => doc.locale)
      .filter((locale) => locale !== NEUTRAL_LOCALE);
  const governed = published.filter((locale) => governsLocale(workflow, locale));
  if (workflow.locales && governed.length === 0) return;
  const blocked: { locale: string | null; step: WorkflowStep }[] = [];
  if (workflow.perLocale) {
    const rows = await localeStepsOf(ctx, entry._id);
    for (const locale of governed) {
      const own = rows.find((row) => row.locale === locale)?.stepId;
      const step = currentStep(workflow, entry, locale, own);
      if (!step.publishStages.includes(args.toStage)) blocked.push({ locale, step });
    }
  } else {
    const step = currentStep(workflow, entry);
    if (!step.publishStages.includes(args.toStage)) blocked.push({ locale: null, step });
  }
  if (blocked.length === 0) return;
  if (isOverride(workflow, await workflowActor(ctx, args.environment.projectId, args.userId))) {
    return;
  }
  const publishing = workflow.steps.filter((candidate) =>
    candidate.publishStages.includes(args.toStage),
  );
  const which = workflow.perLocale
    ? ` (${blocked.map((item) => `${item.locale}: ${item.step.name}`).join(", ")})`
    : "";
  fail(
    "WORKFLOW_REQUIRED",
    publishing.length > 0
      ? `Entries of this model are published through the "${workflow.name}" workflow: move this one to "${publishing.map((candidate) => candidate.name).join('" or "')}" to publish it to ${args.toStage}${which}`
      : `Entries of this model are published through the "${workflow.name}" workflow, and no step of it publishes to ${args.toStage}`,
    {
      workflowId: workflow._id,
      step: { apiId: blocked[0]?.step.apiId, name: blocked[0]?.step.name },
      publishSteps: publishing.map((candidate) => candidate.apiId),
      ...(workflow.perLocale
        ? { locales: blocked.map((item) => ({ locale: item.locale, step: item.step.apiId })) }
        : {}),
    },
  );
}

/**
 * The members who act on an entry in `step`: those who may move it on to the next step (none
 * when it's the last), and who may edit content. For notifications and "Waiting for you".
 */
export async function membersActingOn(
  ctx: QueryCtx | MutationCtx,
  workflow: Doc<"workflows">,
  step: WorkflowStep,
  locale: string | null = null,
): Promise<string[]> {
  const next = nextStep(workflow, step, locale);
  if (!next) return [];
  const members = await ctx.db
    .query("projectMembers")
    .withIndex("by_project_user", (q) => q.eq("projectId", workflow.projectId))
    .take(500);
  const userIds: string[] = [];
  for (const member of members) {
    const role = await ctx.db.get(member.roleId);
    if (!role || !rolePermissions(role).includes("content:update")) continue;
    if (mayEnter(next, { roleKeys: [role.key], tokenId: null })) userIds.push(member.userId);
  }
  return userIds;
}
