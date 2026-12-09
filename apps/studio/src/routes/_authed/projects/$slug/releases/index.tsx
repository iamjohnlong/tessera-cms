import { useQuery } from "@tanstack/solid-query";
import { createFileRoute, Link } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import {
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
import { createSignal, For, Loading, Show } from "solid-js";
import { MergeReleaseDialog, ReleaseDialog } from "~/components/publishing/ReleaseDialogs";
import {
  EDITABLE_RELEASE,
  formatWhen,
  ReleaseStatusBadge,
  type ReleaseSummary,
} from "~/components/publishing/shared";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

export const Route = createFileRoute("/_authed/projects/$slug/releases/")({
  ssr: false,
  component: ReleasesPage,
});

/** Every release of the environment: open ones being assembled, scheduled, and how runs went. */
function ReleasesPage() {
  const workspace = useWorkspace();
  const navigate = Route.useNavigate();
  const releases = useQuery(() =>
    convexQuery(api.releases.list, { environmentId: workspace().environment._id }),
  );
  const remove = useConvexMutation(api.releases.remove);
  const confirmDelete = createConfirm<ReleaseSummary>();
  const [creating, setCreating] = createSignal(false);
  const [editing, setEditing] = createSignal<ReleaseSummary | null>(null);
  const [merging, setMerging] = createSignal<ReleaseSummary | null>(null);
  const canPublish = () => workspace().permissions.includes("content:publish");
  const open = (releaseId: Id<"releases">) =>
    void navigate({
      to: "/projects/$slug/releases/$releaseId",
      params: { slug: workspace().project.slug, releaseId },
      search: { env: workspace().environment.apiId },
    });

  return (
    <Page width="wide">
      <PageHeader
        title="Releases"
        description="Groups of publishes and unpublishes that go live together, all or nothing, now or at a set time."
        actions={
          <>
            <Button
              render={(attributes) => (
                <Link
                  {...attributes}
                  to="/projects/$slug/scheduled"
                  params={{ slug: workspace().project.slug }}
                  search={{ env: workspace().environment.apiId }}
                />
              )}
            >
              <Icon name="calendar" />
              Calendar
            </Button>
            <Show when={canPublish()}>
              <Button variant="solid" onClick={() => setCreating(true)}>
                <Icon name="plus" />
                New release
              </Button>
            </Show>
          </>
        }
      />
      <Card flush>
        <Loading fallback={<Skeleton class="m-4 h-32" />}>
          <Show
            when={releases.data.length > 0}
            fallback={
              <EmptyState
                icon="layers"
                title="No releases yet"
                description="Create a release, then add entries from the entry editor or the content list."
                action={
                  <Show when={canPublish()}>
                    <Button size="sm" onClick={() => setCreating(true)}>
                      <Icon name="plus" />
                      New release
                    </Button>
                  </Show>
                }
              />
            }
          >
            <div class={tableClasses.scroller}>
              <table class={tableClasses.table} aria-label="Releases">
                <thead class={tableClasses.head}>
                  <tr>
                    <th class={tableClasses.headCell}>Release</th>
                    <th class={tableClasses.headCell}>Status</th>
                    <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md} text-right`}>
                      Entries
                    </th>
                    <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>Runs</th>
                    <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.lg}`}>Updated</th>
                    <th class={tableClasses.headCell}>
                      <span class="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <For each={releases.data}>
                    {(release) => (
                      <tr class={`${tableClasses.row} relative`}>
                        <td class={`${tableClasses.cell} w-full max-w-0`}>
                          <div class="flex min-w-0 flex-col">
                            <Link
                              to="/projects/$slug/releases/$releaseId"
                              params={{ slug: workspace().project.slug, releaseId: release._id }}
                              search={{ env: workspace().environment.apiId }}
                              class="truncate font-medium hover:text-brand"
                              title={release.name}
                            >
                              {release.name}
                            </Link>
                            <Show when={release.description}>
                              <span class="truncate text-xs text-muted" title={release.description}>
                                {release.description}
                              </span>
                            </Show>
                            <span class="text-xs text-muted @2xl/table:hidden">
                              {release.itemCount} {release.itemCount === 1 ? "entry" : "entries"}
                              {release.runAt ? ` · runs ${formatWhen(release.runAt)}` : ""}
                            </span>
                          </div>
                        </td>
                        <td class={tableClasses.cell}>
                          <div class="flex items-center gap-1.5">
                            <ReleaseStatusBadge status={release.status} />
                            <Show when={release.problems > 0 && release.status !== "done"}>
                              <span
                                class="text-xs text-amber-700 dark:text-amber-300"
                                title="Problems found by the last check"
                              >
                                {release.problems} to fix
                              </span>
                            </Show>
                          </div>
                        </td>
                        <td
                          class={`${tableClasses.cell} ${tableClasses.hideBelow.md} text-right text-muted tabular-nums`}
                        >
                          {release.itemCount}
                        </td>
                        <td
                          class={`${tableClasses.cell} ${tableClasses.hideBelow.md} text-[0.8125rem] whitespace-nowrap`}
                        >
                          <Show
                            when={release.runAt}
                            fallback={<span class="text-muted">Not scheduled</span>}
                          >
                            {(runAt) => formatWhen(runAt())}
                          </Show>
                        </td>
                        <td
                          class={`${tableClasses.cell} ${tableClasses.hideBelow.lg} text-[0.8125rem] whitespace-nowrap text-muted`}
                        >
                          <RelativeTime time={release.updatedAt} />
                        </td>
                        <td class={`${tableClasses.cell} w-10 text-right`}>
                          <Show when={canPublish()}>
                            <Menu>
                              <MenuTrigger
                                data-variant="ghost"
                                data-icon-only=""
                                data-size="sm"
                                aria-label={`Options for ${release.name}`}
                                title="Options"
                              >
                                <Icon name="ellipsis" />
                              </MenuTrigger>
                              <MenuContent align="end" class="min-w-44">
                                <MenuItem onSelect={() => open(release._id)}>
                                  <MenuItemIcon>
                                    <Icon name="arrowRight" />
                                  </MenuItemIcon>
                                  Open
                                </MenuItem>
                                <Show when={release.status !== "running"}>
                                  <MenuItem onSelect={() => setEditing(release)}>
                                    <MenuItemIcon>
                                      <Icon name="pencil" />
                                    </MenuItemIcon>
                                    Rename…
                                  </MenuItem>
                                </Show>
                                <Show when={EDITABLE_RELEASE[release.status]}>
                                  <MenuItem onSelect={() => setMerging(release)}>
                                    <MenuItemIcon>
                                      <Icon name="gitBranch" />
                                    </MenuItemIcon>
                                    Merge into…
                                  </MenuItem>
                                </Show>
                                <Show when={release.status !== "running"}>
                                  <MenuSeparator />
                                  <MenuItem
                                    class="text-red-600 dark:text-red-400"
                                    data-agent-confirm="Deletes this release; its entries don't change"
                                    onSelect={() =>
                                      void confirmDelete(release).then(async (confirmed) => {
                                        if (!confirmed) return;
                                        try {
                                          await remove({ releaseId: release._id });
                                          toast("Release deleted");
                                        } catch (caught) {
                                          toast("Couldn't delete the release", {
                                            description: toAppError(caught).message,
                                          });
                                        }
                                      })
                                    }
                                  >
                                    <MenuItemIcon>
                                      <Icon name="trash" />
                                    </MenuItemIcon>
                                    Delete
                                  </MenuItem>
                                </Show>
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
        </Loading>
      </Card>
      <ReleaseDialog open={creating()} onOpenChange={setCreating} onCreated={open} />
      <Show when={editing()}>
        {(release) => (
          <ReleaseDialog
            open
            release={release()}
            onOpenChange={(isOpen) => {
              if (!isOpen) setEditing(null);
            }}
          />
        )}
      </Show>
      <Show when={merging()}>
        {(release) => (
          <MergeReleaseDialog
            open
            release={release()}
            onOpenChange={(isOpen) => {
              if (!isOpen) setMerging(null);
            }}
          />
        )}
      </Show>
      <AlertDialog controller={confirmDelete.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<ReleaseSummary>>
          {(state) => (
            <div class="flex flex-col gap-4">
              <AlertDialogTitle class="text-lg font-semibold">
                Delete {state.payload?.name}?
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
