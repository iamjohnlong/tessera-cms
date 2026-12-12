import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { Card, EmptyState, Icon, ListSkeleton, RelativeTime } from "@tessera-cms/ui";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Match, Show, Switch } from "solid-js";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { ScheduleDialog } from "./ScheduleDialog";
import {
  type AgendaItem,
  describeAction,
  formatWhen,
  ReleaseStatusBadge,
  ScheduleStatusBadge,
} from "./shared";

/**
 * Scheduled actions and releases as rows: what runs, when, and how it went, linking to the
 * entry or release. With `actions`, pending ones can be rescheduled or cancelled from a ⋯ menu.
 */
export function AgendaList(props: {
  items: AgendaItem[];
  actions?: boolean;
  /** Shown when there are no items. */
  empty: JSX.Element;
}) {
  const workspace = useWorkspace();
  const cancelSchedule = useConvexMutation(api.scheduling.cancel);
  const unscheduleRelease = useConvexMutation(api.releases.unschedule);
  const [moving, setMoving] = createSignal<Extract<AgendaItem, { kind: "schedule" }> | null>(null);
  const canPublish = () => workspace().permissions.includes("content:publish");
  const stageName = (apiId: string) =>
    workspace().environment.stages.find((stage) => stage.apiId === apiId)?.displayName ?? apiId;
  const attempt = async (run: () => Promise<unknown>, done: string) => {
    try {
      await run();
      toast(done);
    } catch (caught) {
      toast(t("common.somethingWentWrong"), { description: toAppError(caught).message });
    }
  };
  const linkClass =
    "truncate text-sm font-medium rounded-sm after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-brand focus-visible:after:ring-inset";

  return (
    <>
      <ul class="@container m-0 flex list-none flex-col divide-y divide-line p-0">
        <For each={props.items} fallback={<li>{props.empty}</li>}>
          {(item) => (
            <li class="group/row relative flex items-center gap-3 px-5 py-3 transition-colors hover:bg-canvas/70">
              <span
                class={`flex size-8 shrink-0 items-center justify-center rounded-lg border border-line ${
                  item.kind === "release" ? "bg-canvas text-muted" : "bg-brand-soft text-brand"
                }`}
              >
                <Icon name={item.kind === "release" ? "layers" : "clock"} class="size-4" />
              </span>
              <div class="flex min-w-0 flex-1 flex-col">
                <Switch>
                  <Match when={item.kind === "release" && item}>
                    {(release) => (
                      <>
                        <Link
                          to="/projects/$slug/releases/$releaseId"
                          params={{ slug: workspace().project.slug, releaseId: release().id }}
                          search={{ env: workspace().environment.apiId }}
                          class={linkClass}
                          title={release().name}
                        >
                          {release().name}
                        </Link>
                        <span class="text-xs text-muted">
                          <Trans
                            message="agenda.release"
                            values={{
                              itemCount: release().itemCount,
                              relativeTime: <RelativeTime time={release().runAt} />,
                            }}
                            tags={{
                              span: (children) => <span class="@xl:hidden">{children}</span>,
                            }}
                          />
                        </span>
                      </>
                    )}
                  </Match>
                  <Match when={item.kind === "schedule" && item}>
                    {(schedule) => (
                      <>
                        <Show
                          when={schedule().entry}
                          fallback={
                            <span class="text-sm text-muted italic">
                              {t("common.deletedEntry")}
                            </span>
                          }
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
                              class={`${linkClass} ${entry().title ? "" : "text-muted italic"}`}
                              title={entry().title ?? t("common.untitled")}
                            >
                              {entry().title ?? t("common.untitled")}
                            </Link>
                          )}
                        </Show>
                        <span class="text-xs text-muted">
                          {describeAction(schedule(), stageName)}
                          {schedule().entry ? ` · ${schedule().entry?.modelName}` : ""}
                          {schedule().createdBy
                            ? t("agenda.by", { createdBy: schedule().createdBy })
                            : ""}
                          <span class="@xl:hidden">
                            {" · "}
                            <RelativeTime time={schedule().runAt} />
                          </span>
                        </span>
                      </>
                    )}
                  </Match>
                </Switch>
                <Show when={item.error}>
                  {(error) => (
                    <span class="mt-0.5 line-clamp-2 text-xs text-red-600 dark:text-red-400">
                      {error().message}
                    </span>
                  )}
                </Show>
              </div>
              <span class="hidden shrink-0 flex-col items-end text-xs @xl:flex">
                <span class="text-ink tabular-nums">{formatWhen(item.runAt)}</span>
                <RelativeTime time={item.runAt} class="text-muted" />
              </span>
              <span class="flex w-24 shrink-0 justify-end">
                {item.kind === "release" ? (
                  <ReleaseStatusBadge status={item.status} />
                ) : (
                  <ScheduleStatusBadge status={item.status} />
                )}
              </span>
              <Show when={props.actions && canPublish()}>
                <span class="relative z-10 flex w-7 shrink-0 justify-end">
                  <Show
                    when={
                      (item.kind === "schedule" && item.status === "pending") ||
                      (item.kind === "release" && item.status === "scheduled")
                    }
                  >
                    <Menu>
                      <MenuTrigger
                        data-variant="ghost"
                        data-icon-only=""
                        data-size="sm"
                        aria-label={t("agenda.scheduledItemOptions")}
                        title={t("common.options")}
                      >
                        <Icon name="ellipsis" />
                      </MenuTrigger>
                      <MenuContent align="end" class="min-w-44">
                        <Show when={item.kind === "schedule" && item}>
                          {(schedule) => (
                            <>
                              <MenuItem onSelect={() => setMoving(schedule())}>
                                <MenuItemIcon>
                                  <Icon name="calendar" />
                                </MenuItemIcon>
                                {t("agenda.reschedule")}
                              </MenuItem>
                              <MenuSeparator />
                              <MenuItem
                                class="text-red-600 dark:text-red-400"
                                data-agent-confirm={t("agenda.cancelsThisScheduledAction")}
                                onSelect={() =>
                                  void attempt(
                                    () => cancelSchedule({ scheduleId: schedule().id }),
                                    t("common.scheduleCancelled"),
                                  )
                                }
                              >
                                <MenuItemIcon>
                                  <Icon name="x" />
                                </MenuItemIcon>
                                {t("agenda.cancelSchedule")}
                              </MenuItem>
                            </>
                          )}
                        </Show>
                        <Show when={item.kind === "release" && item}>
                          {(release) => (
                            <MenuItem
                              class="text-red-600 dark:text-red-400"
                              data-agent-confirm={t("agenda.takesThisReleaseOffTheSchedule")}
                              onSelect={() =>
                                void attempt(
                                  () => unscheduleRelease({ releaseId: release().id }),
                                  t("agenda.releaseUnscheduled"),
                                )
                              }
                            >
                              <MenuItemIcon>
                                <Icon name="x" />
                              </MenuItemIcon>
                              {t("agenda.cancelSchedule")}
                            </MenuItem>
                          )}
                        </Show>
                      </MenuContent>
                    </Menu>
                  </Show>
                </span>
              </Show>
            </li>
          )}
        </For>
      </ul>
      <Show when={moving()}>
        {(schedule) => (
          <ScheduleDialog
            entryId={schedule().entryId}
            action={schedule().action}
            reschedule={{ scheduleId: schedule().id, runAt: schedule().runAt }}
            open
            onOpenChange={(open) => {
              if (!open) setMoving(null);
            }}
          />
        )}
      </Show>
    </>
  );
}

/** The dashboard's "Scheduled" card: the next five scheduled actions and releases. */
export function UpcomingCard() {
  const workspace = useWorkspace();
  const upcoming = useQuery(() =>
    convexQuery(api.scheduling.agenda, {
      environmentId: workspace().environment._id,
      filter: "pending",
      limit: 5,
    }),
  );
  return (
    <Card
      title={t("common.scheduled")}
      description={t("agenda.whatGoesLiveOrOfflineNext")}
      flush
      actions={
        <Link
          to="/projects/$slug/scheduled"
          params={{ slug: workspace().project.slug }}
          search={{ env: workspace().environment.apiId }}
          class="inline-flex items-center gap-1 text-[0.8125rem] font-medium text-muted transition-colors hover:text-ink"
        >
          {t("agenda.viewAll")}
          <Icon name="arrowRight" class="size-3.5" />
        </Link>
      }
    >
      <Loading fallback={<ListSkeleton rows={2} />}>
        <AgendaList
          items={upcoming.data}
          empty={
            <EmptyState
              icon="calendar"
              title={t("agenda.nothingScheduled")}
              description={t("agenda.scheduleAPublishFromAnEntrys")}
            />
          }
        />
      </Loading>
    </Card>
  );
}
