import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera/convex-solid";
import { Button, EmptyState, Icon, RelativeTime, Skeleton, StatusBadge } from "@tessera/ui";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { Input } from "@ui-sdk/solid/input";
import { createEffect, createSignal, For, Loading, Show } from "solid-js";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api, type Id } from "~/lib/convex";
import { entryStatus } from "~/lib/status";
import { useWorkspace } from "~/lib/workspace";
import { SuggestedEntries } from "./SuggestedEntries";

const SEARCH_DELAY_MS = 200;

/** A model's display name for an apiId, as shown next to entries from several models. */
export function useModelName() {
  const workspace = useWorkspace();
  return (apiId: string) =>
    workspace().snapshot.models.find((model) => model.apiId === apiId)?.displayName ?? apiId;
}

/**
 * The status of an entry known only by its summary: published or draft. Summaries don't carry
 * the last publish time, so a newer draft of a published entry still reads as published.
 */
export function SummaryStatus(props: {
  entry: { documentInStages: readonly string[]; updatedAt: number };
}) {
  return (
    <StatusBadge
      status={entryStatus({
        documentInStages: [...props.entry.documentInStages],
        updatedAt: props.entry.updatedAt,
        publishedAt: null,
      })}
    />
  );
}

/**
 * Chooses entries of some models: recent drafts first, or a search by title and searchable
 * text. With `multiple`, entries are checked and added together; otherwise choosing one closes
 * the dialog. Entries in `excludeIds` (already chosen) are left out.
 */
export function EntryPicker(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  modelIds: readonly string[];
  locale: string;
  multiple: boolean;
  excludeIds: readonly string[];
  onPick: (entryIds: Id<"entries">[]) => void;
  /** The entry being edited: its closest entries are suggested (semantic search, when on). */
  suggestFor?: string | null | undefined;
}) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent class="w-full max-w-xl gap-0 p-0">
        <PickerBody {...props} />
      </DialogContent>
    </Dialog>
  );
}

/** The dialog's body; created when it opens, so the search starts empty each time. */
function PickerBody(props: Parameters<typeof EntryPicker>[0]) {
  const workspace = useWorkspace();
  const modelName = useModelName();
  const [text, setText] = createSignal("");
  const [query, setQuery] = createSignal("");
  const [checked, setChecked] = createSignal<Id<"entries">[]>([]);

  createEffect(text, (value) => {
    const timer = window.setTimeout(() => setQuery(value), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  });

  const results = useQuery(() =>
    convexQuery(api.entries.pick, {
      environmentId: workspace().environment._id,
      modelIds: [...props.modelIds],
      locale: props.locale,
      text: query(),
    }),
  );
  const available = () => results.data.filter((entry) => !props.excludeIds.includes(entry.id));

  const toggle = (entryId: Id<"entries">) =>
    setChecked(
      checked().includes(entryId)
        ? checked().filter((id) => id !== entryId)
        : [...checked(), entryId],
    );
  const choose = (entryIds: Id<"entries">[]) => {
    props.onPick(entryIds);
    props.onOpenChange(false);
  };

  return (
    <div class="flex max-h-[80dvh] flex-col">
      <header class="flex flex-col gap-1 px-5 pt-5 pb-4">
        <DialogTitle class="text-base font-semibold">{props.title}</DialogTitle>
        <DialogDescription class="text-[0.8125rem] text-muted">
          {t("entryPicker.recentlyEditedEntriesAreListedFirst")}
        </DialogDescription>
      </header>
      <div class="relative mx-5 mb-3">
        <Icon
          name="search"
          class="pointer-events-none absolute top-1/2 start-2.5 size-4 -translate-y-1/2 text-muted"
        />
        <Input
          type="search"
          aria-label={t("common.search")}
          placeholder={t("entryPicker.searchEntries")}
          class="w-full ps-8"
          value={text()}
          onValueChange={setText}
        />
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto border-y border-line">
        {/* Semantic search: entries like the one being edited, before any search is typed. */}
        <Show when={!query() ? props.suggestFor : undefined}>
          {(entryId) => (
            <SuggestedEntries
              entryId={entryId()}
              modelIds={props.modelIds}
              locale={props.locale}
              excludeIds={props.excludeIds}
              multiple={props.multiple}
              isChecked={(id) => checked().includes(id)}
              onChoose={(id) => (props.multiple ? toggle(id) : choose([id]))}
            />
          )}
        </Show>
        <Loading
          fallback={
            <div class="flex flex-col gap-3 p-4">
              <Skeleton class="h-8" />
              <Skeleton class="h-8" />
              <Skeleton class="h-8" />
            </div>
          }
        >
          <Show
            when={available().length > 0}
            fallback={
              <EmptyState
                icon="search"
                title={t("entryPicker.noEntriesFound")}
                description={
                  query()
                    ? t("entryPicker.tryAnotherSearch")
                    : t("entryPicker.thereAreNoEntriesToChoose")
                }
              />
            }
          >
            <ul
              class="m-0 flex list-none flex-col divide-y divide-line p-0"
              aria-label={t("common.entries")}
            >
              <For each={available()}>
                {(entry) => {
                  const isChecked = () => checked().includes(entry.id);
                  return (
                    <li>
                      <button
                        type="button"
                        aria-pressed={props.multiple ? (isChecked() ? "true" : "false") : undefined}
                        onClick={() => (props.multiple ? toggle(entry.id) : choose([entry.id]))}
                        class={`flex w-full items-center gap-3 px-5 py-2.5 text-start text-sm transition-colors hover:bg-canvas ${
                          isChecked() ? "bg-brand-soft" : ""
                        }`}
                      >
                        <Show
                          when={props.multiple}
                          fallback={
                            <span class="flex size-7 shrink-0 items-center justify-center rounded-md bg-canvas text-muted ring-1 ring-line ring-inset">
                              <Icon name="fileText" class="size-3.5" />
                            </span>
                          }
                        >
                          <span
                            aria-hidden="true"
                            class={`flex size-4 shrink-0 items-center justify-center rounded border ${
                              isChecked()
                                ? "border-brand bg-brand text-white dark:text-zinc-950"
                                : "border-zinc-300 dark:border-zinc-600"
                            }`}
                          >
                            <Show when={isChecked()}>
                              <Icon name="check" class="size-3" />
                            </Show>
                          </span>
                        </Show>
                        <span class="min-w-0 flex-1">
                          <span
                            class="block truncate font-medium"
                            title={entry.title ?? t("common.untitled")}
                          >
                            {entry.title ?? t("common.untitled")}
                          </span>
                          <span class="block text-xs text-muted">
                            <Trans
                              message="entryPicker.edited"
                              values={{
                                model: modelName(entry.modelApiId),
                                relativeTime: <RelativeTime time={entry.updatedAt} />,
                              }}
                            />
                          </span>
                        </span>
                        <SummaryStatus entry={entry} />
                      </button>
                    </li>
                  );
                }}
              </For>
            </ul>
          </Show>
        </Loading>
      </div>
      <footer class="flex items-center justify-end gap-2 px-5 py-3.5">
        <Show when={props.multiple && checked().length > 0}>
          <span class="me-auto text-xs text-muted">
            {t("entryPicker.selected", { count: checked().length })}
          </span>
        </Show>
        <DialogClose>{t("common.cancel")}</DialogClose>
        <Show when={props.multiple}>
          <Button
            variant="solid"
            disabled={checked().length === 0}
            onClick={() => choose(checked())}
          >
            {t("entryPicker.addEntries", { count: checked().length })}
          </Button>
        </Show>
      </footer>
    </div>
  );
}
