/**
 * Content freezes: a time window in which some writes are blocked for some models. Shared by
 * the backend, which enforces them, and the Studio, which shows them.
 */

/** What a freeze can block: changing drafts (create, edit, delete), publishing, unpublishing. */
export const FREEZE_ACTIONS = ["edit", "publish", "unpublish"] as const;
export type FreezeAction = (typeof FREEZE_ACTIONS)[number];

/** What each action is called in messages: "Publishing is frozen…". */
export const FREEZE_ACTION_LABELS: Record<FreezeAction, string> = {
  edit: "Editing",
  publish: "Publishing",
  unpublish: "Unpublishing",
};

export interface FreezeRule {
  startsAt: number;
  /** Absent: until someone ends it. */
  endsAt?: number | undefined;
  actions: readonly string[];
  /** Stable model ids; empty: every model. */
  modelIds: readonly string[];
  /** Stages publishing and unpublishing are blocked for; empty: every stage. */
  stages: readonly string[];
}

/** Whether the freeze is in force at `now`. */
export function freezeActive(freeze: FreezeRule, now: number): boolean {
  return freeze.startsAt <= now && (freeze.endsAt === undefined || now < freeze.endsAt);
}

/** Whether the freeze, at `now`, blocks `action` on entries of `modelId` (in `stage`). */
export function freezeBlocks(
  freeze: FreezeRule,
  write: { modelId: string; action: FreezeAction; stage?: string | undefined },
  now: number,
): boolean {
  return (
    freezeActive(freeze, now) &&
    freeze.actions.includes(write.action) &&
    (freeze.modelIds.length === 0 || freeze.modelIds.includes(write.modelId)) &&
    (write.action === "edit" ||
      freeze.stages.length === 0 ||
      write.stage === undefined ||
      freeze.stages.includes(write.stage))
  );
}
