import { useQuery } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import {
  Avatar,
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
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

type TrashItem = FunctionReturnType<typeof api.trash.list>["items"][number];

/**
 * The environment's trash: deleted entries with who deleted them and when they're purged, to
 * restore (published again, or as a draft only) or delete forever.
 */
export function TrashPage() {
  const workspace = useWorkspace();
  const trash = useQuery(() =>
    convexQuery(api.trash.list, { environmentId: workspace().environment._id }),
  );
  return (
    <Page>
      <PageHeader
        title="Trash"
        description={
          <Loading fallback={<Skeleton class="mt-1 h-3.5 w-64" />}>
            Deleted entries stay here for {trash.data.retentionDays} days, then they're deleted for
            good.
          </Loading>
        }
      />
      <Loading fallback={<Skeleton class="h-48" />}>
        <Show
          when={trash.data.items.length > 0}
          fallback={
            <Card>
              <EmptyState
                icon="trash"
                title="The trash is empty"
                description={`Deleted entries show up here for ${trash.data.retentionDays} days, so they can be restored.`}
              />
            </Card>
          }
        >
          <TrashTable items={trash.data.items} />
        </Show>
      </Loading>
    </Page>
  );
}

function TrashTable(props: { items: TrashItem[] }) {
  const workspace = useWorkspace();
  const navigate = useNavigate();
  const restore = useConvexMutation(api.trash.restore);
  const purge = useConvexMutation(api.trash.purge);
  const confirmPurge = createConfirm<string>();
  const [busy, setBusy] = createSignal<Id<"entries"> | null>(null);
  const can = (permission: string) => workspace().permissions.some((held) => held === permission);
  const titleOf = (item: TrashItem) => item.title ?? "Untitled";

  // Rows are reused as the list changes, so handlers copy what they need before awaiting.
  const open = (modelApiId: string, entryId: Id<"entries">) =>
    void navigate({
      to: "/projects/$slug/content/$modelApiId/$entryId",
      params: { slug: workspace().project.slug, modelApiId, entryId },
      search: { env: workspace().environment.apiId },
    });
  const onRestore = async (item: TrashItem, published: boolean) => {
    const { entryId, modelApiId } = item;
    const copy = { ...item };
    const title = titleOf(item);
    setBusy(entryId);
    try {
      const result = await restore({ entryId, published });
      const [conflict] = result.conflicts;
      toast(
        published && result.stages.length > 1
          ? `Restored “${title}”, published again`
          : `Restored “${title}” as a draft`,
        {
          description: conflict
            ? `Another published entry uses ${conflict.field} “${conflict.value}”: change it before publishing.`
            : result.droppedLocales.length > 0
              ? `Content in ${result.droppedLocales.join(", ")} was left out: those locales are gone.`
              : undefined,
          ...(modelApiId
            ? { action: { label: "Open", onAction: () => open(modelApiId, entryId) } }
            : {}),
        },
      );
    } catch (error) {
      const appError = toAppError(error);
      // A unique value was taken meanwhile: the draft can still come back.
      toast(`Couldn't restore “${title}” as published`, {
        description: appError.message,
        ...(appError.code === "UNIQUE_VIOLATION"
          ? { action: { label: "Restore as draft", onAction: () => onRestore(copy, false) } }
          : {}),
      });
    } finally {
      setBusy(null);
    }
  };
  const onPurge = async (item: TrashItem) => {
    const { entryId } = item;
    const title = titleOf(item);
    if (!(await confirmPurge(title))) return;
    setBusy(entryId);
    try {
      await purge({ entryId });
      toast(`Deleted “${title}” forever`);
    } catch (error) {
      toast("Couldn't delete", { description: toAppError(error).message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card flush>
      <div class={tableClasses.scroller}>
        <table class={tableClasses.table}>
          <thead class={tableClasses.head}>
            <tr>
              <th class={tableClasses.headCell}>Entry</th>
              <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>Deleted by</th>
              <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>Deleted</th>
              <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.lg}`}>Purged</th>
              <th class={tableClasses.headCell}>
                <span class="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <For each={props.items}>
              {(item) => {
                const deletedBy = () =>
                  item.byToken ? "API token" : (item.deletedBy ?? "Unknown user");
                const wasPublished = () => item.stages.length > 0;
                return (
                  <tr class={tableClasses.row}>
                    <td class={`${tableClasses.cell} w-full max-w-0`}>
                      <div class="flex min-w-0 flex-col">
                        <span class="flex min-w-0 items-center gap-2 font-medium">
                          <span class="truncate" title={titleOf(item)}>
                            {titleOf(item)}
                          </span>
                          <Show when={wasPublished()}>
                            <span class="shrink-0">
                              <Badge tone="success">Was published</Badge>
                            </span>
                          </Show>
                        </span>
                        <span class="text-xs text-muted">
                          {item.modelName}
                          <span class="@2xl/table:hidden">
                            {" · deleted "}
                            <RelativeTime time={item.deletedAt} /> by {deletedBy()}
                          </span>
                        </span>
                      </div>
                    </td>
                    <td class={`${tableClasses.cell} ${tableClasses.hideBelow.md}`}>
                      <span class="flex items-center gap-2 text-[0.8125rem] whitespace-nowrap">
                        <Avatar name={deletedBy()} size="xs" />
                        {deletedBy()}
                      </span>
                    </td>
                    <td
                      class={`${tableClasses.cell} ${tableClasses.hideBelow.md} text-[0.8125rem] whitespace-nowrap text-muted`}
                    >
                      <RelativeTime time={item.deletedAt} />
                    </td>
                    <td
                      class={`${tableClasses.cell} ${tableClasses.hideBelow.lg} text-[0.8125rem] whitespace-nowrap text-muted`}
                    >
                      <RelativeTime time={item.purgeAt} />
                    </td>
                    <td class={`${tableClasses.cell} w-0 whitespace-nowrap`}>
                      <Show when={can("content:delete")}>
                        <div class="flex items-center justify-end gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy() !== null || !item.modelApiId}
                            onClick={() => void onRestore(item, wasPublished())}
                          >
                            <Icon name="history" class="size-3.5" />
                            <span aria-hidden="true">Restore</span>
                            <span class="sr-only">Restore {titleOf(item)}</span>
                          </Button>
                          <Menu>
                            <MenuTrigger
                              data-variant="ghost"
                              data-size="sm"
                              data-icon-only=""
                              aria-label={`More actions for ${titleOf(item)}`}
                              title="More actions"
                              disabled={busy() !== null}
                            >
                              <Icon name="ellipsis" />
                            </MenuTrigger>
                            <MenuContent align="end" class="min-w-52">
                              <Show when={wasPublished() && item.modelApiId}>
                                <MenuItem onSelect={() => void onRestore(item, false)}>
                                  <MenuItemIcon>
                                    <Icon name="pencil" />
                                  </MenuItemIcon>
                                  Restore as draft only
                                </MenuItem>
                                <MenuSeparator />
                              </Show>
                              <MenuItem
                                class="text-red-600 dark:text-red-400"
                                data-agent-confirm="Deletes this entry for good: it can't be restored"
                                onSelect={() => void onPurge(item)}
                              >
                                <MenuItemIcon>
                                  <Icon name="trash" />
                                </MenuItemIcon>
                                Delete forever
                              </MenuItem>
                            </MenuContent>
                          </Menu>
                        </div>
                      </Show>
                    </td>
                  </tr>
                );
              }}
            </For>
          </tbody>
        </table>
      </div>
      <AlertDialog controller={confirmPurge.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<string>>
          {(state) => (
            <div class="flex flex-col gap-4">
              <AlertDialogTitle class="text-base font-semibold">
                Delete “{state.payload}” forever?
              </AlertDialogTitle>
              <AlertDialogDescription class="text-sm text-muted">
                Its drafts, published versions, history and comments are deleted. This can't be
                undone.
              </AlertDialogDescription>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose data-variant="destructive" value="confirm">
                  Delete forever
                </AlertDialogClose>
              </div>
            </div>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
