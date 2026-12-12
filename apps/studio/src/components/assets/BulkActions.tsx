import { useConvexAction, useConvexMutation } from "@tessera-cms/convex-solid";
import { Button, Icon } from "@tessera-cms/ui";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm,
} from "@ui-sdk/solid/alert-dialog";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Show } from "solid-js";
import { SpinnerIcon } from "~/components/Spinner";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { AssetThumb, type AssetView } from "./AssetThumb";
import { folderPaths, useFolders } from "./FolderTree";
import { TagEditor } from "./Tags";

/** Images the tag suggestions can look at (assetAi.ts). */
const VISION_TYPES: Record<string, true> = {
  "image/jpeg": true,
  "image/png": true,
  "image/gif": true,
  "image/webp": true,
};

interface Suggestion {
  asset: AssetView;
  status: "waiting" | "loading" | "done" | "failed";
  tags: string[];
  accepted: string[];
  error?: string;
}

/**
 * Actions on the ticked assets (AST-04/06): move to a folder, add or remove tags, suggest tags
 * with AI (reviewed per asset), and delete.
 */
export function BulkActions(props: { assets: AssetView[]; onClear: () => void }) {
  const workspace = useWorkspace();
  const folders = useFolders();
  const moveMany = useConvexMutation(api.assets.moveMany);
  const tagMany = useConvexMutation(api.assets.tagMany);
  const removeMany = useConvexMutation(api.assets.removeMany);
  const update = useConvexMutation(api.assets.update);
  const suggestTags = useConvexAction(api.assetAi.suggestTags);
  const confirmDelete = createConfirm();
  const [tagging, setTagging] = createSignal<"add" | "remove" | null>(null);
  const [tagDraft, setTagDraft] = createSignal<string[]>([]);
  const [suggestions, setSuggestions] = createSignal<Suggestion[] | null>(null);
  const canEdit = () => workspace().permissions.includes("content:update");
  const canDelete = () => workspace().permissions.includes("content:delete");
  const ids = () => props.assets.map((asset) => asset._id);
  const count = () => t("bulkActions.assets", { count: props.assets.length });

  const run = async (label: string, work: () => Promise<unknown>) => {
    // Read before the work: deleting clears the selection the count comes from.
    const description = count();
    try {
      await work();
      toast(label, { description });
    } catch (cause) {
      toast(t("bulkActions.thatDidntWork"), { description: toAppError(cause).message });
    }
  };

  const suggest = async () => {
    const images = props.assets.filter(
      (asset) => VISION_TYPES[asset.mimeType] && asset.size <= 5 * 1024 * 1024,
    );
    const rows: Suggestion[] = images.map((asset) => ({
      asset,
      status: "waiting",
      tags: [],
      accepted: [],
    }));
    setSuggestions(rows);
    const patch = (index: number, change: Partial<Suggestion>) =>
      setSuggestions((list) =>
        list ? list.map((row, at) => (at === index ? { ...row, ...change } : row)) : list,
      );
    // One at a time: each call looks at a whole image.
    for (const [index, row] of rows.entries()) {
      if (suggestions() === null) return;
      patch(index, { status: "loading" });
      try {
        const tags = await suggestTags({ assetId: row.asset._id });
        patch(index, { status: "done", tags, accepted: tags });
      } catch (cause) {
        patch(index, { status: "failed", error: toAppError(cause).message });
      }
    }
  };

  const applySuggestions = async () => {
    const rows = (suggestions() ?? []).filter((row) => row.accepted.length > 0);
    setSuggestions(null);
    await run(t("bulkActions.tagsAdded"), async () => {
      for (const row of rows) {
        await update({ assetId: row.asset._id, tags: [...row.asset.tags, ...row.accepted] });
      }
    });
  };

  return (
    <section
      aria-label={t("bulkActions.selectedAssets")}
      class="sticky top-14 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-brand/30 bg-brand-soft px-3 py-2 shadow-sm backdrop-blur"
    >
      <span class="text-[0.8125rem] font-medium text-brand">
        {t("bulkActions.selected", { count: count() })}
      </span>
      <span class="mx-1 h-4 w-px bg-brand/20" />
      <Show when={canEdit()}>
        <Menu
          onAction={(value) =>
            void run(t("bulkActions.moved"), () =>
              moveMany({
                assetIds: ids(),
                folderId: value === "root" ? null : (value as Id<"assetFolders">),
              }),
            )
          }
        >
          <MenuTrigger data-size="sm">
            <Icon name="arrowRight" />
            {t("bulkActions.moveTo")}
          </MenuTrigger>
          <MenuContent class="max-h-80 min-w-52 overflow-y-auto">
            <MenuItem value="root">
              <Icon name="inbox" />
              {t("common.unfiled")}
            </MenuItem>
            <Show when={(folders.data ?? []).length > 0}>
              <MenuSeparator />
            </Show>
            <For each={folderPaths(folders.data ?? [])}>
              {(folder) => (
                <MenuItem value={folder.id}>
                  <Icon name="folder" />
                  {folder.path}
                </MenuItem>
              )}
            </For>
          </MenuContent>
        </Menu>
        <Menu
          onAction={(value) => {
            setTagDraft([]);
            setTagging(value === "remove" ? "remove" : "add");
          }}
        >
          <MenuTrigger data-size="sm">
            <Icon name="hash" />
            {t("common.tags")}
          </MenuTrigger>
          <MenuContent class="min-w-44">
            <MenuItem value="add">{t("bulkActions.addTags")}</MenuItem>
            <MenuItem value="remove">{t("bulkActions.removeTags")}</MenuItem>
          </MenuContent>
        </Menu>
        <Button size="sm" onClick={() => void suggest()}>
          <Icon name="sparkles" class="text-brand" />
          {t("common.suggestTags")}
        </Button>
      </Show>
      <Show when={canDelete()}>
        <Button
          size="sm"
          variant="ghost"
          class="text-red-600 dark:text-red-400"
          data-agent-confirm={t("bulkActions.deletesTheSelectedFilesFromThe")}
          onClick={async () => {
            if (!(await confirmDelete())) return;
            await run(t("bulkActions.deleted"), async () => {
              await removeMany({ assetIds: ids() });
              props.onClear();
            });
          }}
        >
          <Icon name="trash" />
          {t("common.delete")}
        </Button>
      </Show>
      <Button size="sm" variant="ghost" class="ms-auto" onClick={() => props.onClear()}>
        {t("bulkActions.clearSelection")}
      </Button>

      <Dialog open={tagging() !== null} onOpenChange={(open) => !open && setTagging(null)}>
        <DialogBackdrop />
        <DialogContent class="w-full max-w-md">
          <form
            class="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              const mode = tagging();
              setTagging(null);
              void run(
                mode === "remove" ? t("bulkActions.tagsRemoved") : t("bulkActions.tagsAdded"),
                () =>
                  tagMany({
                    assetIds: ids(),
                    ...(mode === "remove" ? { remove: tagDraft() } : { add: tagDraft() }),
                  }),
              );
            }}
          >
            <div class="flex flex-col gap-1.5">
              <DialogTitle class="text-base font-semibold">
                {tagging() === "remove" ? t("bulkActions.removeTags2") : t("bulkActions.addTags2")}
              </DialogTitle>
              <DialogDescription class="text-[0.8125rem] text-muted">
                {tagging() === "remove"
                  ? t("bulkActions.takesTheseTagsOff", { count: count() })
                  : t("bulkActions.addsTheseTagsToTheirOther", { count: count() })}
              </DialogDescription>
            </div>
            <TagEditor value={tagDraft()} onChange={setTagDraft} />
            <div class="flex justify-end gap-2">
              <DialogClose>{t("common.cancel")}</DialogClose>
              <Button type="submit" variant="solid" disabled={tagDraft().length === 0}>
                {tagging() === "remove" ? t("bulkActions.removeTags2") : t("bulkActions.addTags2")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={suggestions() !== null} onOpenChange={(open) => !open && setSuggestions(null)}>
        <DialogBackdrop />
        <DialogContent class="w-full max-w-xl">
          <div class="flex flex-col gap-4">
            <div class="flex flex-col gap-1.5">
              <DialogTitle class="text-base font-semibold">
                {t("bulkActions.suggestedTags")}
              </DialogTitle>
              <DialogDescription class="text-[0.8125rem] text-muted">
                {t("bulkActions.aiLookedAtEachImageUntick")}
              </DialogDescription>
            </div>
            <Show
              when={(suggestions() ?? []).length > 0}
              fallback={
                <p class="m-0 text-[0.8125rem] text-muted">
                  {t("bulkActions.noneOfTheSelectedAssetsIs")}
                </p>
              }
            >
              <ul
                aria-label={t("common.suggestions")}
                class="m-0 flex max-h-[50vh] list-none flex-col gap-2 overflow-y-auto p-0"
              >
                <For each={suggestions() ?? []}>
                  {(row, index) => (
                    <li class="flex items-start gap-3 rounded-lg border border-line p-2.5">
                      <AssetThumb
                        asset={row.asset}
                        class="size-12 shrink-0 rounded-md ring-1 ring-line"
                      />
                      <div class="flex min-w-0 flex-1 flex-col gap-1.5">
                        <span class="truncate text-[0.8125rem] font-medium">
                          {row.asset.fileName}
                        </span>
                        <Show when={row.status === "done"}>
                          <Show
                            when={row.tags.length > 0}
                            fallback={
                              <span class="text-xs text-muted">{t("bulkActions.noNewTags")}</span>
                            }
                          >
                            <div class="flex flex-wrap gap-1">
                              <For each={row.tags}>
                                {(tag) => {
                                  const on = () => row.accepted.includes(tag);
                                  return (
                                    <button
                                      type="button"
                                      aria-pressed={on() ? "true" : "false"}
                                      class={`inline-flex h-6 items-center gap-1 rounded-md px-2 text-xs font-medium ring-1 ring-inset ${
                                        on()
                                          ? "bg-brand-soft text-brand ring-brand/30"
                                          : "text-muted line-through ring-line"
                                      }`}
                                      onClick={() =>
                                        setSuggestions((list) =>
                                          (list ?? []).map((other, at) =>
                                            at === index()
                                              ? {
                                                  ...other,
                                                  accepted: on()
                                                    ? other.accepted.filter((t) => t !== tag)
                                                    : [...other.accepted, tag],
                                                }
                                              : other,
                                          ),
                                        )
                                      }
                                    >
                                      {tag}
                                    </button>
                                  );
                                }}
                              </For>
                            </div>
                          </Show>
                        </Show>
                        <Show when={row.status === "loading" || row.status === "waiting"}>
                          <span class="flex items-center gap-1.5 text-xs text-muted">
                            <Show when={row.status === "loading"}>
                              <SpinnerIcon class="size-3" />
                            </Show>
                            {row.status === "loading"
                              ? t("bulkActions.lookingAtTheImage")
                              : t("bulkActions.waiting")}
                          </span>
                        </Show>
                        <Show when={row.status === "failed"}>
                          <span role="alert" class="text-xs text-red-600 dark:text-red-400">
                            {row.error}
                          </span>
                        </Show>
                      </div>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
            <div class="flex justify-end gap-2">
              <DialogClose>{t("common.discard")}</DialogClose>
              <Button
                variant="solid"
                disabled={
                  (suggestions() ?? []).some(
                    (row) => row.status === "loading" || row.status === "waiting",
                  ) || !(suggestions() ?? []).some((row) => row.accepted.length > 0)
                }
                onClick={() => void applySuggestions()}
              >
                {t("bulkActions.applyTags")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog controller={confirmDelete.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <div class="flex flex-col gap-4">
            <AlertDialogTitle class="text-lg font-semibold">
              {t("bulkActions.delete", { count: count() })}
            </AlertDialogTitle>
            <AlertDialogDescription class="text-sm text-muted">
              {t("bulkActions.theFilesAreRemovedEntriesThat")}
            </AlertDialogDescription>
            <div class="flex justify-end gap-2">
              <AlertDialogClose>{t("common.cancel")}</AlertDialogClose>
              <AlertDialogClose data-variant="destructive" value="confirm">
                {t("bulkActions.deleteAssets")}
              </AlertDialogClose>
            </div>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
