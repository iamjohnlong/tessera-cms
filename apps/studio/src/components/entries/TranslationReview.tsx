import { useConvexAction } from "@tessera/convex-solid";
import type { ModelDef } from "@tessera/core";
import { Button, Icon } from "@tessera/ui";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import { SpinnerIcon } from "~/components/Spinner";
import { AiLimitNotice } from "~/components/usage/AiLimitNotice";
import { api, type Id } from "~/lib/convex";
import { type AppError, toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { ValuePreview } from "./LocaleCompare";
import { textDirection } from "./locales";

interface Suggestion {
  apiId: string;
  source: unknown;
  suggestion: unknown;
}

/**
 * AI translation, reviewed field by field: the source value beside the suggestion, each
 * accepted or rejected. `onApply` gets the accepted values (API data by field apiId); the
 * editor puts them in the form and autosave saves them.
 */
export function TranslationReview(props: {
  entryId: Id<"entries">;
  model: ModelDef;
  sourceLocale: string;
  targetLocale: string;
  fieldApiIds: string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onApply: (values: Record<string, unknown>) => void;
}) {
  const workspace = useWorkspace();
  const languageOf = (code: string) =>
    workspace().environment.locales.find((locale) => locale.code === code)?.displayName ?? code;
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent class="w-full max-w-3xl gap-0 p-0">
        <div class="flex max-h-[85dvh] flex-col">
          <header class="flex flex-col gap-1 px-5 pt-5 pb-4">
            <DialogTitle class="flex items-center gap-2 text-base font-semibold">
              <Icon name="sparkles" class="size-4 text-brand" />
              Translate from {languageOf(props.sourceLocale)} into {languageOf(props.targetLocale)}
            </DialogTitle>
            <DialogDescription class="text-[0.8125rem] text-muted">
              Suggestions follow the glossary (Settings → Locales) and the brand kit (Settings →
              Brand kit). Accept the ones to use; nothing changes until you apply them.
            </DialogDescription>
          </header>
          <ReviewBody {...props} languageOf={languageOf} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The dialog's body; created when it opens, so each opening asks for fresh suggestions. */
function ReviewBody(
  props: Parameters<typeof TranslationReview>[0] & { languageOf: (code: string) => string },
) {
  const translate = useConvexAction(api.translate.fields);
  const [results, setResults] = createSignal<Suggestion[] | null>(null);
  const [error, setError] = createSignal<AppError | null>(null);
  // Field apiId → accepted; every suggestion starts accepted.
  const [accepted, setAccepted] = createSignal<Partial<Record<string, boolean>>>({});
  const fieldOf = (apiId: string) => props.model.fields.find((field) => field.apiId === apiId);
  const usable = () => (results() ?? []).filter((result) => result.suggestion !== null);
  const chosen = () => usable().filter((result) => accepted()[result.apiId] !== false);

  onSettled(() => {
    translate({
      entryId: props.entryId,
      sourceLocale: props.sourceLocale,
      targetLocale: props.targetLocale,
      fieldApiIds: props.fieldApiIds,
    }).then(setResults, (cause: unknown) => setError(toAppError(cause)));
  });

  return (
    <>
      <div class="min-h-0 flex-1 overflow-y-auto border-y border-line">
        <Switch>
          <Match when={error()}>
            {/* AI budgets (components/usage): a used-up budget says when it resets. */}
            {(failure) => <AiLimitNotice error={failure()} class="mx-5 my-6" />}
          </Match>
          <Match when={results()}>
            {(list) => (
              <ul class="m-0 flex list-none flex-col divide-y divide-line p-0" aria-label="Fields">
                <For each={list()}>
                  {(result) => {
                    const field = fieldOf(result.apiId);
                    const isAccepted = () => accepted()[result.apiId] !== false;
                    return (
                      <Show when={field}>
                        {(def) => (
                          <li class="flex flex-col gap-2.5 px-5 py-4">
                            <div class="flex items-center gap-2">
                              <span class="text-sm font-medium">{def().displayName}</span>
                              <Show
                                when={result.suggestion !== null}
                                fallback={
                                  <span class="ml-auto text-xs text-muted">
                                    {result.source === null
                                      ? "Nothing to translate"
                                      : "No suggestion"}
                                  </span>
                                }
                              >
                                <fieldset
                                  class="m-0 ml-auto flex shrink-0 rounded-md border-0 p-0 ring-1 ring-line ring-inset"
                                  aria-label={`${def().displayName} translation`}
                                >
                                  <button
                                    type="button"
                                    aria-pressed={isAccepted() ? "true" : "false"}
                                    class="inline-flex h-7 items-center gap-1 rounded-l-md px-2.5 text-xs font-medium text-muted transition-colors aria-pressed:bg-brand-soft aria-pressed:text-brand"
                                    onClick={() =>
                                      setAccepted({ ...accepted(), [result.apiId]: true })
                                    }
                                  >
                                    <Icon name="check" class="size-3" />
                                    Accept
                                  </button>
                                  <button
                                    type="button"
                                    aria-pressed={isAccepted() ? "false" : "true"}
                                    class="inline-flex h-7 items-center gap-1 rounded-r-md px-2.5 text-xs font-medium text-muted transition-colors aria-pressed:bg-canvas aria-pressed:text-ink"
                                    onClick={() =>
                                      setAccepted({ ...accepted(), [result.apiId]: false })
                                    }
                                  >
                                    <Icon name="x" class="size-3" />
                                    Reject
                                  </button>
                                </fieldset>
                              </Show>
                            </div>
                            <div class="grid gap-3 sm:grid-cols-2">
                              <div class="flex min-w-0 flex-col gap-1">
                                <span class="text-xs text-muted">
                                  {props.languageOf(props.sourceLocale)}
                                </span>
                                <div class="rounded-lg bg-canvas px-3 py-2 ring-1 ring-line ring-inset">
                                  <ValuePreview
                                    field={def()}
                                    value={result.source}
                                    dir={textDirection(props.sourceLocale)}
                                  />
                                </div>
                              </div>
                              <Show when={result.suggestion !== null}>
                                <div class="flex min-w-0 flex-col gap-1">
                                  <span class="text-xs text-muted">
                                    {props.languageOf(props.targetLocale)} · suggestion
                                  </span>
                                  <div
                                    class={`rounded-lg px-3 py-2 ring-1 ring-inset transition-opacity ${
                                      isAccepted()
                                        ? "bg-brand-soft/40 ring-brand/30"
                                        : "bg-canvas opacity-50 ring-line"
                                    }`}
                                  >
                                    <ValuePreview
                                      field={def()}
                                      value={result.suggestion}
                                      dir={textDirection(props.targetLocale)}
                                    />
                                  </div>
                                </div>
                              </Show>
                            </div>
                          </li>
                        )}
                      </Show>
                    );
                  }}
                </For>
              </ul>
            )}
          </Match>
          <Match when>
            <p class="m-0 flex items-center gap-2 px-5 py-6 text-sm text-muted" role="status">
              <SpinnerIcon class="size-3.5 text-brand" />
              Translating{" "}
              {props.fieldApiIds.length === 1 ? "1 field" : `${props.fieldApiIds.length} fields`}…
            </p>
          </Match>
        </Switch>
      </div>
      <footer class="flex items-center justify-end gap-2 px-5 py-3.5">
        <Show when={results()}>
          <span class="mr-auto text-xs text-muted">
            {chosen().length} of {usable().length} accepted
          </span>
        </Show>
        <DialogClose>Cancel</DialogClose>
        <Button
          variant="solid"
          disabled={chosen().length === 0}
          onClick={() => {
            props.onApply(
              Object.fromEntries(chosen().map((result) => [result.apiId, result.suggestion])),
            );
            props.onOpenChange(false);
          }}
        >
          {chosen().length === 1 ? "Apply 1 translation" : `Apply ${chosen().length} translations`}
        </Button>
      </footer>
    </>
  );
}
