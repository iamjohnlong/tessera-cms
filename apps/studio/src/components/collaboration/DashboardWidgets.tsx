import { useQuery } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { Badge, Card, Icon, Skeleton } from "@tessera/ui";
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItemIndicator,
  MenuTrigger,
} from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { For, Loading, Show } from "solid-js";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

/**
 * Dashboard widgets (ED-13, docs/DASHBOARD.md): translation status, content health, and the
 * menu that hides widgets per person (`dashboardWidgets.preferences`).
 */

/** The widgets a person can hide, in the order the menu lists them. */
export const DASHBOARD_WIDGETS = [
  { key: "tasks", label: "My tasks" },
  { key: "waiting", label: "Waiting for you" },
  { key: "recent", label: "Recently edited" },
  { key: "activity", label: "Recent activity" },
  { key: "upcoming", label: "Upcoming" },
  { key: "translation", label: "Translation status" },
  { key: "health", label: "Content health" },
  { key: "quickActions", label: "Quick actions" },
] as const;
export type DashboardWidget = (typeof DASHBOARD_WIDGETS)[number]["key"];

/** Whether the person hid `widget`; false while their preferences load. */
export function useHiddenWidgets() {
  const workspace = useWorkspace();
  const preferences = useQuery(() =>
    convexQuery(api.dashboardWidgets.preferences, { projectId: workspace().project._id }),
  );
  return (widget: DashboardWidget) => preferences.data?.hidden.includes(widget) ?? false;
}

/** "Customize": a checklist of the widgets to show. */
export function WidgetsMenu() {
  const workspace = useWorkspace();
  const hidden = useHiddenWidgets();
  const setHidden = useConvexMutation(api.dashboardWidgets.setHidden);
  return (
    <Menu>
      <MenuTrigger data-icon-only="" aria-label="Customize dashboard" title="Customize dashboard">
        <Icon name="layoutGrid" />
      </MenuTrigger>
      <MenuContent align="end" class="min-w-52">
        <MenuGroup>
          <MenuGroupLabel>Show on this dashboard</MenuGroupLabel>
          <For each={DASHBOARD_WIDGETS}>
            {(widget) => (
              <MenuCheckboxItem
                value={widget.key}
                checked={!hidden(widget.key)}
                onCheckedChange={(checked) =>
                  void setHidden({
                    projectId: workspace().project._id,
                    widget: widget.key,
                    hidden: checked !== true,
                  }).catch((error) =>
                    toast("Couldn't save your dashboard", {
                      description: toAppError(error).message,
                    }),
                  )
                }
              >
                <span class="flex size-4 items-center justify-center">
                  <MenuItemIndicator>
                    <Icon name="check" class="size-3.5" />
                  </MenuItemIndicator>
                </span>
                {widget.label}
              </MenuCheckboxItem>
            )}
          </For>
        </MenuGroup>
      </MenuContent>
    </Menu>
  );
}

/**
 * Per locale other than the default: the share of entries translated, outdated (the default
 * locale changed since) and missing, over the models with localized fields. Hidden where there's
 * nothing to translate.
 */
export function TranslationStatusCard() {
  const workspace = useWorkspace();
  const status = useQuery(() =>
    convexQuery(api.dashboardWidgets.translationStatus, {
      environmentId: workspace().environment._id,
    }),
  );
  const percent = (count: number) =>
    status.data && status.data.sampled > 0 ? (count / status.data.sampled) * 100 : 0;
  return (
    <Loading fallback={<Skeleton class="h-40 rounded-xl" />}>
      <Show when={status.data.locales.length > 0}>
        <Card
          title="Translation status"
          description={`${
            status.data.models.length > 2
              ? `${status.data.models.length} models with localized fields`
              : status.data.models.map((model) => model.displayName).join(" and ")
          }, compared with ${
            workspace().environment.locales.find(
              (l) => l.code === workspace().environment.defaultLocale,
            )?.displayName ?? workspace().environment.defaultLocale
          }.`}
        >
          <Show
            when={status.data.sampled > 0}
            fallback={<p class="m-0 text-xs text-muted">No entries to translate yet.</p>}
          >
            <ul class="m-0 flex list-none flex-col gap-4 p-0" aria-label="Translation status">
              <For each={status.data.locales}>
                {(locale) => {
                  const fresh = () => locale.translated - locale.outdated;
                  return (
                    <li class="flex flex-col gap-1.5">
                      <div class="flex items-baseline justify-between gap-2 text-[0.8125rem]">
                        <span class="font-medium">{locale.displayName}</span>
                        <span class="text-xs text-muted tabular-nums">
                          {Math.round(percent(locale.translated))}% translated
                        </span>
                      </div>
                      <div
                        class="flex h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/8"
                        role="img"
                        aria-label={`${locale.displayName}: ${fresh()} up to date, ${locale.outdated} outdated, ${locale.missing} missing`}
                      >
                        <span class="bg-emerald-500" style={{ width: `${percent(fresh())}%` }} />
                        <span
                          class="bg-amber-400"
                          style={{ width: `${percent(locale.outdated)}%` }}
                        />
                      </div>
                      <div class="flex gap-3 text-xs text-muted">
                        <span class="inline-flex items-center gap-1">
                          <span class="size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                          {fresh()} up to date
                        </span>
                        <span class="inline-flex items-center gap-1">
                          <span class="size-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                          {locale.outdated} outdated
                        </span>
                        <span class="inline-flex items-center gap-1">
                          <span
                            class="size-1.5 rounded-full bg-zinc-300 dark:bg-zinc-600"
                            aria-hidden="true"
                          />
                          {locale.missing} missing
                        </span>
                      </div>
                    </li>
                  );
                }}
              </For>
            </ul>
            <Show when={status.data.sampled < status.data.total}>
              <p class="m-0 mt-4 text-xs text-muted">
                Based on the {status.data.sampled} most recently edited of{" "}
                {status.data.total >= 500 ? "500+" : status.data.total} entries.
              </p>
            </Show>
          </Show>
        </Card>
      </Show>
    </Loading>
  );
}

/**
 * Content health: the open findings of the latest Content health agent run, stale drafts and
 * overdue tasks, each leading to where it's fixed.
 */
export function ContentHealthCard() {
  const workspace = useWorkspace();
  const health = useQuery(() =>
    convexQuery(api.dashboardWidgets.contentHealth, {
      environmentId: workspace().environment._id,
    }),
  );
  const search = () => ({ env: workspace().environment.apiId });
  const ROW =
    "flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 -mx-2 text-[0.8125rem] transition-colors hover:bg-canvas";
  return (
    <Card title="Content health" description="What needs attention in this environment.">
      <Loading fallback={<Skeleton class="h-24" />}>
        <div class="flex flex-col gap-3">
          <Show
            when={health.data.run}
            fallback={
              <p class="m-0 text-xs text-muted">
                Run the Content health agent from{" "}
                <Link
                  to="/projects/$slug/suggestions"
                  params={{ slug: workspace().project.slug }}
                  search={search()}
                  class="link"
                >
                  Suggestions
                </Link>{" "}
                to find empty required fields, images without alt text and brand issues.
              </p>
            }
          >
            {(run) => (
              <Link
                to="/projects/$slug/suggestions/$runId"
                params={{ slug: workspace().project.slug, runId: run().id }}
                search={search()}
                class="-mx-2 flex flex-col gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-canvas"
              >
                <span class="flex items-center justify-between gap-3 text-[0.8125rem]">
                  <span class="font-medium">
                    {run().open} open {run().open === 1 ? "finding" : "findings"}
                  </span>
                  <span class="flex gap-1">
                    <Show when={run().errors > 0}>
                      <Badge tone="danger">{run().errors} errors</Badge>
                    </Show>
                    <Show when={run().warnings > 0}>
                      <Badge tone="warning">{run().warnings} warnings</Badge>
                    </Show>
                    <Show when={run().info > 0}>
                      <Badge tone="info">{run().info} info</Badge>
                    </Show>
                  </span>
                </span>
                <Show when={run().top.length > 0}>
                  <ul class="m-0 flex list-none flex-col gap-1 p-0 text-xs text-muted">
                    <For each={run().top}>
                      {(issue) => (
                        <li class="flex justify-between gap-2">
                          <span class="truncate">{issue.title}</span>
                          <span class="tabular-nums">{issue.count}</span>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
                <span class="text-xs text-muted">
                  Latest run checked {run().processed} entries ·{" "}
                  <span class="text-brand">Review in Suggestions</span>
                </span>
              </Link>
            )}
          </Show>
          <div class="flex flex-col border-t border-line pt-2">
            <Link
              to="/projects/$slug/tasks"
              params={{ slug: workspace().project.slug }}
              search={{ ...search(), view: "overdue" }}
              class={ROW}
            >
              <span class="flex items-center gap-2">
                <Icon name="clock" class="size-3.5 text-muted" />
                Overdue tasks
              </span>
              <Badge tone={health.data.overdueTasks > 0 ? "danger" : "neutral"}>
                {health.data.overdueTasks >= 500 ? "500+" : health.data.overdueTasks}
              </Badge>
            </Link>
            <div class={ROW}>
              <span class="flex items-center gap-2">
                <Icon name="history" class="size-3.5 text-muted" />
                Not edited for {health.data.stale.days}+ days
              </span>
              <Badge tone={health.data.stale.count > 0 ? "warning" : "neutral"}>
                {health.data.stale.count >= 500 ? "500+" : health.data.stale.count}
              </Badge>
            </div>
          </div>
        </div>
      </Loading>
    </Card>
  );
}
