import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import {
  FREEZE_ACTION_LABELS,
  FREEZE_ACTIONS,
  type FreezeAction,
  freezeActive,
  freezeBlocks,
} from "@tessera-cms/core";
import { Icon, TextAreaField } from "@tessera-cms/ui";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm,
} from "@ui-sdk/solid/alert-dialog";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { type Accessor, createEffect, createSignal, For, Loading, onSettled, Show } from "solid-js";
import { locale, t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

/**
 * Content freezes in the Studio (ED-11): a banner where a freeze applies, the controls it
 * blocks disabled, and, for roles a freeze exempts, an override with a note when a write runs
 * into it. The backend enforces freezes (lib/freezes.ts); this only shows them.
 */

export type Freeze = FunctionReturnType<typeof api.freezes.list>[number];

/** "Jan 2, 09:00", in the viewer's time zone; with the year when it isn't this year's. */
export const formatFreezeTime = (time: number) => {
  const date = new Date(time);
  return date.toLocaleString(locale(), {
    ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

/**
 * The current time. Reading it tracks a tick every 30 seconds, so freezes start and end on
 * screen; any other recomputation (e.g. a freeze just added) gets the time as of then.
 */
export function createClock(): Accessor<number> {
  const [tick, setTick] = createSignal(0);
  onSettled(() => {
    const timer = window.setInterval(() => setTick((count) => count + 1), 30_000);
    return () => window.clearInterval(timer);
  });
  return () => {
    tick();
    return Date.now();
  };
}

/** "Editing and publishing to Published are frozen", from what a freeze blocks. */
export function blockedPhrase(freeze: Freeze, stageName: (apiId: string) => string): string {
  const stages =
    freeze.stages.length > 0
      ? t("freeze.to", { stages: freeze.stages.map(stageName).join(t("common.and")) })
      : "";
  const parts = freeze.actions.map((action, index) => {
    const label = FREEZE_ACTION_LABELS[action];
    const word = index === 0 ? label : label.toLowerCase();
    return action === "edit" ? word : `${word}${stages}`;
  });
  const list =
    parts.length > 1
      ? t("freeze.and", { parts: parts.slice(0, -1).join(", "), parts2: parts.at(-1) })
      : (parts[0] ?? "");
  return t("freeze.frozen", { list, count: parts.length });
}

/** Hands the environment's freezes to `onChange` as they load and change. */
function FreezeFeed(props: { onChange: (freezes: Freeze[]) => void }) {
  const workspace = useWorkspace();
  const freezes = useQuery(() =>
    convexQuery(api.freezes.list, { environmentId: workspace().environment._id }),
  );
  createEffect(
    () => freezes.data,
    (data) => {
      props.onChange(data);
    },
  );
  return null;
}

/** The banners of the freezes in force for a model: what's blocked, until when, and by which. */
function FreezeBanners(props: { freezes: Freeze[]; now: number; modelId: string }) {
  const workspace = useWorkspace();
  const modelName = () =>
    workspace().snapshot.models.find((model) => model.id === props.modelId)?.displayName ??
    t("freeze.thisModel");
  const stageName = (apiId: string) =>
    workspace().environment.stages.find((stage) => stage.apiId === apiId)?.displayName ?? apiId;
  const active = () =>
    props.freezes.filter(
      (freeze) =>
        freezeActive(freeze, props.now) &&
        (freeze.modelIds.length === 0 || freeze.modelIds.includes(props.modelId)),
    );
  return (
    <Show when={active().length > 0}>
      <ul class="m-0 flex list-none flex-col gap-2 p-0" aria-label={t("common.contentFreezes")}>
        <For each={active()}>
          {(freeze) => (
            <li
              role="status"
              class="flex items-start gap-2.5 rounded-lg border border-amber-300/70 bg-amber-50 px-3.5 py-2.5 text-[0.8125rem] leading-5 text-amber-950 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-100"
            >
              <Icon
                name="snowflake"
                class="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-300"
              />
              <span class="min-w-0">
                <span class="font-medium">
                  {t("freeze.for", {
                    blockedPhrase: blockedPhrase(freeze, stageName),
                    value:
                      freeze.endsAt === undefined
                        ? t("freeze.untilFurtherNotice")
                        : t("freeze.until", { freezeTime: formatFreezeTime(freeze.endsAt) }),
                    value2: freeze.modelIds.length === 0 ? t("freeze.allModels") : modelName(),
                  })}
                </span>{" "}
                <span class="text-amber-800 dark:text-amber-200/80">({freeze.name})</span>
                <Show when={freeze.canOverride}>
                  <span class="block text-xs text-amber-800 dark:text-amber-200/80">
                    {freeze.overrideUntil && freeze.overrideUntil > props.now
                      ? t("freeze.youveOverriddenItUntil", {
                          freezeTime: formatFreezeTime(freeze.overrideUntil),
                        })
                      : t("freeze.yourRoleCanOverrideItYoull")}
                  </span>
                </Show>
              </span>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

/** The freeze banners for a model, for pages that don't block controls (the entries list). */
export function ModelFreezeBanner(props: { modelId: string }) {
  const [freezes, setFreezes] = createSignal<Freeze[]>([]);
  const now = createClock();
  return (
    <>
      <Loading fallback={null}>
        <FreezeFeed onChange={setFreezes} />
      </Loading>
      <FreezeBanners freezes={freezes()} now={now()} modelId={props.modelId} />
    </>
  );
}

interface OverrideRequest {
  freezeId: Id<"contentFreezes">;
  name: string;
  message: string;
}

/** The details of a CONTENT_FROZEN error the caller may override, or null. */
function overridable(error: unknown): OverrideRequest | null {
  const appError = toAppError(error);
  const details = appError.details;
  if (
    appError.code !== "CONTENT_FROZEN" ||
    typeof details !== "object" ||
    details === null ||
    !("canOverride" in details) ||
    details.canOverride !== true ||
    !("freezeId" in details) ||
    typeof details.freezeId !== "string"
  ) {
    return null;
  }
  const name =
    "name" in details && typeof details.name === "string" ? details.name : t("freeze.theFreeze");
  // The server puts the blocking freeze's id in the details.
  const freezeId = details.freezeId as Id<"contentFreezes">;
  // The server's message gives the end in UTC; show it in the viewer's time zone.
  const action = FREEZE_ACTIONS.find(
    (candidate) => "action" in details && details.action === candidate,
  );
  const endsAt = "endsAt" in details && typeof details.endsAt === "number" ? details.endsAt : null;
  const message = action
    ? t("freeze.isFrozen", {
        value: FREEZE_ACTION_LABELS[action],
        value2:
          endsAt === null
            ? t("freeze.untilFurtherNotice")
            : t("freeze.until", { freezeTime: formatFreezeTime(endsAt) }),
      })
    : appError.message;
  return { freezeId, name, message };
}

/**
 * Freezes for one model's editor: `locked(action, stage)` is the freeze that blocks the action
 * for the caller (who can't override it), and `reason` says so, for disabling controls;
 * `guard(mutation)` asks exempt callers whether to override when a write runs into a freeze,
 * then retries it; `View` shows the banners and the override dialog.
 */
export function createFreezeGuard(modelId: Accessor<string>) {
  const [freezes, setFreezes] = createSignal<Freeze[]>([]);
  const now = createClock();
  const override = useConvexMutation(api.freezes.override);
  const confirm = createConfirm<OverrideRequest>();
  const [note, setNote] = createSignal("");
  // Freezes the caller chose not to override here: autosaves don't ask again.
  const declined: Record<string, true> = {};

  const locked = (action: FreezeAction, stage?: string): Freeze | undefined =>
    freezes().find(
      (freeze) =>
        !freeze.canOverride && freezeBlocks(freeze, { modelId: modelId(), action, stage }, now()),
    );
  const reason = (action: FreezeAction, stage?: string): string | undefined => {
    const freeze = locked(action, stage);
    if (!freeze) return undefined;
    const until =
      freeze.endsAt === undefined
        ? ""
        : t("freeze.until2", { freezeTime: formatFreezeTime(freeze.endsAt) });
    return t("freeze.isFrozen2", { value: FREEZE_ACTION_LABELS[action], until, name: freeze.name });
  };

  const guard =
    <Args extends unknown[], Result>(mutation: (...args: Args) => Promise<Result>) =>
    async (...args: Args): Promise<Result> => {
      try {
        return await mutation(...args);
      } catch (error) {
        const request = overridable(error);
        if (!request || declined[request.freezeId]) throw error;
        setNote("");
        if (!(await confirm(request))) {
          declined[request.freezeId] = true;
          throw error;
        }
        await override({ freezeId: request.freezeId, note: note() });
        toast(t("freeze.overriding", { name: request.name }), {
          description: t("freeze.for15MinutesYourChangesAre"),
        });
        return await mutation(...args);
      }
    };

  function View(): JSX.Element {
    return (
      <>
        <Loading fallback={null}>
          <FreezeFeed onChange={setFreezes} />
        </Loading>
        <FreezeBanners freezes={freezes()} now={now()} modelId={modelId()} />
        <AlertDialog controller={confirm.controller}>
          <AlertDialogBackdrop />
          <AlertDialogContent<OverrideRequest> class="w-full max-w-md">
            {(state) => (
              <div class="flex flex-col gap-4">
                <div class="flex flex-col gap-1.5">
                  <AlertDialogTitle class="text-base font-semibold">
                    {t("freeze.override", { name: state.payload?.name })}
                  </AlertDialogTitle>
                  <AlertDialogDescription class="text-[0.8125rem] text-muted">
                    {t("freeze.yourRoleMayGoAheadFor", { message: state.payload?.message })}
                  </AlertDialogDescription>
                </div>
                <TextAreaField
                  label={t("freeze.reason")}
                  rows={2}
                  value={note()}
                  onValueChange={setNote}
                />
                <div class="flex justify-end gap-2">
                  <AlertDialogClose>{t("common.cancel")}</AlertDialogClose>
                  <AlertDialogClose
                    data-variant="destructive"
                    value="confirm"
                    disabled={note().trim().length === 0}
                    data-agent-confirm={t("freeze.overridesAContentFreezeRecordedIn")}
                  >
                    {t("freeze.overrideFreeze")}
                  </AlertDialogClose>
                </div>
              </div>
            )}
          </AlertDialogContent>
        </AlertDialog>
      </>
    );
  }

  return { locked, reason, guard, View };
}
