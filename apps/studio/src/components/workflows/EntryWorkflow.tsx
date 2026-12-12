import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { Avatar, Button, Icon, RelativeTime, TextAreaField } from "@tessera-cms/ui";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/solid/menu";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/solid/popover";
import { toast } from "@ui-sdk/solid/toast";
import { type Accessor, createSignal, For, Show } from "solid-js";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";
import { StepPill, useModelWorkflow, type WorkflowStep } from "./workflowParts";

/**
 * An entry's review workflow in its editor (WF-01): the step pill (with the workflow and the
 * entry's moves), "Move to <next step>" in place of Publish, "Send back", any step for override
 * roles, an optional comment on each move, and a banner while the step locks the draft.
 *
 * Per-locale workflows (L10N-07, docs/WORKFLOWS.md): the pill, moves and lock are the editor
 * locale's, and the pill's popover lists every locale's step. Locales a workflow doesn't cover
 * are edited and published as without one.
 */

type MoveKind = "next" | "return" | "override";
interface PendingMove {
  step: WorkflowStep;
  kind: MoveKind;
}

export function createEntryWorkflow(
  modelId: Accessor<string>,
  entryId: Accessor<Id<"entries"> | null>,
  locale: Accessor<string>,
) {
  const workspace = useWorkspace();
  const workflow = useModelWorkflow(modelId);
  const stateQuery = useQuery(() => {
    const id = entryId();
    return convexQuery(
      api.workflows.entryState,
      id && workflow() ? { entryId: id, locale: locale() } : "skip",
    );
  });
  const state = () => (stateQuery.isSuccess ? stateQuery.data : undefined);
  const perLocale = () => workflow()?.perLocale === true;
  /** Whether the workflow covers the editor's locale. */
  const applies = () => {
    const current = workflow();
    return Boolean(current && (!current.locales || current.locales.includes(locale())));
  };
  const languageOf = (code: string) =>
    workspace().environment.locales.find((candidate) => candidate.code === code)?.displayName ??
    code;
  /** The steps the editor's locale goes through: per-locale workflows skip other locales' steps. */
  const steps = () =>
    (workflow()?.steps ?? []).filter(
      (step) => !perLocale() || !step.locales || step.locales.includes(locale()),
    );
  /** The entry's step: its recorded one, or the first step (new entries, while loading). */
  const current = (): WorkflowStep | undefined => {
    const loaded = state();
    return loaded ? loaded.steps.find((step) => step.id === loaded.currentStepId) : steps()[0];
  };
  const locked = () => applies() && current()?.editable === false;
  const stepOf = (id: string) => state()?.steps.find((step) => step.id === id);
  const moves = () =>
    (state()?.moves ?? []).flatMap((move) => {
      const step = stepOf(move.stepId);
      return step ? [{ step, kind: move.kind }] : [];
    });
  const stageName = (apiId: string) =>
    workspace().environment.stages.find((stage) => stage.apiId === apiId)?.displayName ?? apiId;
  /**
   * Whether publishing to `stage` outside the workflow is allowed (lib/workflows.ts): without a
   * workflow, for override roles, or while the entry is in a step that publishes there.
   */
  const mayPublish = (stage = "PUBLISHED") =>
    !applies() ||
    (workflow()?.canOverride ?? false) ||
    (current()?.publishStages.includes(stage) ?? false);

  /** The step pill; it opens the workflow's steps and the entry's moves. */
  function Pill() {
    return (
      <Show when={applies() ? current() : undefined}>
        {(step) => (
          <Popover>
            <PopoverTrigger
              class="rounded-full border-0 bg-transparent p-0 outline-offset-2"
              aria-label={t("entryWorkflow.workflowStepShowTheWorkflow", {
                value: perLocale() ? t("entryWorkflow.in", { language: languageOf(locale()) }) : "",
                name: step().name,
              })}
            >
              <StepPill
                name={perLocale() ? `${step().name} · ${locale().toUpperCase()}` : step().name}
                color={step().color}
                icon="gitBranch"
              />
            </PopoverTrigger>
            <PopoverContent align="start" class="flex w-80 flex-col gap-0 overflow-hidden p-0">
              <div class="flex flex-col gap-0.5 border-b border-line px-4 py-3">
                <PopoverTitle class="text-sm font-semibold">{workflow()?.name}</PopoverTitle>
                <span class="text-xs text-muted">
                  {step().editable
                    ? t("entryWorkflow.editableInThisStep")
                    : t("entryWorkflow.lockedInThisStep")}
                  {step().publishStages.length > 0
                    ? t("entryWorkflow.publishedToOnEntry", {
                        publishStages: step().publishStages.map(stageName).join(", "),
                      })
                    : ""}
                  {perLocale() ? t("entryWorkflow.eachLocaleMovesOnItsOwn") : ""}
                </span>
              </div>
              <Show when={perLocale() && (state()?.localeSteps.length ?? 0) > 0}>
                <ul
                  class="m-0 flex list-none flex-col gap-1.5 border-b border-line px-4 py-3"
                  aria-label={t("entryWorkflow.stepsByLocale")}
                >
                  <For each={state()?.localeSteps ?? []}>
                    {(row) => {
                      const rowStep = () => stepOf(row.stepId);
                      return (
                        <li
                          class={`flex items-center justify-between gap-2 text-[0.8125rem] ${row.locale === locale() ? "font-medium text-ink" : "text-muted"}`}
                        >
                          {languageOf(row.locale)}
                          <Show when={rowStep()}>
                            {(found) => <StepPill name={found().name} color={found().color} />}
                          </Show>
                        </li>
                      );
                    }}
                  </For>
                </ul>
              </Show>
              <ol
                class="m-0 flex list-none flex-col gap-1 px-4 py-3"
                aria-label={t("entryWorkflow.steps")}
              >
                <For each={steps()}>
                  {(candidate, index) => (
                    <li
                      class={`flex items-center gap-2.5 text-[0.8125rem] ${candidate.id === step().id ? "font-medium text-ink" : "text-muted"}`}
                      aria-current={candidate.id === step().id ? "step" : undefined}
                    >
                      <span
                        class="flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold tabular-nums ring-1 ring-line"
                        style={
                          candidate.id === step().id
                            ? { "background-color": candidate.color, color: "white" }
                            : {}
                        }
                      >
                        {index() + 1}
                      </span>
                      {candidate.name}
                      <Show when={candidate.publishStages.length > 0}>
                        <Icon
                          name="send"
                          class="size-3 text-muted"
                          label={t("entryWorkflow.publishes")}
                        />
                      </Show>
                    </li>
                  )}
                </For>
              </ol>
              <div class="flex max-h-64 flex-col gap-3 overflow-y-auto border-t border-line px-4 py-3">
                <span class="text-xs font-medium text-muted">{t("common.history")}</span>
                <Show
                  when={(state()?.history.length ?? 0) > 0}
                  fallback={
                    <span class="text-xs text-muted">{t("entryWorkflow.notMovedYet")}</span>
                  }
                >
                  <ul
                    class="m-0 flex list-none flex-col gap-3 p-0"
                    aria-label={t("entryWorkflow.workflowHistory")}
                  >
                    <For each={state()?.history ?? []}>
                      {(move) => (
                        <li class="flex gap-2.5">
                          <Avatar
                            name={move.byToken ? "API" : (move.actor ?? "Someone")}
                            size="xs"
                          />
                          <span class="flex min-w-0 flex-1 flex-col gap-0.5 text-xs">
                            <span>
                              <span class="font-medium text-ink">
                                {move.byToken
                                  ? t("entryWorkflow.anApiToken")
                                  : (move.actor ?? t("common.someone"))}
                              </span>{" "}
                              <span class="text-muted">
                                {t("entryWorkflow.moved", {
                                  value: move.locale
                                    ? languageOf(move.locale)
                                    : t("entryWorkflow.it"),
                                })}
                              </span>{" "}
                              {move.from} <span class="text-muted">→</span> {move.to}
                            </span>
                            <Show when={move.comment}>
                              <span class="border-s-2 border-line ps-2 text-muted">
                                {move.comment}
                              </span>
                            </Show>
                            <RelativeTime time={move.at} class="text-[11px] text-muted" />
                          </span>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
              </div>
            </PopoverContent>
          </Popover>
        )}
      </Show>
    );
  }

  /** The banner while the entry's step locks its draft. */
  function Banner() {
    const back = () => moves().find((move) => move.kind === "return");
    return (
      <Show when={entryId() && locked() ? current() : undefined}>
        {(step) => (
          <div
            role="status"
            class="flex items-start gap-2.5 rounded-lg border border-line bg-canvas px-3.5 py-2.5 text-[0.8125rem] leading-5"
          >
            <Icon name="shield" class="mt-0.5 size-4 shrink-0 text-muted" />
            <span class="min-w-0">
              <span class="font-medium">
                {perLocale()
                  ? t("entryWorkflow.theContentIsInWhereIt", {
                      language: languageOf(locale()),
                      name: step().name,
                    })
                  : t("entryWorkflow.thisEntryIsInWhereIt", { name: step().name })}
              </span>{" "}
              <span class="text-muted">
                {back()
                  ? t("entryWorkflow.sendItBackToToMake", { name: back()?.step.name })
                  : t("entryWorkflow.fieldsAreReadOnlyUntilIt")}
              </span>
            </span>
          </div>
        )}
      </Show>
    );
  }

  /**
   * The editor bar's workflow actions, in place of Publish: "Move to <next>" (or "Send back"),
   * with a menu for the other moves. `save` saves the draft first; `run` marks the editor busy.
   */
  function Actions(props: {
    busy: boolean;
    run: (action: () => Promise<void>) => Promise<void>;
    save: () => Promise<Id<"entries"> | null>;
    onError: (error: unknown) => void;
    /** Publishing outside the workflow, for override roles. */
    onPublish: () => void;
    /** Whether the form holds unsaved changes (saved before moving). */
    dirty: boolean;
  }) {
    const move = useConvexMutation(api.workflows.move);
    const [pending, setPending] = createSignal<PendingMove | null>(null);
    const [comment, setComment] = createSignal("");
    const next = () => moves().find((candidate) => candidate.kind === "next");
    const back = () => moves().find((candidate) => candidate.kind === "return");
    const primary = () => next() ?? back();
    const others = () => moves().filter((candidate) => candidate.step.id !== primary()?.step.id);
    const label = (candidate: PendingMove) =>
      `${candidate.kind === "return" ? t("entryWorkflow.sendBackTo") : t("entryWorkflow.moveTo")} ${candidate.step.name}`;
    const ask = (candidate: PendingMove) => {
      setComment("");
      setPending(candidate);
    };
    const confirm = (candidate: PendingMove) =>
      props.run(async () => {
        const entryIdNow = await props.save();
        if (!entryIdNow) return;
        try {
          const result = await move({
            entryId: entryIdNow,
            step: candidate.step.id,
            ...(comment().trim() ? { comment: comment().trim() } : {}),
            ...(perLocale() ? { locale: locale() } : {}),
          });
          setPending(null);
          toast(
            t("entryWorkflow.movedTo", {
              value: perLocale() ? `${languageOf(locale())} ` : "",
              name: candidate.step.name,
            }),
            {
              description:
                result.publishedTo.length > 0
                  ? t("entryWorkflow.publishedTo", {
                      publishedTo: result.publishedTo.map(stageName).join(", "),
                    })
                  : undefined,
            },
          );
        } catch (error) {
          setPending(null);
          props.onError(error);
        }
      });

    return (
      <Show when={applies() && (primary() || others().length > 0 || workflow()?.canOverride)}>
        <div class="flex items-center">
          <Show when={primary()}>
            {(candidate) => (
              <Button
                variant={candidate().kind === "return" ? undefined : "solid"}
                class={others().length > 0 || workflow()?.canOverride ? "rounded-e-none" : ""}
                disabled={props.busy}
                title={
                  candidate().step.publishStages.length > 0
                    ? t("entryWorkflow.publishesTo", {
                        publishStages: candidate().step.publishStages.map(stageName).join(", "),
                      })
                    : undefined
                }
                onClick={() => ask(candidate())}
              >
                {label(candidate())}
              </Button>
            )}
          </Show>
          <Show when={others().length > 0 || workflow()?.canOverride}>
            <Menu>
              <MenuTrigger
                data-variant={primary()?.kind === "next" ? "solid" : undefined}
                data-icon-only={primary() ? "" : undefined}
                aria-label={t("entryWorkflow.workflowActions")}
                title={t("entryWorkflow.workflowActions")}
                disabled={props.busy}
                class={
                  primary()
                    ? `w-7 rounded-s-none ${primary()?.kind === "next" ? "border-s border-s-white/25" : "-ms-px"}`
                    : ""
                }
              >
                <Show when={!primary()}>{t("entryWorkflow.moveTo2")}</Show>
                <Icon name="chevronDown" />
              </MenuTrigger>
              <MenuContent align="end" class="min-w-56">
                <For each={others()}>
                  {(candidate) => (
                    <MenuItem onSelect={() => ask(candidate)}>
                      <MenuItemIcon>
                        <Icon
                          name="arrowRight"
                          class={candidate.kind === "return" ? "size-4 rotate-180" : "size-4"}
                        />
                      </MenuItemIcon>
                      {label(candidate)}
                    </MenuItem>
                  )}
                </For>
                <Show when={workflow()?.canOverride}>
                  <Show when={others().length > 0}>
                    <MenuSeparator />
                  </Show>
                  <MenuItem onSelect={() => props.onPublish()}>
                    <MenuItemIcon>
                      <Icon name="send" />
                    </MenuItemIcon>
                    {t("entryWorkflow.publishOutsideTheWorkflow")}
                  </MenuItem>
                </Show>
              </MenuContent>
            </Menu>
          </Show>
          <Dialog
            open={pending() !== null}
            onOpenChange={(open) => {
              if (!open) setPending(null);
            }}
          >
            <DialogBackdrop />
            <DialogContent class="w-full max-w-md gap-0 p-0">
              <Show when={pending()}>
                {(candidate) => (
                  <form
                    class="flex flex-col"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void confirm(candidate());
                    }}
                  >
                    <header class="flex flex-col gap-1 px-5 pt-5 pb-4">
                      <DialogTitle class="flex items-center gap-2 text-base font-semibold">
                        {label(candidate())}
                      </DialogTitle>
                      <DialogDescription class="text-[0.8125rem] text-muted">
                        {[
                          // A locked step can't hold unsaved changes.
                          props.dirty && !locked()
                            ? t("entryWorkflow.unsavedChangesAreSavedFirst")
                            : "",
                          candidate().step.publishStages.length > 0
                            ? t("entryWorkflow.theDraftIsPublishedToIf", {
                                publishStages: candidate()
                                  .step.publishStages.map(stageName)
                                  .join(", "),
                                name: current()?.name,
                              })
                            : "",
                          candidate().step.editable ? "" : t("entryWorkflow.itsDraftIsLockedThere"),
                        ]
                          .filter(Boolean)
                          .join(" ") || t("entryWorkflow.addACommentToSayWhy")}
                      </DialogDescription>
                    </header>
                    <div class="flex flex-col gap-2 px-5 pb-4">
                      <div class="flex items-center gap-2 text-xs text-muted">
                        <Show when={current()}>
                          {(from) => <StepPill name={from().name} color={from().color} />}
                        </Show>
                        <Icon name="arrowRight" class="size-3.5" />
                        <StepPill name={candidate().step.name} color={candidate().step.color} />
                      </div>
                      <TextAreaField
                        label={t("entryWorkflow.commentOptional")}
                        rows={3}
                        value={comment()}
                        onValueChange={setComment}
                      />
                    </div>
                    <footer class="flex items-center justify-end gap-2 border-t border-line px-5 py-3.5">
                      <DialogClose>{t("common.cancel")}</DialogClose>
                      <Button
                        type="submit"
                        variant={candidate().kind === "return" ? undefined : "solid"}
                        disabled={props.busy}
                      >
                        {label(candidate())}
                      </Button>
                    </footer>
                  </form>
                )}
              </Show>
            </DialogContent>
          </Dialog>
        </div>
      </Show>
    );
  }

  return { applies, locked, mayPublish, Pill, Banner, Actions };
}
