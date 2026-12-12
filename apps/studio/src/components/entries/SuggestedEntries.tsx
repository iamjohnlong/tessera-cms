import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexAction } from "@tessera-cms/convex-solid";
import { Icon, Skeleton } from "@tessera-cms/ui";
import { For, Loading, Show } from "solid-js";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { SummaryStatus, useModelName } from "./EntryPicker";

/**
 * "Suggested" in the reference picker (docs/SEMANTIC-SEARCH.md): entries of the field's models
 * closest in meaning to the entry being edited. Shown only when semantic search indexes one of
 * those models.
 */
export function SuggestedEntries(props: {
  entryId: string;
  modelIds: readonly string[];
  locale: string;
  excludeIds: readonly string[];
  multiple: boolean;
  isChecked: (entryId: Id<"entries">) => boolean;
  onChoose: (entryId: Id<"entries">) => void;
}) {
  const workspace = useWorkspace();
  const status = useQuery(() =>
    convexQuery(api.semantic.status, { environmentId: workspace().environment._id }),
  );
  const usable = () =>
    status.isSuccess &&
    status.data.enabled &&
    props.modelIds.some((modelId) => status.data.modelIds.includes(modelId));
  return (
    <Show when={usable()}>
      <section
        aria-label={t("suggestedEntries.suggestedRelatedEntries")}
        class="border-b border-line pb-1"
      >
        <h3 class="m-0 flex items-center gap-1.5 px-5 pt-3 pb-1.5 text-[11px] font-medium tracking-wide text-muted uppercase">
          <Icon name="sparkles" class="size-3 text-brand" />
          {t("suggestedEntries.suggested")}
        </h3>
        <Loading
          fallback={
            <div class="flex flex-col gap-2 px-5 py-2">
              <Skeleton class="h-7" />
              <Skeleton class="h-7" />
            </div>
          }
        >
          <SuggestionList {...props} />
        </Loading>
      </section>
    </Show>
  );
}

function SuggestionList(props: Parameters<typeof SuggestedEntries>[0]) {
  const workspace = useWorkspace();
  const modelName = useModelName();
  const suggest = useConvexAction(api.semantic.suggestRelated);
  const results = useQuery(() => ({
    queryKey: [
      "suggestRelated",
      workspace().environment._id,
      props.entryId,
      props.modelIds.join(","),
      props.locale,
    ],
    queryFn: () =>
      suggest({
        environmentId: workspace().environment._id,
        entryId: props.entryId,
        modelIds: [...props.modelIds],
        locale: props.locale,
      }),
    staleTime: 30_000,
  }));
  // Already chosen entries drop out as they're added, without asking again.
  const shown = () =>
    (results.data ?? []).filter((entry) => !props.excludeIds.includes(entry.id)).slice(0, 5);
  return (
    <Show
      when={!results.isError}
      fallback={
        <p class="px-5 pb-2 text-xs text-muted" role="status">
          {t("suggestedEntries.suggestionsFailed", { message: toAppError(results.error).message })}
        </p>
      }
    >
      <Show
        when={shown().length > 0}
        fallback={
          <p class="px-5 pb-2 text-xs text-muted">
            {t("suggestedEntries.noRelatedEntriesYetSuggestionsFollow")}
          </p>
        }
      >
        <ul
          class="m-0 flex list-none flex-col p-0"
          aria-label={t("suggestedEntries.suggestedEntries")}
        >
          <For each={shown()}>
            {(entry) => (
              <li>
                <button
                  type="button"
                  aria-pressed={
                    props.multiple ? (props.isChecked(entry.id) ? "true" : "false") : undefined
                  }
                  onClick={() => props.onChoose(entry.id)}
                  class={`flex w-full items-center gap-3 px-5 py-2 text-start text-sm transition-colors hover:bg-canvas ${
                    props.isChecked(entry.id) ? "bg-brand-soft" : ""
                  }`}
                >
                  <span class="flex size-7 shrink-0 items-center justify-center rounded-md bg-brand-soft text-brand">
                    <Icon name="sparkles" class="size-3.5" />
                  </span>
                  <span class="min-w-0 flex-1">
                    <span class="block truncate font-medium">
                      {entry.title ?? t("common.untitled")}
                    </span>
                    <span class="block text-xs text-muted">
                      {t("suggestedEntries.similar", {
                        model: modelName(entry.modelApiId),
                        value: Math.round(Math.max(entry.score, 0) * 100),
                      })}
                    </span>
                  </span>
                  <SummaryStatus entry={entry} />
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </Show>
  );
}
