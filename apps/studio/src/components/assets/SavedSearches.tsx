import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { Badge, Button, Icon, IconButton, SwitchField, TextField } from "@tessera-cms/ui";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/solid/popover";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Show } from "solid-js";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { applySavedFilters, isFiltered, type LibraryFilters, savedFiltersOf } from "./filters";

/**
 * Saved searches of the asset library (AST-04): apply one, save the current filters (for
 * yourself or shared with the project), or delete one.
 */
export function SavedSearches(props: { filters: LibraryFilters }) {
  const workspace = useWorkspace();
  const searches = useQuery(() =>
    convexQuery(api.assetSearches.list, { environmentId: workspace().environment._id }),
  );
  const create = useConvexMutation(api.assetSearches.create);
  const remove = useConvexMutation(api.assetSearches.remove);
  const [open, setOpen] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [name, setName] = createSignal("");
  const [shared, setShared] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const canShare = () => workspace().permissions.includes("content:update");

  const save = async () => {
    setError(null);
    try {
      await create({
        environmentId: workspace().environment._id,
        name: name(),
        shared: shared(),
        filters: savedFiltersOf(props.filters),
      });
      toast(t("savedSearches.searchSaved"), { description: name() });
      setSaving(false);
      setName("");
      setShared(false);
    } catch (cause) {
      setError(toAppError(cause).message);
    }
  };

  return (
    <Popover open={open()} onOpenChange={(next) => setOpen(next)}>
      <PopoverTrigger data-size="sm" class="shrink-0" aria-label={t("savedSearches.savedSearches")}>
        <Icon name="star" />
        <span>{t("common.saved")}</span>
      </PopoverTrigger>
      <PopoverContent class="w-72 gap-2 p-2">
        <PopoverTitle class="px-2 pt-1 text-xs font-semibold tracking-wide text-muted uppercase">
          {t("savedSearches.savedSearches")}
        </PopoverTitle>
        <ul
          aria-label={t("savedSearches.savedSearches")}
          class="m-0 flex max-h-64 list-none flex-col overflow-y-auto p-0"
        >
          <For each={searches.data ?? []}>
            {(search) => (
              <li class="group/row flex items-center gap-1 rounded-md hover:bg-zinc-100 dark:hover:bg-white/6">
                <button
                  type="button"
                  class="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-start text-[0.8125rem] outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  onClick={() => {
                    applySavedFilters(props.filters, search.filters);
                    setOpen(false);
                  }}
                >
                  <span class="min-w-0 flex-1 truncate">{search.name}</span>
                  <Show when={search.shared}>
                    <Badge tone="info">{t("savedSearches.shared")}</Badge>
                  </Show>
                </button>
                <Show when={search.mine || (search.shared && canShare())}>
                  <IconButton
                    icon="trash"
                    label={t("savedSearches.deleteSavedSearch", { name: search.name })}
                    variant="ghost"
                    size="sm"
                    class="opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"
                    data-agent-confirm={t("savedSearches.deletesThisSavedSearch")}
                    onClick={() =>
                      void remove({ searchId: search._id }).catch((cause) =>
                        toast(t("common.couldntDeleteIt"), {
                          description: toAppError(cause).message,
                        }),
                      )
                    }
                  />
                </Show>
              </li>
            )}
          </For>
        </ul>
        <Show when={(searches.data ?? []).length === 0 && !saving()}>
          <p class="m-0 px-2 py-1 text-xs text-muted">
            {t("savedSearches.filterTheLibraryByFolderTags")}
          </p>
        </Show>
        <Show
          when={saving()}
          fallback={
            <Button
              size="sm"
              variant="ghost"
              class="justify-start"
              disabled={!isFiltered(props.filters)}
              onClick={() => setSaving(true)}
            >
              <Icon name="plus" />
              {t("savedSearches.saveCurrentFilters")}
            </Button>
          }
        >
          <form
            class="flex flex-col gap-3 border-t border-line px-1 pt-3"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <TextField
              label={t("common.name")}
              value={name()}
              onValueChange={setName}
              error={error() ?? undefined}
            />
            <Show when={canShare()}>
              <SwitchField
                label={t("savedSearches.shareWithTheProject")}
                checked={shared()}
                onCheckedChange={setShared}
              />
            </Show>
            <div class="flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setSaving(false)}>
                {t("common.cancel")}
              </Button>
              <Button size="sm" type="submit" variant="solid" disabled={!name().trim()}>
                {t("savedSearches.saveSearch")}
              </Button>
            </div>
          </form>
        </Show>
      </PopoverContent>
    </Popover>
  );
}
