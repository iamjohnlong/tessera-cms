/**
 * Content freezes: a time window in which some writes are blocked for some models. Shared by
 * the backend, which enforces them, and the Studio, which shows them.
 */
/** What a freeze can block: changing drafts (create, edit, delete), publishing, unpublishing. */
export declare const FREEZE_ACTIONS: readonly ["edit", "publish", "unpublish"];
export type FreezeAction = (typeof FREEZE_ACTIONS)[number];
/** What each action is called in messages: "Publishing is frozen…". */
export declare const FREEZE_ACTION_LABELS: Record<FreezeAction, string>;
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
export declare function freezeActive(freeze: FreezeRule, now: number): boolean;
/** Whether the freeze, at `now`, blocks `action` on entries of `modelId` (in `stage`). */
export declare function freezeBlocks(freeze: FreezeRule, write: {
    modelId: string;
    action: FreezeAction;
    stage?: string | undefined;
}, now: number): boolean;
