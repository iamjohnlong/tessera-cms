import { useQuery } from "@tanstack/solid-query";
import { createFileRoute, Link } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Icon,
  Page,
  PageHeader,
  RelativeTime,
  Skeleton,
  tableClasses,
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
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createSignal, For, Loading, Show } from "solid-js";
import { EntryPicker } from "~/components/entries/EntryPicker";
import {
  MergeReleaseDialog,
  ReleaseDialog,
  ScheduleReleaseDialog,
} from "~/components/publishing/ReleaseDialogs";
import {
  describeAction,
  EDITABLE_RELEASE,
  formatWhen,
  ReleaseStatusBadge,
} from "~/components/publishing/shared";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

export const Route = createFileRoute("/_authed/projects/$slug/releases/$releaseId")({
  ssr: false,
  component: ReleasePage,
});

type ReleaseDetail = NonNullable<FunctionReturnType<typeof api.releases.get>>;
type ReleaseItem = ReleaseDetail["items"][number];

const ITEM_STATUS: Record<
  ReleaseItem["status"],
  { label: string; tone: "neutral" | "success" | "danger" }
> = {
  pending: { label: "Waiting", tone: "neutral" },
  done: { label: "Done", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
};

function ReleasePage() {
  const workspace = useWorkspace();
  const params = Route.useParams();
  const detail = useQuery(() =>
    convexQuery(api.releases.get, { releaseId: params().releaseId as Id<"releases"> }),
  );
  return (
    <Loading
      fallback={
        <Page width="wide">
          <Skeleton class="h-10 w-64" />
          <Skeleton class="h-64" />
        </Page>
      }
    >
      <Show
        when={detail.data}
        fallback={
          <Page width="wide">
            <Card>
              <EmptyState
                icon="search"
                title="Release not found"
                description="It may have been deleted or merged into another release."
                action={
                  <Button
                    size="sm"
                    render={(attributes) => (
                      <Link
                        {...attributes}
                        to="/projects/$slug/releases"
                        params={{ slug: workspace().project.slug }}
                        search={{ env: workspace().environment.apiId }}
                      />
                    )}
                  >
                    All releases
                  </Button>
                }
              />
            </Card>
          </Page>
        }
      >
        {(data) => <ReleaseView detail={data()} />}
      </Show>
    </Loading>
  );
}

function ReleaseView(props: { detail: ReleaseDetail }) {
  const workspace = useWorkspace();
  const navigate = Route.useNavigate();
  const check = useConvexMutation(api.releases.check);
  const run = useConvexMutation(api.releases.run);
  const unschedule = useConvexMutation(api.releases.unschedule);
  const remove = useConvexMutation(api.releases.remove);
  const addItems = useConvexMutation(api.releases.addItems);
  const removeItem = useConvexMutation(api.releases.removeItem);
  const confirmRun = createConfirm<number>();
  const confirmDelete = createConfirm<string>();
  const [busy, setBusy] = createSignal(false);
  const [editing, setEditing] = createSignal(false);
  const [scheduling, setScheduling] = createSignal(false);
  const [merging, setMerging] = createSignal(false);
  const [picking, setPicking] = createSignal(false);
  const release = () => props.detail.release;
  const editable = () => EDITABLE_RELEASE[release().status];
  const canPublish = () => workspace().permissions.includes("content:publish");
  const runnable = () => canPublish() && editable() && props.detail.items.length > 0;
  const stageName = (apiId: string) =>
    workspace().environment.stages.find((stage) => stage.apiId === apiId)?.displayName ?? apiId;
  const attempt = async (action: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await action();
      if (done) toast(done);
      return true;
    } catch (caught) {
      toast("Something went wrong", { description: toAppError(caught).message });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const runCheck = () =>
    void attempt(async () => {
      const result = await check({ releaseId: release()._id });
      toast(
        result.problems === 0
          ? "Every item can run"
          : `${result.problems} ${result.problems === 1 ? "item needs" : "items need"} attention`,
        {
          description:
            result.checked < result.total
              ? `Checked ${result.checked} of ${result.total} items: the rest don't fit one check.`
              : result.atomic
                ? "It fits one transaction, so it runs all or nothing."
                : "It's too big for one transaction.",
        },
      );
    });
  const counts = () => release().counts;
  const contentModelIds = () =>
    workspace()
      .snapshot.models.filter((model) => model.kind !== "component")
      .map((model) => model.id);

  return (
    <Page width="wide">
      <PageHeader
        eyebrow={
          <Link
            to="/projects/$slug/releases"
            params={{ slug: workspace().project.slug }}
            search={{ env: workspace().environment.apiId }}
            class="hover:text-ink"
          >
            Releases
          </Link>
        }
        title={release().name}
        description={release().description}
        meta={
          <span class="flex flex-wrap items-center gap-2 text-xs text-muted">
            <ReleaseStatusBadge status={release().status} />
            <Show when={release().status === "scheduled" && release().runAt}>
              {(runAt) => (
                <span>
                  Runs {formatWhen(runAt())}
                  {props.detail.runBy ? ` as ${props.detail.runBy}` : ""}
                </span>
              )}
            </Show>
            <Show when={release().finishedAt}>
              {(finishedAt) => (
                <span>
                  Ran <RelativeTime time={finishedAt()} />
                  {release().mode === "batched" ? " in batches" : ""}
                  {props.detail.runBy ? ` as ${props.detail.runBy}` : ""}
                </span>
              )}
            </Show>
            <span>
              {release().itemCount} {release().itemCount === 1 ? "entry" : "entries"}
            </span>
          </span>
        }
        actions={
          <Show when={canPublish()}>
            <Show when={editable()}>
              <Button
                disabled={busy() || props.detail.items.length === 0}
                onClick={runCheck}
                title="Check the release for problems"
                class="max-sm:w-8 max-sm:px-0"
              >
                <Icon name="circleCheck" />
                <span class="max-sm:sr-only">Check</span>
              </Button>
              <Show
                when={release().status === "scheduled"}
                fallback={
                  <Button disabled={!runnable()} onClick={() => setScheduling(true)}>
                    <Icon name="calendar" />
                    Schedule…
                  </Button>
                }
              >
                <Button
                  disabled={busy()}
                  onClick={() =>
                    void attempt(
                      () => unschedule({ releaseId: release()._id }),
                      "Release unscheduled",
                    )
                  }
                >
                  <Icon name="x" />
                  Unschedule
                </Button>
              </Show>
              <Button
                variant="solid"
                disabled={busy() || !runnable()}
                onClick={() =>
                  void confirmRun(props.detail.items.length).then((confirmed) => {
                    if (confirmed)
                      void attempt(() => run({ releaseId: release()._id }), "Release started");
                  })
                }
              >
                <Icon name="send" />
                Run now
              </Button>
            </Show>
            <Menu>
              <MenuTrigger
                data-variant="ghost"
                data-icon-only=""
                aria-label="More release actions"
                title="More actions"
              >
                <Icon name="ellipsis" />
              </MenuTrigger>
              <MenuContent align="end" class="min-w-48">
                <MenuItem
                  disabled={release().status === "running"}
                  onSelect={() => setEditing(true)}
                >
                  <MenuItemIcon>
                    <Icon name="pencil" />
                  </MenuItemIcon>
                  Edit release…
                </MenuItem>
                <Show when={editable()}>
                  <MenuItem onSelect={() => setMerging(true)}>
                    <MenuItemIcon>
                      <Icon name="gitBranch" />
                    </MenuItemIcon>
                    Merge into…
                  </MenuItem>
                </Show>
                <Show when={release().status !== "running"}>
                  <MenuSeparator />
                  <MenuItem
                    class="text-red-600 dark:text-red-400"
                    data-agent-confirm="Deletes this release; its entries don't change"
                    onSelect={() =>
                      void confirmDelete(release().name).then(async (confirmed) => {
                        if (!confirmed) return;
                        const deleted = await attempt(
                          () => remove({ releaseId: release()._id }),
                          "Release deleted",
                        );
                        if (deleted) {
                          void navigate({
                            to: "/projects/$slug/releases",
                            params: { slug: workspace().project.slug },
                            search: { env: workspace().environment.apiId },
                          });
                        }
                      })
                    }
                  >
                    <MenuItemIcon>
                      <Icon name="trash" />
                    </MenuItemIcon>
                    Delete release
                  </MenuItem>
                </Show>
              </MenuContent>
            </Menu>
          </Show>
        }
      />

      <Show when={release().status === "running"}>
        <Card>
          <div class="flex items-center gap-3 text-sm">
            <span class="size-2 animate-pulse rounded-full bg-amber-500" />
            <span class="font-medium">
              Running{release().mode === "batched" ? " in batches" : ""}
            </span>
            <span class="text-muted tabular-nums">
              {counts().done} of {release().itemCount} done
              {counts().failed > 0 ? `, ${counts().failed} failed` : ""}
            </span>
          </div>
          <Show when={release().mode === "batched"}>
            <div class="mt-3 h-1.5 overflow-hidden rounded-full bg-canvas">
              <div
                class="h-full rounded-full bg-brand transition-[width]"
                style={{
                  width: `${Math.round(((counts().done + counts().failed) / Math.max(release().itemCount, 1)) * 100)}%`,
                }}
              />
            </div>
          </Show>
        </Card>
      </Show>

      <Show when={release().error}>
        {(error) => (
          <section
            aria-label="Run report"
            class={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${
              release().status === "partial"
                ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
                : "border-red-200 bg-red-50 text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200"
            }`}
          >
            <Icon name="zap" class="mt-0.5 size-4 shrink-0" />
            <div class="flex min-w-0 flex-col gap-0.5">
              <span class="font-medium">
                {release().status === "partial" ? "Some items failed" : "The run failed"}
              </span>
              <span class="text-[0.8125rem] opacity-90">{error().message}</span>
              <Show when={editable()}>
                <span class="text-[0.8125rem] opacity-90">
                  Fix the items below, then run it again: items that already ran stay done.
                </span>
              </Show>
            </div>
          </section>
        )}
      </Show>

      <Show when={release().notes}>
        {(notes) => (
          <ul
            aria-label="Release notes"
            class="m-0 flex list-none flex-col gap-1 rounded-xl border border-line bg-surface px-4 py-3 text-[0.8125rem] text-muted"
          >
            <For each={notes()}>
              {(note) => (
                <li class="flex items-center gap-2">
                  <Icon name="inbox" class="size-3.5 shrink-0" />
                  <span class="text-ink">{note.message}</span>
                  <RelativeTime time={note.at} class="text-xs" />
                </li>
              )}
            </For>
          </ul>
        )}
      </Show>

      <Card
        title="Entries"
        description={
          !editable() ? undefined : release().checkedAt !== undefined ? (
            <span>
              Checked <RelativeTime time={release().checkedAt ?? 0} />:{" "}
              {release().problems === 0
                ? "no problems"
                : `${release().problems} ${release().problems === 1 ? "problem" : "problems"}`}
              {release().estimate
                ? release().estimate?.atomic
                  ? ` · fits one transaction (about ${release().estimate?.writes.toLocaleString()} of ${props.detail.budget.writes.toLocaleString()} writes), so it runs all or nothing`
                  : release().allowBatched
                    ? " · too big for one transaction: it runs in batches"
                    : " · too big for one transaction: allow a non-atomic run to run it"
                : ""}
            </span>
          ) : props.detail.items.length > 0 ? (
            "Check the release to find problems before it runs."
          ) : undefined
        }
        actions={
          <Show when={canPublish() && editable()}>
            <Button size="sm" onClick={() => setPicking(true)}>
              <Icon name="plus" />
              Add entries
            </Button>
          </Show>
        }
        flush
      >
        <Show
          when={props.detail.items.length > 0}
          fallback={
            <EmptyState
              icon="layers"
              title="No entries yet"
              description="Add entries here, from an entry's ⋯ menu, or from the content list's bulk actions."
            />
          }
        >
          <div class={tableClasses.scroller}>
            <table class={tableClasses.table} aria-label="Release entries">
              <thead class={tableClasses.head}>
                <tr>
                  <th class={tableClasses.headCell}>Entry</th>
                  <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>Action</th>
                  <th class={tableClasses.headCell}>Status</th>
                  <th class={tableClasses.headCell}>
                    <span class="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <For each={props.detail.items}>
                  {(item) => (
                    <tr class={tableClasses.row}>
                      <td class={`${tableClasses.cell} w-full max-w-0`}>
                        <div class="flex min-w-0 flex-col">
                          <Show
                            when={item.entry}
                            fallback={<span class="text-muted italic">Deleted entry</span>}
                          >
                            {(entry) => (
                              <Link
                                to="/projects/$slug/content/$modelApiId/$entryId"
                                params={{
                                  slug: workspace().project.slug,
                                  modelApiId: entry().modelApiId,
                                  entryId: entry().id,
                                }}
                                search={{ env: workspace().environment.apiId }}
                                class={`truncate font-medium hover:text-brand ${entry().title ? "" : "text-muted italic"}`}
                                title={entry().title ?? "Untitled"}
                              >
                                {entry().title ?? "Untitled"}
                              </Link>
                            )}
                          </Show>
                          <span class="truncate text-xs text-muted">{item.entry?.modelName}</span>
                          <span class="mt-0.5 flex items-center gap-1.5 text-xs text-muted @2xl/table:hidden">
                            <Icon
                              name={item.action === "publish" ? "send" : "eye"}
                              class="size-3 shrink-0"
                            />
                            <span class="truncate">{describeAction(item, stageName)}</span>
                          </span>
                          <Show when={item.status === "failed" ? item.error : item.problem}>
                            {(issue) => (
                              <span class="mt-0.5 text-xs text-red-600 dark:text-red-400">
                                {issue().message}
                              </span>
                            )}
                          </Show>
                        </div>
                      </td>
                      <td
                        class={`${tableClasses.cell} ${tableClasses.hideBelow.md} text-[0.8125rem] whitespace-nowrap`}
                      >
                        <span class="flex items-center gap-1.5">
                          <Icon
                            name={item.action === "publish" ? "send" : "eye"}
                            class="size-3.5 text-muted"
                          />
                          {describeAction(item, stageName)}
                        </span>
                      </td>
                      <td class={tableClasses.cell}>
                        <Show
                          when={item.status === "pending" && item.problem}
                          fallback={
                            <Badge tone={ITEM_STATUS[item.status].tone}>
                              {ITEM_STATUS[item.status].label}
                            </Badge>
                          }
                        >
                          <Badge tone="warning">Needs attention</Badge>
                        </Show>
                      </td>
                      <td class={`${tableClasses.cell} w-10 text-right`}>
                        <Show when={canPublish() && editable()}>
                          <Menu>
                            <MenuTrigger
                              data-variant="ghost"
                              data-icon-only=""
                              data-size="sm"
                              aria-label={`Options for ${item.entry?.title ?? "entry"}`}
                              title="Options"
                            >
                              <Icon name="ellipsis" />
                            </MenuTrigger>
                            <MenuContent align="end" class="min-w-48">
                              <MenuItem
                                onSelect={() =>
                                  void attempt(() =>
                                    addItems({
                                      releaseId: release()._id,
                                      entryIds: [item.entryId],
                                      action: item.action === "publish" ? "unpublish" : "publish",
                                      stage: item.stage,
                                      ...(item.locales ? { locales: item.locales } : {}),
                                    }),
                                  )
                                }
                              >
                                <MenuItemIcon>
                                  <Icon name={item.action === "publish" ? "eye" : "send"} />
                                </MenuItemIcon>
                                {item.action === "publish"
                                  ? "Unpublish instead"
                                  : "Publish instead"}
                              </MenuItem>
                              <MenuSeparator />
                              <MenuItem
                                class="text-red-600 dark:text-red-400"
                                onSelect={() =>
                                  void attempt(
                                    () => removeItem({ itemId: item._id }),
                                    "Removed from the release",
                                  )
                                }
                              >
                                <MenuItemIcon>
                                  <Icon name="x" />
                                </MenuItemIcon>
                                Remove from release
                              </MenuItem>
                            </MenuContent>
                          </Menu>
                        </Show>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
      </Card>

      <EntryPicker
        open={picking()}
        onOpenChange={setPicking}
        title={`Add entries to ${release().name}`}
        modelIds={contentModelIds()}
        locale={workspace().environment.defaultLocale}
        multiple
        excludeIds={props.detail.items.map((item) => item.entryId)}
        onPick={(entryIds) =>
          void attempt(
            () => addItems({ releaseId: release()._id, entryIds, action: "publish" }),
            `Added ${entryIds.length} ${entryIds.length === 1 ? "entry" : "entries"} to publish`,
          )
        }
      />
      <ReleaseDialog open={editing()} onOpenChange={setEditing} release={release()} />
      <ScheduleReleaseDialog
        releaseId={release()._id}
        runAt={release().runAt}
        open={scheduling()}
        onOpenChange={setScheduling}
      />
      <MergeReleaseDialog
        release={release()}
        open={merging()}
        onOpenChange={setMerging}
        onMerged={(targetId) =>
          void navigate({
            to: "/projects/$slug/releases/$releaseId",
            params: { slug: workspace().project.slug, releaseId: targetId },
            search: { env: workspace().environment.apiId },
          })
        }
      />
      <AlertDialog controller={confirmRun.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<number>>
          {(state) => (
            <div class="flex flex-col gap-4">
              <AlertDialogTitle class="text-lg font-semibold">
                Run {release().name} now?
              </AlertDialogTitle>
              <AlertDialogDescription class="text-sm text-muted">
                Its {state.payload} {state.payload === 1 ? "entry goes" : "entries go"} live (or
                offline) together. If any item fails, nothing changes
                {release().allowBatched
                  ? ", unless the release is too big and runs in batches"
                  : ""}
                .
              </AlertDialogDescription>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose data-variant="solid" value="confirm">
                  Run release
                </AlertDialogClose>
              </div>
            </div>
          )}
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog controller={confirmDelete.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<string>>
          {(state) => (
            <div class="flex flex-col gap-4">
              <AlertDialogTitle class="text-lg font-semibold">
                Delete {state.payload}?
              </AlertDialogTitle>
              <AlertDialogDescription class="text-sm text-muted">
                The release and its schedule go; its entries stay as they are.
              </AlertDialogDescription>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose data-variant="destructive" value="confirm">
                  Delete release
                </AlertDialogClose>
              </div>
            </div>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </Page>
  );
}
