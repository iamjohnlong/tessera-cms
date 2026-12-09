import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { createFileRoute, Link } from "@tanstack/solid-router";
import { convexQuery, createPaginatedQuery, useConvexMutation } from "@tessera/convex-solid";
import { defaultViewConfig, FILTER_OPS, type ModelDef, type ViewConfig } from "@tessera/core";
import {
  Button,
  Card,
  EmptyState,
  Icon,
  Page,
  PageHeader,
  Skeleton,
  TextField,
  Toolbar,
} from "@tessera/ui";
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
  createDialogController,
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  type DialogController,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { Input } from "@ui-sdk/solid/input";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionArgs } from "convex/server";
import { createSignal, For, Loading, Match, Show, Switch } from "solid-js";
import { z } from "zod";
import { ModelActivityButton } from "~/components/collaboration/activity";
import { useVisibleModel } from "~/components/entries/contentAccess";
import { EntryTemplatesMenu } from "~/components/entries/EntryTemplatesMenu";
import { ModelFreezeBanner } from "~/components/freeze/Freeze";
import { EntryTree } from "~/components/hierarchy/EntryTree";
import { StageSwitch } from "~/components/stages/StageSwitch";
import { BulkActions } from "~/components/table/BulkActions";
import { EntryTable, EntryTableSkeleton } from "~/components/table/EntryTable";
import {
  ColumnsControl,
  columnLabel,
  FiltersControl,
  SaveViewControl,
  SortControl,
  type View,
  ViewMenu,
  ViewTabs,
} from "~/components/table/ViewControls";
import { api, type Id } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { flags } from "~/lib/flags";
import { useWorkspace } from "~/lib/workspace";

/** Unsaved table settings travel in the URL, so a reload or a shared link keeps them. */
const configSchema = z.object({
  columns: z.array(z.string()),
  filters: z.array(
    z.object({
      field: z.string(),
      op: z.enum(FILTER_OPS),
      value: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
    }),
  ),
  sort: z.object({ field: z.string(), direction: z.enum(["asc", "desc"]) }),
});

const searchSchema = z.object({
  /** DRAFT, PUBLISHED or a custom stage's apiId. */
  stage: z.string().default("DRAFT"),
  locale: z.string().optional(),
  /** Full-text search over the model's searchable fields; replaces the paginated list. */
  q: z.string().optional(),
  /** The saved view shown; none for "All entries". */
  view: z.string().optional(),
  /** Settings changed from the view's and not saved yet. */
  cfg: configSchema.optional().catch(undefined),
  /** Hierarchical models: show the entries as their tree (components/hierarchy/EntryTree.tsx). */
  tree: z.boolean().optional(),
});

export const Route = createFileRoute("/_authed/projects/$slug/content/$modelApiId/")({
  ssr: false,
  validateSearch: searchSchema,
  component: EntriesPage,
});

const PAGE_SIZE = 25;

function EntriesPage() {
  const workspace = useWorkspace();
  const params = Route.useParams();
  // Content permissions: fields hidden from the member have no column, filter or sort.
  const model = useVisibleModel(() =>
    workspace().snapshot.models.find((candidate) => candidate.apiId === params().modelApiId),
  );
  return (
    <Show
      when={model()}
      fallback={
        <Page>
          <EmptyState
            icon="layers"
            title="This model doesn't exist"
            description="It may have been renamed or deleted. Pick a model from the sidebar."
          />
        </Page>
      }
    >
      {(current) => <ModelEntries model={current()} />}
    </Show>
  );
}

function ModelEntries(props: { model: ModelDef }) {
  const workspace = useWorkspace();
  const params = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const createView = useConvexMutation(api.views.create);
  const updateView = useConvexMutation(api.views.update);
  const removeView = useConvexMutation(api.views.remove);
  const confirmDelete = createConfirm<string>();
  const renameDialog = createDialogController<View>();
  // The input owns its text and the URL follows it; binding the input to the URL alone would
  // drop keystrokes typed while a navigation settles. Derived, so it resets when the URL changes.
  const [query, setQuery] = createSignal(() => search().q ?? "");
  // Selected entries; cleared when the stage, locale or view changes.
  const [selected, setSelected] = createSignal<Id<"entries">[]>(() => {
    search().stage;
    search().locale;
    search().view;
    return [];
  });

  const locale = () => search().locale ?? workspace().environment.defaultLocale;
  const views = useQuery(() =>
    convexQuery(api.views.list, {
      environmentId: workspace().environment._id,
      modelApiId: props.model.apiId,
    }),
  );
  const activeView = () => views.data?.find((view) => view._id === search().view);
  const baseConfig = (): ViewConfig => activeView()?.config ?? defaultViewConfig(props.model);
  const config = (): ViewConfig => search().cfg ?? baseConfig();
  const dirty = () => search().cfg !== undefined;
  const canShare = () => workspace().permissions.includes("content:publish");
  const editable = () =>
    flags.tableCellEditing &&
    search().stage === "DRAFT" &&
    workspace().permissions.includes("content:update");
  const treeView = () => props.model.hierarchical === true && search().tree === true;
  const searchable = () => props.model.fields.some((field) => field.searchable);
  const text = () => search().q?.trim() ?? "";
  const groups = () => [
    ...new Set((views.data ?? []).flatMap((view) => (view.group ? [view.group] : []))),
  ];

  const setConfig = (next: ViewConfig) =>
    void navigate({ search: (prev) => ({ ...prev, cfg: next }), replace: true });
  const showView = (viewId: string | null) =>
    void navigate({ search: (prev) => ({ ...prev, view: viewId ?? undefined, cfg: undefined }) });

  const rows = createPaginatedQuery(
    api.contentTable.rows,
    () => ({
      environmentId: workspace().environment._id,
      modelApiId: props.model.apiId,
      stage: search().stage,
      locale: locale(),
      filters: config().filters,
      sort: config().sort,
    }),
    { initialNumItems: PAGE_SIZE },
  );

  const report = (error: unknown) => {
    const appError = toAppError(error);
    toast("Couldn't save the view", {
      description: Object.values(fieldErrorsOf(appError))[0] ?? appError.message,
    });
  };
  const saveAsView = async (view: { name: string; group: string; shared: boolean }) => {
    try {
      const viewId = await createView({
        environmentId: workspace().environment._id,
        modelApiId: props.model.apiId,
        name: view.name,
        ...(view.group.trim() ? { group: view.group } : {}),
        shared: view.shared,
        config: config(),
      });
      toast("View saved", { description: view.name });
      showView(viewId);
      return true;
    } catch (error) {
      report(error);
      return false;
    }
  };
  const saveView = async (view: View) => {
    try {
      await updateView({ viewId: view._id, config: config() });
      toast("View saved", { description: view.name });
      showView(view._id);
    } catch (error) {
      report(error);
    }
  };
  const deleteView = async (view: View) => {
    if (!(await confirmDelete(view.name))) return;
    try {
      await removeView({ viewId: view._id });
      toast("View deleted", { description: view.name });
      showView(null);
    } catch (error) {
      report(error);
    }
  };

  const canCreate = () => workspace().permissions.includes("content:create");
  const newEntryLink = (variant: "solid" | "outline") => (
    <Link
      to="/projects/$slug/content/$modelApiId/$entryId"
      params={{ ...params(), entryId: "new" }}
      search={(prev) => ({ env: prev.env ?? "main", locale: locale() })}
      data-slot="button"
      data-variant={variant === "solid" ? "solid" : undefined}
    >
      <Icon name="plus" class="size-4" />
      New entry
    </Link>
  );
  const clearSearch = () => {
    setQuery("");
    void navigate({ search: (prev) => ({ ...prev, q: undefined }), replace: true });
  };

  return (
    <Page width="wide">
      <PageHeader
        title={props.model.displayName}
        description={
          props.model.description || (
            <Loading fallback={<Skeleton class="mt-1 h-3.5 w-24" />}>
              {(() => {
                const count = rows.results().length;
                const more = rows.status() === "CanLoadMore" || rows.status() === "LoadingMore";
                return `${count}${more ? "+" : ""} ${config().filters.length > 0 ? "matching " : ""}${count === 1 && !more ? "entry" : "entries"}`;
              })()}
            </Loading>
          )
        }
        actions={
          <>
            {/* The model's activity feed in a sheet (components/collaboration). */}
            <ModelActivityButton model={props.model} />
            <StageSwitch
              value={search().stage}
              onChange={(stage) => void navigate({ search: (prev) => ({ ...prev, stage }) })}
            />
            <Show when={workspace().environment.locales.length > 1}>
              <Select<string>
                value={locale()}
                onValueChange={(value) => {
                  if (typeof value === "string")
                    void navigate({ search: (prev) => ({ ...prev, locale: value }) });
                }}
                itemToLabel={(code) =>
                  workspace().environment.locales.find((l) => l.code === code)?.displayName ?? code
                }
              >
                <SelectTrigger aria-label="Locale" title="Locale" class="min-w-0 gap-1.5 px-2.5">
                  <Icon name="globe" class="size-3.5 shrink-0 text-muted" />
                  <SelectValue />
                  <Icon name="chevronDown" class="size-3 shrink-0 text-muted" />
                </SelectTrigger>
                <SelectContent>
                  <For each={workspace().environment.locales}>
                    {(l) => <SelectItem value={l.code}>{l.displayName}</SelectItem>}
                  </For>
                </SelectContent>
              </Select>
            </Show>
            <Show when={canCreate()}>
              {newEntryLink("solid")}
              {/* Entry templates (components/entries/EntryTemplatesMenu.tsx). */}
              <EntryTemplatesMenu model={props.model} locale={locale()} />
            </Show>
          </>
        }
      />
      {/* Content freeze: what's frozen for this model right now. */}
      <ModelFreezeBanner modelId={props.model.id} />

      <Card flush>
        <div class="flex flex-wrap items-center justify-between gap-x-4 border-b border-line px-4">
          <Loading
            fallback={
              <div class="flex h-10 items-center">
                <Skeleton class="h-3.5 w-20" />
              </div>
            }
          >
            <ViewTabs
              views={views.data ?? []}
              activeId={activeView()?._id ?? null}
              onSelect={showView}
            />
          </Loading>
          <Show when={dirty() || activeView()?.editable}>
            <div class="flex flex-wrap items-center gap-1.5 py-1.5">
              <Show when={dirty()}>
                <span class="mr-1 flex items-center gap-1.5 text-xs text-muted">
                  <span aria-hidden="true" class="size-1.5 rounded-full bg-amber-500" />
                  Unsaved changes
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => showView(activeView()?._id ?? null)}
                >
                  Reset
                </Button>
                <Show when={activeView()?.editable ? activeView() : undefined}>
                  {(view) => (
                    <Button size="sm" onClick={() => void saveView(view())}>
                      Save view
                    </Button>
                  )}
                </Show>
                <SaveViewControl canShare={canShare()} groups={groups()} onSave={saveAsView} />
              </Show>
              <Show when={activeView()?.editable ? activeView() : undefined}>
                {(view) => (
                  <ViewMenu
                    view={view()}
                    canShare={canShare()}
                    onRename={() => void renameDialog.open({ payload: view() })}
                    onToggleShared={() =>
                      void updateView({ viewId: view()._id, shared: !view().shared }).catch(report)
                    }
                    onDelete={() => void deleteView(view())}
                  />
                )}
              </Show>
            </div>
          </Show>
        </div>

        <div class="border-b border-line px-3 py-2.5">
          <Toolbar label="Table controls">
            {/* Hierarchies: the table, or the entries as their tree. */}
            <Show when={props.model.hierarchical}>
              <SegmentedControl<"table" | "tree">
                aria-label="Entries view"
                value={treeView() ? "tree" : "table"}
                onValueChange={(value) => {
                  if (value)
                    void navigate({
                      search: (prev) => ({ ...prev, tree: value === "tree" ? true : undefined }),
                    });
                }}
              >
                <SegmentedControlIndicator />
                <SegmentedControlItem value="table" class="h-[1.625rem] gap-1.5 px-2.5 text-xs">
                  <Icon name="list" class="size-3.5" />
                  Table
                </SegmentedControlItem>
                <SegmentedControlItem value="tree" class="h-[1.625rem] gap-1.5 px-2.5 text-xs">
                  <Icon name="gitBranch" class="size-3.5" />
                  Tree
                </SegmentedControlItem>
              </SegmentedControl>
            </Show>
            <Show when={searchable() && !treeView()}>
              <div class="relative flex max-w-sm min-w-44 flex-1 items-center">
                <Icon
                  name="search"
                  class="pointer-events-none absolute left-2.5 size-3.5 text-muted"
                />
                <Input
                  type="search"
                  aria-label="Search"
                  placeholder="Search entries…"
                  class="h-7 w-full pl-8 text-xs"
                  value={query()}
                  onValueChange={(q) => {
                    setQuery(q);
                    void navigate({
                      search: (prev) => ({ ...prev, q: q || undefined }),
                      replace: true,
                    });
                  }}
                />
              </div>
            </Show>
            <div class={`ml-auto flex-wrap items-center gap-2 ${treeView() ? "hidden" : "flex"}`}>
              <SortControl
                model={props.model}
                sort={config().sort}
                onChange={(sort) => setConfig({ ...config(), sort })}
              />
              <FiltersControl
                model={props.model}
                filters={config().filters}
                onApply={(filters) => setConfig({ ...config(), filters })}
              />
              <ColumnsControl
                model={props.model}
                columns={config().columns}
                onChange={(columns) => setConfig({ ...config(), columns })}
              />
            </div>
          </Toolbar>
        </div>

        <Show
          when={!treeView()}
          fallback={
            <EntryTree
              model={props.model}
              locale={locale()}
              canEdit={workspace().permissions.includes("content:update")}
            />
          }
        >
          <Loading
            fallback={
              <EntryTableSkeleton
                labels={config().columns.map((key) => columnLabel(props.model, key))}
              />
            }
          >
            <Show
              when={text() && searchable()}
              fallback={
                <>
                  <EntryTable
                    slug={params().slug}
                    model={props.model}
                    rows={rows.results()}
                    columns={config().columns}
                    locale={locale()}
                    editable={editable()}
                    selected={selected()}
                    onSelect={(ids, on) => setSelected(toggle(selected(), ids, on))}
                    empty={
                      <Switch
                        fallback={
                          <EmptyState
                            icon={search().stage === "DRAFT" ? "fileText" : "globe"}
                            title={
                              search().stage === "DRAFT"
                                ? `No ${props.model.displayName} entries yet`
                                : "Nothing published yet"
                            }
                            description={
                              search().stage === "DRAFT"
                                ? "Entries you create show up here as drafts."
                                : "Entries appear here once they're published."
                            }
                            action={
                              search().stage === "DRAFT" && canCreate()
                                ? newEntryLink("outline")
                                : undefined
                            }
                          />
                        }
                      >
                        <Match
                          when={config().filters.length > 0 && rows.status() === "CanLoadMore"}
                        >
                          <EmptyState
                            icon="filter"
                            title="No matches yet"
                            description="None of the entries read so far match the filters. Load more to keep looking."
                          />
                        </Match>
                        <Match when={config().filters.length > 0}>
                          <EmptyState
                            icon="filter"
                            title="No entries match the filters"
                            description="Change or clear the filters to see more entries."
                            action={
                              <Button
                                size="sm"
                                onClick={() => setConfig({ ...config(), filters: [] })}
                              >
                                Clear filters
                              </Button>
                            }
                          />
                        </Match>
                      </Switch>
                    }
                  />
                  <Show when={rows.status() === "CanLoadMore" || rows.status() === "LoadingMore"}>
                    <div class="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5">
                      <span class="text-xs text-muted">
                        Showing {rows.results().length}{" "}
                        {rows.results().length === 1 ? "entry" : "entries"}
                      </span>
                      <Button
                        size="sm"
                        disabled={rows.status() === "LoadingMore"}
                        onClick={() => rows.loadMore(PAGE_SIZE)}
                      >
                        {rows.status() === "LoadingMore" ? "Loading…" : "Load more"}
                      </Button>
                    </div>
                  </Show>
                </>
              }
            >
              <SearchResults
                slug={params().slug}
                model={props.model}
                columns={config().columns}
                editable={editable()}
                selected={selected()}
                onSelect={(ids, on) => setSelected(toggle(selected(), ids, on))}
                args={{
                  environmentId: workspace().environment._id,
                  modelApiId: props.model.apiId,
                  stage: search().stage,
                  locale: locale(),
                  text: text(),
                }}
                empty={
                  <EmptyState
                    icon="search"
                    title={`No results for “${text()}”`}
                    description="Try a different word, or clear the search."
                    action={
                      <Button size="sm" onClick={clearSearch}>
                        Clear search
                      </Button>
                    }
                  />
                }
              />
            </Show>
          </Loading>
        </Show>
      </Card>

      <Show when={selected().length > 0}>
        <BulkActions
          model={props.model}
          locale={locale()}
          selectedIds={selected()}
          onDone={setSelected}
        />
      </Show>

      <RenameViewDialog controller={renameDialog} groups={groups()} onSave={updateView} />
      <AlertDialog controller={confirmDelete.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<string>>
          {(state) => (
            <div class="flex flex-col gap-4">
              <AlertDialogTitle class="text-lg font-semibold">
                Delete the view “{state.payload}”?
              </AlertDialogTitle>
              <AlertDialogDescription class="text-sm text-muted">
                Entries aren't affected. Anyone it's shared with loses it too.
              </AlertDialogDescription>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose data-variant="destructive" value="confirm">
                  Delete view
                </AlertDialogClose>
              </div>
            </div>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </Page>
  );
}

function toggle(current: Id<"entries">[], ids: Id<"entries">[], on: boolean): Id<"entries">[] {
  const rest = current.filter((id) => !ids.includes(id));
  return on ? [...rest, ...ids] : rest;
}

type SearchArgs = FunctionArgs<typeof api.entries.search>;

/** Full-text matches replace the table's rows while a search is typed. */
function SearchResults(props: {
  slug: string;
  model: ModelDef;
  columns: string[];
  editable: boolean;
  selected: Id<"entries">[];
  onSelect: (ids: Id<"entries">[], selected: boolean) => void;
  args: SearchArgs;
  empty: JSX.Element;
}) {
  const found = useQuery(() => convexQuery(api.entries.search, props.args));
  return (
    <EntryTable
      slug={props.slug}
      model={props.model}
      rows={found.data}
      columns={props.columns}
      locale={props.args.locale}
      editable={props.editable}
      selected={props.selected}
      onSelect={props.onSelect}
      empty={props.empty}
    />
  );
}

/** Renames a saved view or moves it to another group. */
function RenameViewDialog(props: {
  controller: DialogController<View>;
  groups: string[];
  onSave: (args: {
    viewId: Id<"contentViews">;
    name: string;
    group: string | null;
  }) => Promise<null>;
}) {
  return (
    <Dialog controller={props.controller}>
      <DialogBackdrop />
      <DialogContent<View> class="w-full max-w-md">
        {(state) => (
          <Show when={state.payload} keyed>
            {(view) => (
              <RenameForm
                view={view}
                groups={props.groups}
                onSave={props.onSave}
                onClose={() => props.controller.close()}
              />
            )}
          </Show>
        )}
      </DialogContent>
    </Dialog>
  );
}

function RenameForm(props: {
  view: View;
  groups: string[];
  onSave: (args: {
    viewId: Id<"contentViews">;
    name: string;
    group: string | null;
  }) => Promise<null>;
  onClose: () => void;
}) {
  const [name, setName] = createSignal(props.view.name);
  const [group, setGroup] = createSignal(props.view.group ?? "");
  const [error, setError] = createSignal<string | undefined>();
  return (
    <div class="flex flex-col gap-4">
      <DialogTitle class="text-lg font-semibold">Rename view</DialogTitle>
      <TextField label="Name" value={name()} error={error()} onValueChange={setName} />
      <TextField
        label="Group"
        description={props.groups.length > 0 ? `Existing: ${props.groups.join(", ")}` : "Optional"}
        value={group()}
        onValueChange={setGroup}
      />
      <div class="flex justify-end gap-2">
        <DialogClose>Cancel</DialogClose>
        <Button
          variant="solid"
          onClick={() =>
            void props
              .onSave({ viewId: props.view._id, name: name(), group: group().trim() || null })
              .then(props.onClose)
              .catch((cause) => setError(toAppError(cause).message))
          }
        >
          Save
        </Button>
      </div>
    </div>
  );
}
