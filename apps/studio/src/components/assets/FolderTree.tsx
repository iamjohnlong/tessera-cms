import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { Button, Icon, IconButton, Skeleton, TextField } from "@tessera-cms/ui";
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
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { Tree, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel } from "@ui-sdk/solid/tree";
import type { FunctionReturnType } from "convex/server";
import { createSignal, For, Loading, Show } from "solid-js";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { ASSET_DRAG_TYPE, FOLDER_DRAG_TYPE, type FolderFilter } from "./filters";

export type FolderRow = FunctionReturnType<typeof api.assetFolders.list>[number];

interface FolderNode {
  folder: FolderRow;
  path: string;
  children: FolderNode[];
}

/** The name dialog: a new folder (in `parentId`, or the top level), or renaming one. */
type FolderDialog =
  | { kind: "create"; parentId?: Id<"assetFolders"> | undefined }
  | { kind: "rename"; folder: FolderRow };

/** The folders as a tree, siblings by name. */
function buildTree(folders: readonly FolderRow[]): FolderNode[] {
  const childrenOf = (parentId: Id<"assetFolders"> | undefined, prefix: string): FolderNode[] =>
    folders
      .filter((folder) => folder.parentId === parentId)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((folder) => {
        const path = prefix ? `${prefix}/${folder.name}` : folder.name;
        return { folder, path, children: childrenOf(folder._id, path) };
      });
  return childrenOf(undefined, "");
}

/** Every folder with its path, in tree order: for "Move to" lists. */
export function folderPaths(
  folders: readonly FolderRow[],
): { id: Id<"assetFolders">; path: string }[] {
  const flatten = (nodes: FolderNode[]): { id: Id<"assetFolders">; path: string }[] =>
    nodes.flatMap((node) => [{ id: node.folder._id, path: node.path }, ...flatten(node.children)]);
  return flatten(buildTree(folders));
}

/** The environment's folders; read inside `<Loading>`. */
export function useFolders() {
  const workspace = useWorkspace();
  return useQuery(() =>
    convexQuery(api.assetFolders.list, { environmentId: workspace().environment._id }),
  );
}

/** What a drop carries: asset ids, or a folder id. */
function dropped(
  event: DragEvent,
): { assets: Id<"assets">[] } | { folder: Id<"assetFolders"> } | null {
  const assets = event.dataTransfer?.getData(ASSET_DRAG_TYPE);
  if (assets) return { assets: JSON.parse(assets) };
  const folder = event.dataTransfer?.getData(FOLDER_DRAG_TYPE);
  return folder ? { folder: folder as Id<"assetFolders"> } : null;
}

const accepts = (event: DragEvent) =>
  event.dataTransfer?.types.includes(ASSET_DRAG_TYPE) ||
  event.dataTransfer?.types.includes(FOLDER_DRAG_TYPE);

const ROW_CLASS =
  "flex h-8 min-w-0 cursor-pointer items-center gap-1.5 rounded-md pe-2 text-[0.8125rem] text-ink outline-none select-none hover:bg-zinc-100 data-[selected]:bg-brand-soft data-[selected]:font-medium data-[selected]:text-brand dark:hover:bg-white/6 data-[drop]:ring-2 data-[drop]:ring-brand data-[drop]:ring-inset";

/**
 * The library's folder sidebar (AST-04): All assets, Unfiled and the folder tree. Choosing a
 * row filters the library; dropping assets on a row moves them there, and dropping a folder on
 * another nests it. The ⋯ menu renames, nests, moves up or deletes the chosen folder.
 */
export function FolderTree(props: {
  value: FolderFilter;
  onChange: (folder: FolderFilter) => void;
}) {
  const workspace = useWorkspace();
  const folders = useFolders();
  const canEdit = () => workspace().permissions.includes("content:update");
  const create = useConvexMutation(api.assetFolders.create);
  const rename = useConvexMutation(api.assetFolders.rename);
  const move = useConvexMutation(api.assetFolders.move);
  const remove = useConvexMutation(api.assetFolders.remove);
  const moveAssets = useConvexMutation(api.assets.moveMany);
  const confirmDelete = createConfirm();
  const [dialog, setDialog] = createSignal<FolderDialog | null>(null);
  const [name, setName] = createSignal("");
  const [error, setError] = createSignal<string | null>(null);
  const [dropTarget, setDropTarget] = createSignal<string | null>(null);
  const [expanded, setExpanded] = createSignal<string[]>([]);

  const tree = () => buildTree(folders.data ?? []);
  const selected = () =>
    props.value === "all" || props.value === "root"
      ? null
      : ((folders.data ?? []).find((folder) => folder._id === props.value) ?? null);
  const pathOf = (folderId: Id<"assetFolders"> | undefined) =>
    folderPaths(folders.data ?? []).find((entry) => entry.id === folderId)?.path ??
    t("folderTree.theTopLevel");

  const openDialog = (next: FolderDialog) => {
    setName(next.kind === "rename" ? next.folder.name : "");
    setError(null);
    setDialog(next);
  };

  const submit = async () => {
    const current = dialog();
    if (!current) return;
    try {
      if (current.kind === "create") {
        const folderId = await create({
          environmentId: workspace().environment._id,
          name: name(),
          ...(current.parentId ? { parentId: current.parentId } : {}),
        });
        if (current.parentId)
          setExpanded((list) => [...new Set([...list, current.parentId ?? ""])]);
        props.onChange(folderId);
      } else {
        await rename({ folderId: current.folder._id, name: name() });
      }
      setDialog(null);
    } catch (cause) {
      setError(toAppError(cause).message);
    }
  };

  const onDrop = async (event: DragEvent, target: Id<"assetFolders"> | null) => {
    setDropTarget(null);
    const payload = dropped(event);
    if (!payload || !canEdit()) return;
    event.preventDefault();
    try {
      if ("assets" in payload) {
        await moveAssets({ assetIds: payload.assets, folderId: target });
        toast(t("folderTree.assetsMoved", { count: payload.assets.length }), {
          description: target
            ? t("folderTree.to", { path: pathOf(target) })
            : t("folderTree.outOfFolders"),
        });
      } else if (payload.folder !== target) {
        await move({ folderId: payload.folder, parentId: target });
        toast(t("folderTree.folderMoved"), {
          description: target
            ? t("folderTree.into", { path: pathOf(target) })
            : t("folderTree.toTheTopLevel"),
        });
      }
    } catch (cause) {
      toast(t("folderTree.couldntMoveIt"), { description: toAppError(cause).message });
    }
  };

  /** Drag handlers making a row a drop target for assets and folders. */
  const dropProps = (key: string, target: Id<"assetFolders"> | null) => ({
    "data-drop": dropTarget() === key ? "" : undefined,
    onDragOver: (event: DragEvent) => {
      if (!canEdit() || !accepts(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      setDropTarget(key);
    },
    onDragLeave: () => setDropTarget((current) => (current === key ? null : current)),
    onDrop: (event: DragEvent) => {
      // Moves, not uploads: the page's file drop target mustn't see it.
      event.stopPropagation();
      void onDrop(event, target);
    },
  });

  const deleteFolder = async (folder: FolderRow) => {
    if (!(await confirmDelete())) return;
    try {
      await remove({ folderId: folder._id, moveContentsUp: true });
      props.onChange(folder.parentId ?? "all");
      toast(t("folderTree.folderDeleted"), { description: folder.name });
    } catch (cause) {
      toast(t("folderTree.couldntDeleteTheFolder"), { description: toAppError(cause).message });
    }
  };

  const Nodes = (nodeProps: { nodes: FolderNode[] }) => (
    <For each={nodeProps.nodes}>
      {(node) => (
        <TreeItem
          value={node.folder._id}
          branch={node.children.length > 0}
          label={node.folder.name}
        >
          <TreeItemLabel
            class={ROW_CLASS}
            style={{ "padding-left": `calc(var(--tree-level) * 0.75rem)` }}
            draggable={canEdit() ? "true" : undefined}
            onDragStart={(event: DragEvent) => {
              event.dataTransfer?.setData(FOLDER_DRAG_TYPE, node.folder._id);
              event.dataTransfer?.setData("text/plain", node.path);
            }}
            {...dropProps(node.folder._id, node.folder._id)}
          >
            <Show when={node.children.length > 0} fallback={<span class="size-4 shrink-0" />}>
              <TreeItemIndicator class="flex size-4 shrink-0 items-center justify-center text-muted transition-transform data-[expanded]:rotate-90">
                <Icon name="chevronRight" class="size-3.5" />
              </TreeItemIndicator>
            </Show>
            <Icon name="folder" class="size-4 shrink-0 text-muted" />
            <span class="truncate">{node.folder.name}</span>
          </TreeItemLabel>
          <Show when={node.children.length > 0}>
            <TreeGroup>
              <Nodes nodes={node.children} />
            </TreeGroup>
          </Show>
        </TreeItem>
      )}
    </For>
  );

  return (
    <nav aria-label={t("folderTree.folders")} class="flex min-w-0 flex-col gap-1">
      <div class="flex h-8 items-center justify-between gap-2 ps-2">
        <h2 class="text-xs font-semibold tracking-wide text-muted uppercase">
          {t("folderTree.folders")}
        </h2>
        <Show when={canEdit()}>
          <div class="flex items-center">
            <IconButton
              icon="plus"
              label={
                selected()
                  ? t("folderTree.newFolderIn", { name: selected()?.name })
                  : t("folderTree.newFolder")
              }
              variant="ghost"
              size="sm"
              onClick={() =>
                openDialog({ kind: "create", ...(selected() ? { parentId: selected()?._id } : {}) })
              }
            />
            <Show when={selected()}>
              {(folder) => (
                <Menu
                  onAction={(value) => {
                    if (value === "rename") openDialog({ kind: "rename", folder: folder() });
                    if (value === "child") openDialog({ kind: "create", parentId: folder()._id });
                    if (value === "top") {
                      void move({ folderId: folder()._id, parentId: null }).catch((cause) =>
                        toast(t("folderTree.couldntMoveTheFolder"), {
                          description: toAppError(cause).message,
                        }),
                      );
                    }
                    if (value === "delete") void deleteFolder(folder());
                  }}
                >
                  <MenuTrigger
                    data-icon-only=""
                    data-size="sm"
                    data-variant="ghost"
                    aria-label={t("folderTree.folderActionsFor", { name: folder().name })}
                    title={t("folderTree.folderActions")}
                  >
                    <Icon name="ellipsis" />
                  </MenuTrigger>
                  <MenuContent align="end" class="min-w-48">
                    <MenuItem value="rename">
                      <Icon name="pencil" />
                      {t("common.rename")}
                    </MenuItem>
                    <MenuItem value="child">
                      <Icon name="plus" />
                      {t("folderTree.newSubfolder")}
                    </MenuItem>
                    <Show when={folder().parentId}>
                      <MenuItem value="top">
                        <Icon name="arrowUp" />
                        {t("folderTree.moveToTopLevel")}
                      </MenuItem>
                    </Show>
                    <MenuSeparator />
                    <MenuItem
                      value="delete"
                      data-agent-confirm={t("folderTree.deletesThisFolderItsFilesMove")}
                      class="text-red-600 dark:text-red-400"
                    >
                      <Icon name="trash" />
                      {t("folderTree.deleteFolder")}
                    </MenuItem>
                  </MenuContent>
                </Menu>
              )}
            </Show>
          </div>
        </Show>
      </div>
      <Tree
        aria-label={t("folderTree.assetFolders")}
        value={props.value}
        onValueChange={(value) => value && props.onChange(value as FolderFilter)}
        expanded={expanded()}
        onExpandedChange={(next) => setExpanded(next)}
        expandOnPress={false}
        class="flex flex-col gap-px"
      >
        <TreeItem value="all" label={t("folderTree.allAssets")}>
          <TreeItemLabel class={`${ROW_CLASS} ps-1.5`} {...dropProps("all", null)}>
            <Icon name="layoutGrid" class="size-4 shrink-0 text-muted" />
            {t("folderTree.allAssets")}
          </TreeItemLabel>
        </TreeItem>
        <TreeItem value="root" label={t("common.unfiled")}>
          <TreeItemLabel class={`${ROW_CLASS} ps-1.5`} {...dropProps("root", null)}>
            <Icon name="inbox" class="size-4 shrink-0 text-muted" />
            {t("common.unfiled")}
          </TreeItemLabel>
        </TreeItem>
        {/* The folders load in place; "All assets" and "Unfiled" don't wait for them. */}
        <Loading fallback={null}>
          <Nodes nodes={tree()} />
        </Loading>
      </Tree>
      <Loading
        fallback={
          <div class="flex flex-col px-2 py-1.5" aria-hidden="true">
            <Skeleton class="my-0.5 h-3 w-40" />
            <Skeleton class="my-0.5 h-3 w-24" />
          </div>
        }
      >
        <Show when={(folders.data?.length ?? 0) === 0}>
          <p class="m-0 px-2 py-1.5 text-xs text-muted">
            {canEdit() ? t("folderTree.noFoldersYetAddOneWith") : t("folderTree.noFoldersYet")}
          </p>
        </Show>
      </Loading>
      <Dialog open={dialog() !== null} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogBackdrop />
        <DialogContent class="w-full max-w-sm">
          <form
            class="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <DialogTitle class="text-base font-semibold">
              {(() => {
                const current = dialog();
                if (current?.kind === "rename") return t("folderTree.renameFolder");
                return current?.parentId
                  ? t("folderTree.newFolderIn2", { path: pathOf(current.parentId) })
                  : t("folderTree.newFolder");
              })()}
            </DialogTitle>
            <TextField
              label={t("common.name")}
              value={name()}
              onValueChange={setName}
              error={error() ?? undefined}
            />
            <div class="flex justify-end gap-2">
              <DialogClose>{t("common.cancel")}</DialogClose>
              <Button type="submit" variant="solid" disabled={!name().trim()}>
                {dialog()?.kind === "rename"
                  ? t("folderTree.rename")
                  : t("folderTree.createFolder")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog controller={confirmDelete.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <div class="flex flex-col gap-4">
            <AlertDialogTitle class="text-lg font-semibold">
              {t("folderTree.delete", { name: selected()?.name })}
            </AlertDialogTitle>
            <AlertDialogDescription class="text-sm text-muted">
              {t("folderTree.itsFilesAndSubfoldersMoveUp", { path: pathOf(selected()?.parentId) })}
            </AlertDialogDescription>
            <div class="flex justify-end gap-2">
              <AlertDialogClose>{t("common.cancel")}</AlertDialogClose>
              <AlertDialogClose data-variant="destructive" value="confirm">
                {t("folderTree.deleteFolder2")}
              </AlertDialogClose>
            </div>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </nav>
  );
}
