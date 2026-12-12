import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { createFileRoute, Link } from "@tanstack/solid-router";
import { convexQuery, createPaginatedQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import {
  defaultViewConfig,
  FILTER_OPS,
  isDeepEqual,
  type ModelDef,
  type ViewConfig,
} from "@tessera-cms/core";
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
} from "@tessera-cms/ui";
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
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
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
  stage: z.string().default("DRAFT").catch("DRAFT"),
  locale: z.string().optional().catch(undefined),
  /** Full-text search over the model's searchable fields; replaces the paginated list. */
  q: z.string().optional().catch(undefined),
  /** The saved view shown; none for "All entries". */
  view: z.string().optional().catch(undefined),
  /** Settings changed from the view's and not saved yet. */
  cfg: configSchema.optional().catch(undefined),
  /** Hierarchical models: show the entries as their tree (components/hierarchy/EntryTree.tsx). */
  tree: z.boolean().optional().catch(undefined),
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
            title={t("contentList.thisModelDoesntExist")}
            description={t("contentList.itMayHaveBeenRenamedOr")}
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
  // Read the views only for a chosen view, so the default table doesn't wait for the list.
  const activeView = () =>
    search().view ? views.data?.find((view) => view._id === search().view) : undefined;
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

  // Settings back to the view's own (e.g. its filters added and removed again) aren't changes.
  const setConfig = (next: ViewConfig) =>
    void navigate({
      search: (prev) => ({ ...prev, cfg: isDeepEqual(next, baseConfig()) ? undefined : next }),
      replace: true,
    });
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
    toast(t("contentList.couldntSaveTheView"), {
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
      toast(t("contentList.viewSaved"), { description: view.name });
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
      toast(t("contentList.viewSaved"), { description: view.name });
      showView(view._id);
    } catch (error) {
      report(error);
    }
  };
  const deleteView = async (view: View) => {
    if (!(await confirmDelete(view.name))) return;
    try {
      await removeView({ viewId: view._id });
      toast(t("contentList.viewDeleted"), { description: view.name });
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
      {t("common.newEntry")}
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
                // The paginated query reports an empty first page until it has loaded.
                if (rows.status() === "LoadingFirstPage") {
                  return <Skeleton class="mt-1 h-3.5 w-24" />;
                }
                const count = rows.results().length;
                const more = rows.status() === "CanLoadMore" || rows.status() === "LoadingMore";
                return t(
                  config().filters.length > 0
                    ? "contentList.matchingEntries"
                    : "contentList.entryCount",
                  { count, more: more ? "+" : "", exact: more ? "no" : "yes" },
                );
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
                <SelectTrigger
                  aria-label={t("common.locale")}
                  title={t("common.locale")}
                  class="min-w-0 gap-1.5 px-2.5"
                >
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
                <span class="me-1 flex items-center gap-1.5 text-xs text-muted">
                  <Trans
                    message="contentList.unsavedChanges"
                    values={{
                      span: <span aria-hidden="true" class="size-1.5 rounded-full bg-amber-500" />,
                    }}
                  />
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => showView(activeView()?._id ?? null)}
                >
                  {t("contentList.reset")}
                </Button>
                <Show when={activeView()?.editable ? activeView() : undefined}>
                  {(view) => (
                    <Button size="sm" onClick={() => void saveView(view())}>
                      {t("contentList.saveView")}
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
          <Toolbar label={t("contentList.tableControls")}>
            {/* Hierarchies: the table, or the entries as their tree. */}
            <Show when={props.model.hierarchical}>
              <SegmentedControl<"table" | "tree">
                aria-label={t("contentList.entriesView")}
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
                  {t("contentList.table")}
                </SegmentedControlItem>
                <SegmentedControlItem value="tree" class="h-[1.625rem] gap-1.5 px-2.5 text-xs">
                  <Icon name="gitBranch" class="size-3.5" />
                  {t("contentList.tree")}
                </SegmentedControlItem>
              </SegmentedControl>
            </Show>
            <Show when={searchable() && !treeView()}>
              <div class="relative flex max-w-sm min-w-44 flex-1 items-center">
                <Icon
                  name="search"
                  class="pointer-events-none absolute start-2.5 size-3.5 text-muted"
                />
                <Input
                  type="search"
                  aria-label={t("common.search")}
                  placeholder={t("contentList.searchEntries")}
                  class="h-7 w-full ps-8 text-xs"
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
            <div class={`ms-auto flex-wrap items-center gap-2 ${treeView() ? "hidden" : "flex"}`}>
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
                <Show
                  when={rows.status() !== "LoadingFirstPage"}
                  fallback={
                    <EntryTableSkeleton
                      labels={config().columns.map((key) => columnLabel(props.model, key))}
                    />
                  }
                >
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
                                ? t("contentList.noEntriesYet", {
                                    displayName: props.model.displayName,
                                  })
                                : t("contentList.nothingPublishedYet")
                            }
                            description={
                              search().stage === "DRAFT"
                                ? t("contentList.entriesYouCreateShowUpHere")
                                : t("contentList.entriesAppearHereOnceTheyrePublished")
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
                            title={t("contentList.noMatchesYet")}
                            description={t("contentList.noneOfTheEntriesReadSo")}
                          />
                        </Match>
                        <Match when={config().filters.length > 0}>
                          <EmptyState
                            icon="filter"
                            title={t("contentList.noEntriesMatchTheFilters")}
                            description={t("contentList.changeOrClearTheFiltersTo")}
                            action={
                              <Button
                                size="sm"
                                onClick={() => setConfig({ ...config(), filters: [] })}
                              >
                                {t("common.clearFilters")}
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
                        {t("contentList.showing", { count: rows.results().length })}
                      </span>
                      <Button
                        size="sm"
                        disabled={rows.status() === "LoadingMore"}
                        onClick={() => rows.loadMore(PAGE_SIZE)}
                      >
                        {rows.status() === "LoadingMore"
                          ? t("common.loading")
                          : t("common.loadMore")}
                      </Button>
                    </div>
                  </Show>
                </Show>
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
                    title={t("contentList.noResultsFor", { text: text() })}
                    description={t("contentList.tryADifferentWordOrClear")}
                    action={
                      <Button size="sm" onClick={clearSearch}>
                        {t("contentList.clearSearch")}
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
                {t("contentList.deleteTheView", { payload: state.payload })}
              </AlertDialogTitle>
              <AlertDialogDescription class="text-sm text-muted">
                {t("contentList.entriesArentAffectedAnyoneItsShared")}
              </AlertDialogDescription>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>{t("common.cancel")}</AlertDialogClose>
                <AlertDialogClose data-variant="destructive" value="confirm">
                  {t("contentList.deleteView")}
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
      <DialogTitle class="text-lg font-semibold">{t("contentList.renameView")}</DialogTitle>
      <TextField label={t("common.name")} value={name()} error={error()} onValueChange={setName} />
      <TextField
        label={t("common.group")}
        description={
          props.groups.length > 0
            ? t("contentList.existing", { groups: props.groups.join(", ") })
            : t("contentList.optional")
        }
        value={group()}
        onValueChange={setGroup}
      />
      <div class="flex justify-end gap-2">
        <DialogClose>{t("common.cancel")}</DialogClose>
        <Button
          variant="solid"
          onClick={() =>
            void props
              .onSave({ viewId: props.view._id, name: name(), group: group().trim() || null })
              .then(props.onClose)
              .catch((cause) => setError(toAppError(cause).message))
          }
        >
          {t("common.save")}
        </Button>
      </div>
    </div>
  );
}
