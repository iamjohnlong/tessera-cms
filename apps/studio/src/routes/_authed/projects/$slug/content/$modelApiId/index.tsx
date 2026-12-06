import { useQuery } from "@tanstack/solid-query";
import { createFileRoute, Link } from "@tanstack/solid-router";
import { convexQuery, createPaginatedQuery, useConvexMutation } from "@tessera/convex-solid";
import { defaultViewConfig, FILTER_OPS, type ModelDef, type ViewConfig } from "@tessera/core";
import { Button, SelectField, TextField } from "@tessera/ui";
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
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionArgs } from "convex/server";
import { createSignal, Loading, Show } from "solid-js";
import { z } from "zod";
import { Spinner } from "~/components/Spinner";
import { BulkActions } from "~/components/table/BulkActions";
import { EntryTable } from "~/components/table/EntryTable";
import {
  ColumnsControl,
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
  stage: z.enum(["DRAFT", "PUBLISHED"]).default("DRAFT"),
  locale: z.string().optional(),
  /** Full-text search over the model's searchable fields; replaces the paginated list. */
  q: z.string().optional(),
  /** The saved view shown; none for "All entries". */
  view: z.string().optional(),
  /** Settings changed from the view's and not saved yet. */
  cfg: configSchema.optional().catch(undefined),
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
  const model = () =>
    workspace().snapshot.models.find((candidate) => candidate.apiId === params().modelApiId);
  return (
    <Show when={model()} fallback={<p class="p-6 text-sm text-muted">This model doesn't exist.</p>}>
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

  return (
    <div class="flex min-w-0 flex-col gap-4 p-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h1 class="text-xl font-semibold">{props.model.displayName}</h1>
        <div class="flex items-center gap-3">
          <SegmentedControl<"DRAFT" | "PUBLISHED">
            aria-label="Stage"
            value={search().stage}
            onValueChange={(stage) => {
              if (stage) void navigate({ search: (prev) => ({ ...prev, stage }) });
            }}
          >
            <SegmentedControlIndicator />
            <SegmentedControlItem value="DRAFT">Draft</SegmentedControlItem>
            <SegmentedControlItem value="PUBLISHED">Published</SegmentedControlItem>
          </SegmentedControl>
          <Show when={workspace().environment.locales.length > 1}>
            <div class="w-40">
              <SelectField
                label="Locale"
                options={workspace().environment.locales.map((l) => ({
                  value: l.code,
                  label: l.displayName,
                }))}
                value={locale()}
                onValueChange={(value) => {
                  if (value) void navigate({ search: (prev) => ({ ...prev, locale: value }) });
                }}
              />
            </div>
          </Show>
          <Show when={workspace().permissions.includes("content:create")}>
            <Link
              to="/projects/$slug/content/$modelApiId/$entryId"
              params={{ ...params(), entryId: "new" }}
              search={(prev) => ({ env: prev.env ?? "main", locale: locale() })}
              class="rounded-md bg-brand px-3 py-1.5 text-sm font-medium text-white no-underline"
            >
              New entry
            </Link>
          </Show>
        </div>
      </div>

      <Loading fallback={<Spinner />}>
        <ViewTabs
          views={views.data ?? []}
          activeId={activeView()?._id ?? null}
          onSelect={showView}
        />
      </Loading>

      <div class="flex flex-wrap items-end gap-2">
        <Show when={searchable()}>
          <div class="w-64">
            <TextField
              label="Search"
              type="search"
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
        <SortControl
          model={props.model}
          sort={config().sort}
          onChange={(sort) => setConfig({ ...config(), sort })}
        />
        <ColumnsControl
          model={props.model}
          columns={config().columns}
          onChange={(columns) => setConfig({ ...config(), columns })}
        />
        <FiltersControl
          model={props.model}
          filters={config().filters}
          onApply={(filters) => setConfig({ ...config(), filters })}
        />
        <div class="ml-auto flex items-center gap-2">
          <Show when={dirty()}>
            <Button variant="outline" onClick={() => showView(activeView()?._id ?? null)}>
              Reset
            </Button>
            <Show when={activeView()?.editable ? activeView() : undefined}>
              {(view) => (
                <Button variant="solid" onClick={() => void saveView(view())}>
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
      </div>

      <Show when={selected().length > 0}>
        <BulkActions
          model={props.model}
          locale={locale()}
          selectedIds={selected()}
          onDone={setSelected}
        />
      </Show>

      <Loading fallback={<Spinner />}>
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
                  config().filters.length > 0
                    ? rows.status() === "CanLoadMore"
                      ? "No matches among the entries read so far."
                      : "No entries match the filters."
                    : `No entries in ${search().stage === "DRAFT" ? "draft" : "published"} yet.`
                }
              />
              <Show when={rows.status() === "CanLoadMore"}>
                <div>
                  <Button variant="outline" onClick={() => rows.loadMore(PAGE_SIZE)}>
                    Load more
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
          />
        </Show>
      </Loading>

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
    </div>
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
      empty={`No entries match “${props.args.text}”.`}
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
