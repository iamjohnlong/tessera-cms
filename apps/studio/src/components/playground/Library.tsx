import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import {
  Badge,
  Button,
  EmptyState,
  Icon,
  RelativeTime,
  SwitchField,
  TextAreaField,
  TextField,
} from "@tessera/ui";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { Menu, MenuContent, MenuItem, MenuItemIcon, MenuTrigger } from "@ui-sdk/solid/menu";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/solid/tabs";
import { toast } from "@ui-sdk/solid/toast";
import { createEffect, createMemo, createSignal, For, Loading, Show } from "solid-js";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import {
  ENDPOINT_LABELS,
  type HistoryItem,
  type Identity,
  type SavedQuery,
  type SavedRequest,
} from "./model";

const TAB_CLASS =
  "flex-1 border-b-2 border-transparent px-2 py-2 text-xs font-medium text-muted outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-brand data-[selected]:border-brand data-[selected]:text-ink";
const ROW_CLASS =
  "group/row flex min-w-0 items-center gap-1 rounded-md hover:bg-zinc-100 dark:hover:bg-white/6";
const ROW_BUTTON_CLASS =
  "flex min-w-0 flex-1 flex-col items-start gap-0.5 rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-brand";

const RAN_AS: Record<Identity["kind"], string> = {
  session: "As you",
  token: "As a token",
  public: "As public",
};

/**
 * The playground's sidebar: the project's saved queries (shared ones and your own) with search,
 * and this browser's run history.
 */
export function Library(props: {
  saved: SavedQuery[];
  /** The saved query open in the editors. */
  activeId: string | null;
  history: HistoryItem[];
  canShare: boolean;
  onOpenSaved: (query: SavedQuery) => void;
  onOpenHistory: (item: HistoryItem) => void;
  onClearHistory: () => void;
  onRestore: (request: SavedRequest) => void;
  /** The shareable link of a saved query. */
  linkOf: (query: SavedQuery) => string;
}) {
  const update = useConvexMutation(api.savedQueries.update);
  const remove = useConvexMutation(api.savedQueries.remove);
  const [search, setSearch] = createSignal("");
  const [editing, setEditing] = createSignal<SavedQuery | null>(null);
  const [versionsOf, setVersionsOf] = createSignal<SavedQuery | null>(null);

  const groups = createMemo(() => {
    const needle = search().trim().toLowerCase();
    const matching = props.saved.filter(
      (query) =>
        !needle ||
        [query.name, query.description ?? "", query.folder ?? "", ...query.tags].some((text) =>
          text.toLowerCase().includes(needle),
        ),
    );
    const folders = new Map<string, SavedQuery[]>();
    for (const query of matching) {
      const folder = query.folder ?? "";
      folders.set(folder, [...(folders.get(folder) ?? []), query]);
    }
    return [...folders].map(([folder, queries]) => ({ folder, queries }));
  });

  const share = async (query: SavedQuery, shared: boolean) => {
    try {
      await update({ savedQueryId: query._id, shared });
      toast(shared ? "Shared with the project" : "Made personal", { description: query.name });
    } catch (cause) {
      toast("Couldn't change it", { description: toAppError(cause).message });
    }
  };

  return (
    <Tabs<"saved" | "history"> defaultValue="saved" class="flex min-h-0 flex-1 flex-col">
      <TabsList aria-label="Library" class="flex shrink-0 border-b border-line px-1">
        <TabsTab value="saved" class={TAB_CLASS}>
          Saved
        </TabsTab>
        <TabsTab value="history" class={TAB_CLASS}>
          History
        </TabsTab>
      </TabsList>
      <TabsPanel value="saved" class="flex min-h-0 flex-1 flex-col">
        <label class="relative m-2 flex shrink-0 items-center">
          <Icon name="search" class="pointer-events-none absolute left-2 size-3.5 text-muted" />
          <span class="sr-only">Search saved queries</span>
          <input
            type="search"
            value={search()}
            onInput={(event) => setSearch(event.currentTarget.value)}
            placeholder="Search saved queries"
            class="h-7 w-full min-w-0 rounded-md border border-line bg-surface pr-2 pl-7 text-[0.8125rem] outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-brand"
          />
        </label>
        <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
          <Show
            when={groups().length > 0}
            fallback={
              <Show
                when={props.saved.length === 0}
                fallback={
                  <p class="m-0 px-2 py-3 text-[0.8125rem] text-muted">No saved query matches.</p>
                }
              >
                <EmptyState
                  icon="star"
                  title="No saved queries yet"
                  description="Save the open request to find it here, for yourself or shared with the project."
                />
              </Show>
            }
          >
            <For each={groups()}>
              {(group) => (
                <section aria-label={group.folder || "Without a folder"} class="flex flex-col">
                  <Show when={group.folder}>
                    <h3 class="m-0 flex items-center gap-1.5 px-2 pt-3 pb-1 text-xs font-semibold text-muted">
                      <Icon name="box" class="size-3.5" />
                      <span class="min-w-0 truncate" title={group.folder}>
                        {group.folder}
                      </span>
                    </h3>
                  </Show>
                  <ul aria-label="Saved queries" class="m-0 flex list-none flex-col p-0">
                    <For each={group.queries}>
                      {(query) => (
                        <li
                          class={`${ROW_CLASS} ${query._id === props.activeId ? "bg-brand-soft" : ""}`}
                        >
                          <button
                            type="button"
                            class={ROW_BUTTON_CLASS}
                            aria-current={query._id === props.activeId ? "true" : undefined}
                            title={query.description ?? query.name}
                            onClick={() => props.onOpenSaved(query)}
                          >
                            <span class="flex w-full min-w-0 items-center gap-1.5">
                              <span class="min-w-0 truncate text-[0.8125rem] font-medium">
                                {query.name}
                              </span>
                              <Show when={query.shared}>
                                <Badge tone="info">Shared</Badge>
                              </Show>
                            </span>
                            <span class="w-full truncate text-xs text-muted">
                              {ENDPOINT_LABELS[query.request.endpoint]}
                              <Show when={query.tags.length > 0}> · {query.tags.join(", ")}</Show>
                            </span>
                          </button>
                          <Menu>
                            <MenuTrigger
                              data-variant="ghost"
                              data-size="sm"
                              aria-label={`Actions for ${query.name}`}
                              class="mr-1 size-7 shrink-0 p-0"
                            >
                              <Icon name="ellipsis" class="size-4" />
                            </MenuTrigger>
                            <MenuContent align="end" class="min-w-48">
                              <MenuItem
                                onSelect={() => {
                                  void navigator.clipboard.writeText(props.linkOf(query));
                                  toast("Link copied", {
                                    description: query.shared
                                      ? "Anyone in the project can open it."
                                      : "Only you can open it: share the query to let others.",
                                  });
                                }}
                              >
                                <MenuItemIcon>
                                  <Icon name="link" class="size-4" />
                                </MenuItemIcon>
                                Copy link
                              </MenuItem>
                              <MenuItem onSelect={() => setVersionsOf(query)}>
                                <MenuItemIcon>
                                  <Icon name="history" class="size-4" />
                                </MenuItemIcon>
                                Versions…
                              </MenuItem>
                              <Show when={query.editable}>
                                <MenuItem onSelect={() => setEditing(query)}>
                                  <MenuItemIcon>
                                    <Icon name="pencil" class="size-4" />
                                  </MenuItemIcon>
                                  Edit details…
                                </MenuItem>
                              </Show>
                              <Show when={props.canShare}>
                                <MenuItem onSelect={() => void share(query, !query.shared)}>
                                  <MenuItemIcon>
                                    <Icon name="users" class="size-4" />
                                  </MenuItemIcon>
                                  {query.shared ? "Make personal" : "Share with the project"}
                                </MenuItem>
                              </Show>
                              <Show when={query.editable}>
                                <MenuItem
                                  data-agent-confirm="Deletes this saved query"
                                  onSelect={() =>
                                    void remove({ savedQueryId: query._id }).then(
                                      () =>
                                        toast("Saved query deleted", { description: query.name }),
                                      (cause) =>
                                        toast("Couldn't delete it", {
                                          description: toAppError(cause).message,
                                        }),
                                    )
                                  }
                                >
                                  <MenuItemIcon>
                                    <Icon name="trash" class="size-4" />
                                  </MenuItemIcon>
                                  Delete
                                </MenuItem>
                              </Show>
                            </MenuContent>
                          </Menu>
                        </li>
                      )}
                    </For>
                  </ul>
                </section>
              )}
            </For>
          </Show>
        </div>
      </TabsPanel>
      <TabsPanel value="history" class="flex min-h-0 flex-1 flex-col">
        <div class="min-h-0 flex-1 overflow-y-auto p-2 pb-4">
          <Show
            when={props.history.length > 0}
            fallback={
              <EmptyState
                icon="history"
                title="Nothing run yet"
                description="Requests you run are kept in this browser, newest first."
              />
            }
          >
            <ul aria-label="History" class="m-0 flex list-none flex-col p-0">
              <For each={props.history}>
                {(item) => (
                  <li class={ROW_CLASS}>
                    <button
                      type="button"
                      class={ROW_BUTTON_CLASS}
                      onClick={() => props.onOpenHistory(item)}
                    >
                      <span class="w-full truncate font-mono text-xs" title={item.title}>
                        {item.title}
                      </span>
                      <span class="flex w-full min-w-0 items-center gap-1 text-xs text-muted">
                        <span class="truncate">{ENDPOINT_LABELS[item.endpoint]}</span>
                        <span aria-hidden="true">·</span>
                        <span class="shrink-0">{RAN_AS[item.ranAs]}</span>
                        <span aria-hidden="true">·</span>
                        <RelativeTime time={item.at} class="shrink-0" />
                      </span>
                    </button>
                  </li>
                )}
              </For>
            </ul>
            <Button
              size="sm"
              variant="ghost"
              class="mt-2 self-start"
              onClick={props.onClearHistory}
            >
              Clear history
            </Button>
          </Show>
        </div>
      </TabsPanel>
      <SaveQueryDialog
        open={editing() !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        existing={editing()}
        canShare={props.canShare}
      />
      <Dialog open={versionsOf() !== null} onOpenChange={(open) => !open && setVersionsOf(null)}>
        <DialogBackdrop />
        <DialogContent class="flex max-h-[min(36rem,85svh)] w-full max-w-lg flex-col gap-0 p-0">
          <div class="flex shrink-0 flex-col gap-1 border-b border-line px-5 py-4">
            <DialogTitle class="text-base font-semibold">Versions</DialogTitle>
            <DialogDescription class="text-[0.8125rem] text-muted">
              Earlier requests of this saved query. Restoring one loads it into the editors; save to
              keep it.
            </DialogDescription>
          </div>
          <div class="min-h-0 flex-1 overflow-y-auto px-5 py-3">
            <Show when={versionsOf()}>
              {(query) => (
                <Loading fallback={<p class="m-0 text-[0.8125rem] text-muted">Loading…</p>}>
                  <Versions
                    query={query()}
                    onRestore={(request) => {
                      props.onRestore(request);
                      setVersionsOf(null);
                    }}
                  />
                </Loading>
              )}
            </Show>
          </div>
          <div class="flex shrink-0 justify-end border-t border-line px-5 py-3">
            <DialogClose>Close</DialogClose>
          </div>
        </DialogContent>
      </Dialog>
    </Tabs>
  );
}

function Versions(props: { query: SavedQuery; onRestore: (request: SavedRequest) => void }) {
  const versions = useQuery(() =>
    convexQuery(api.savedQueries.versions, { savedQueryId: props.query._id }),
  );
  return (
    <Show
      when={versions.data.length > 0}
      fallback={
        <p class="m-0 text-[0.8125rem] text-muted">
          No earlier versions: the request hasn't changed since it was saved.
        </p>
      }
    >
      <ul aria-label="Versions" class="m-0 flex list-none flex-col gap-2 p-0">
        <For each={versions.data}>
          {(version) => (
            <li class="flex min-w-0 items-start gap-3 rounded-lg border border-line p-2.5">
              <div class="flex min-w-0 flex-1 flex-col gap-1">
                <span class="flex items-center gap-1.5 text-xs text-muted">
                  <span class="font-medium text-ink">Revision {version.revision}</span>
                  <span aria-hidden="true">·</span>
                  <RelativeTime time={version.savedAt} />
                  <Show when={version.savedBy}>
                    <span aria-hidden="true">·</span>
                    <span class="truncate">{version.savedBy}</span>
                  </Show>
                </span>
                <pre class="m-0 max-h-24 overflow-hidden font-mono text-xs whitespace-pre-wrap text-muted">
                  {version.request.rest
                    ? `${version.request.rest.method} ${version.request.rest.path}`
                    : version.request.query}
                </pre>
              </div>
              <Button
                size="sm"
                aria-label={`Restore revision ${version.revision}`}
                onClick={() => props.onRestore(version.request)}
              >
                Restore
              </Button>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

/**
 * Saves the open request as a new saved query (`request` set), or edits the name, description,
 * folder, tags and sharing of an existing one.
 */
export function SaveQueryDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existing: SavedQuery | null;
  canShare: boolean;
  projectId?: Id<"projects">;
  request?: () => SavedRequest;
  suggestedName?: string;
  onSaved?: (savedQueryId: SavedQuery["_id"]) => void;
}) {
  const create = useConvexMutation(api.savedQueries.create);
  const update = useConvexMutation(api.savedQueries.update);
  const [name, setName] = createSignal("");
  const [description, setDescription] = createSignal("");
  const [folder, setFolder] = createSignal("");
  const [tags, setTags] = createSignal("");
  const [shared, setShared] = createSignal(false);
  const [error, setError] = createSignal<{ field?: string; message: string } | null>(null);
  const [saving, setSaving] = createSignal(false);

  createEffect(
    () => ({ open: props.open, existing: props.existing }),
    ({ open, existing }) => {
      if (!open) return;
      setName(existing?.name ?? props.suggestedName ?? "");
      setDescription(existing?.description ?? "");
      setFolder(existing?.folder ?? "");
      setTags(existing?.tags.join(", ") ?? "");
      setShared(existing?.shared ?? false);
      setError(null);
    },
  );

  const save = async () => {
    setError(null);
    setSaving(true);
    const details = {
      name: name(),
      tags: tags()
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      shared: shared(),
    };
    try {
      if (props.existing) {
        await update({
          savedQueryId: props.existing._id,
          ...details,
          description: description().trim() || null,
          folder: folder().trim() || null,
        });
        toast("Saved query updated", { description: name() });
      } else if (props.projectId && props.request) {
        const savedQueryId = await create({
          projectId: props.projectId,
          ...details,
          ...(description().trim() ? { description: description() } : {}),
          ...(folder().trim() ? { folder: folder() } : {}),
          request: props.request(),
        });
        toast("Query saved", { description: name() });
        props.onSaved?.(savedQueryId);
      }
      props.onOpenChange(false);
    } catch (cause) {
      const failure = toAppError(cause);
      const details: unknown = failure.details;
      setError({
        message: failure.message,
        ...(typeof details === "object" &&
        details !== null &&
        "field" in details &&
        typeof details.field === "string"
          ? { field: details.field }
          : {}),
      });
    } finally {
      setSaving(false);
    }
  };
  const errorFor = (field: string) => (error()?.field === field ? error()?.message : undefined);
  const general = () => {
    const current = error();
    return current && !["name", "description", "folder", "tags"].includes(current.field ?? "")
      ? current.message
      : null;
  };

  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent class="flex max-h-[min(40rem,90svh)] w-full max-w-md flex-col gap-0 p-0">
        <div class="flex shrink-0 flex-col gap-1 border-b border-line px-5 py-4">
          <DialogTitle class="text-base font-semibold">
            {props.existing ? "Edit saved query" : "Save query"}
          </DialogTitle>
          <DialogDescription class="text-[0.8125rem] text-muted">
            The request, its variables, headers and read context are saved. Who runs it never is:
            tokens stay out.
          </DialogDescription>
        </div>
        <form
          class="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
            <TextField
              label="Name"
              required
              value={name()}
              onValueChange={setName}
              error={errorFor("name")}
            />
            <TextAreaField
              label="Description"
              rows={2}
              value={description()}
              onValueChange={setDescription}
              error={errorFor("description")}
            />
            <TextField
              label="Folder"
              placeholder="e.g. Blog"
              value={folder()}
              onValueChange={setFolder}
              error={errorFor("folder")}
            />
            <TextField
              label="Tags"
              description="Separate tags with commas."
              value={tags()}
              onValueChange={setTags}
              error={errorFor("tags")}
            />
            <Show
              when={props.canShare}
              fallback={
                <p class="m-0 text-xs text-muted">
                  Only you will see it. Sharing queries with the project takes the Change settings
                  permission.
                </p>
              }
            >
              <SwitchField
                label="Share with the project"
                description="Everyone who can read content sees and runs it."
                checked={shared()}
                onCheckedChange={setShared}
              />
            </Show>
            <Show when={general()}>
              {(message) => (
                <p class="m-0 text-[0.8125rem] text-red-600 dark:text-red-400" role="alert">
                  {message()}
                </p>
              )}
            </Show>
          </div>
          <div class="flex shrink-0 justify-end gap-2 border-t border-line px-5 py-3">
            <DialogClose>Cancel</DialogClose>
            <Button type="submit" variant="solid" disabled={saving() || !name().trim()}>
              {props.existing ? "Save details" : "Save query"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
