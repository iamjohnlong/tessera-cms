import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { Button, Icon, IconButton, TextField } from "@tessera/ui";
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
import { createSignal, For, Show } from "solid-js";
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
  "flex h-8 min-w-0 cursor-pointer items-center gap-1.5 rounded-md pr-2 text-[0.8125rem] text-ink outline-none select-none hover:bg-zinc-100 data-[selected]:bg-brand-soft data-[selected]:font-medium data-[selected]:text-brand dark:hover:bg-white/6 data-[drop]:ring-2 data-[drop]:ring-brand data-[drop]:ring-inset";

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
    folderPaths(folders.data ?? []).find((entry) => entry.id === folderId)?.path ?? "the top level";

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
        toast(
          payload.assets.length === 1 ? "Asset moved" : `${payload.assets.length} assets moved`,
          { description: target ? `To ${pathOf(target)}` : "Out of folders" },
        );
      } else if (payload.folder !== target) {
        await move({ folderId: payload.folder, parentId: target });
        toast("Folder moved", {
          description: target ? `Into ${pathOf(target)}` : "To the top level",
        });
      }
    } catch (cause) {
      toast("Couldn't move it", { description: toAppError(cause).message });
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
      toast("Folder deleted", { description: folder.name });
    } catch (cause) {
      toast("Couldn't delete the folder", { description: toAppError(cause).message });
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
    <nav aria-label="Folders" class="flex min-w-0 flex-col gap-1">
      <div class="flex h-8 items-center justify-between gap-2 pl-2">
        <h2 class="text-xs font-semibold tracking-wide text-muted uppercase">Folders</h2>
        <Show when={canEdit()}>
          <div class="flex items-center">
            <IconButton
              icon="plus"
              label={selected() ? `New folder in ${selected()?.name}` : "New folder"}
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
                        toast("Couldn't move the folder", {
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
                    aria-label={`Folder actions for ${folder().name}`}
                    title="Folder actions"
                  >
                    <Icon name="ellipsis" />
                  </MenuTrigger>
                  <MenuContent align="end" class="min-w-48">
                    <MenuItem value="rename">
                      <Icon name="pencil" />
                      Rename…
                    </MenuItem>
                    <MenuItem value="child">
                      <Icon name="plus" />
                      New subfolder…
                    </MenuItem>
                    <Show when={folder().parentId}>
                      <MenuItem value="top">
                        <Icon name="arrowUp" />
                        Move to top level
                      </MenuItem>
                    </Show>
                    <MenuSeparator />
                    <MenuItem
                      value="delete"
                      data-agent-confirm="Deletes this folder; its files move up a level"
                      class="text-red-600 dark:text-red-400"
                    >
                      <Icon name="trash" />
                      Delete folder…
                    </MenuItem>
                  </MenuContent>
                </Menu>
              )}
            </Show>
          </div>
        </Show>
      </div>
      <Tree
        aria-label="Asset folders"
        value={props.value}
        onValueChange={(value) => value && props.onChange(value as FolderFilter)}
        expanded={expanded()}
        onExpandedChange={(next) => setExpanded(next)}
        expandOnPress={false}
        class="flex flex-col gap-px"
      >
        <TreeItem value="all" label="All assets">
          <TreeItemLabel class={`${ROW_CLASS} pl-1.5`} {...dropProps("all", null)}>
            <Icon name="layoutGrid" class="size-4 shrink-0 text-muted" />
            All assets
          </TreeItemLabel>
        </TreeItem>
        <TreeItem value="root" label="Unfiled">
          <TreeItemLabel class={`${ROW_CLASS} pl-1.5`} {...dropProps("root", null)}>
            <Icon name="inbox" class="size-4 shrink-0 text-muted" />
            Unfiled
          </TreeItemLabel>
        </TreeItem>
        <Nodes nodes={tree()} />
      </Tree>
      <Show when={(folders.data?.length ?? 0) === 0}>
        <p class="m-0 px-2 py-1.5 text-xs text-muted">
          {canEdit()
            ? "No folders yet. Add one with +, then drag files onto it."
            : "No folders yet."}
        </p>
      </Show>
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
                if (current?.kind === "rename") return "Rename folder";
                return current?.parentId
                  ? `New folder in ${pathOf(current.parentId)}`
                  : "New folder";
              })()}
            </DialogTitle>
            <TextField
              label="Name"
              value={name()}
              onValueChange={setName}
              error={error() ?? undefined}
            />
            <div class="flex justify-end gap-2">
              <DialogClose>Cancel</DialogClose>
              <Button type="submit" variant="solid" disabled={!name().trim()}>
                {dialog()?.kind === "rename" ? "Rename" : "Create folder"}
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
              Delete “{selected()?.name}”?
            </AlertDialogTitle>
            <AlertDialogDescription class="text-sm text-muted">
              Its files and subfolders move up to {pathOf(selected()?.parentId)}. No files are
              deleted.
            </AlertDialogDescription>
            <div class="flex justify-end gap-2">
              <AlertDialogClose>Cancel</AlertDialogClose>
              <AlertDialogClose data-variant="destructive" value="confirm">
                Delete folder
              </AlertDialogClose>
            </div>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </nav>
  );
}
