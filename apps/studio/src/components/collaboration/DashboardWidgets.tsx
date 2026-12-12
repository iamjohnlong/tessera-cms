import { useQuery } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { Badge, Card, Icon, Skeleton } from "@tessera-cms/ui";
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
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

/**
 * Dashboard widgets (ED-13, docs/DASHBOARD.md): translation status, content health, and the
 * menu that hides widgets per person (`dashboardWidgets.preferences`).
 */

/** The widgets a person can hide, in the order the menu lists them. */
export const DASHBOARD_WIDGETS = [
  {
    key: "tasks",
    get label() {
      return t("common.myTasks");
    },
  },
  {
    key: "waiting",
    get label() {
      return t("dashboardWidgets.waitingForYou");
    },
  },
  {
    key: "recent",
    get label() {
      return t("dashboardWidgets.recentlyEdited");
    },
  },
  {
    key: "activity",
    get label() {
      return t("dashboardWidgets.recentActivity");
    },
  },
  {
    key: "upcoming",
    get label() {
      return t("common.scheduled");
    },
  },
  {
    key: "translation",
    get label() {
      return t("dashboardWidgets.translationStatus");
    },
  },
  {
    key: "health",
    get label() {
      return t("dashboardWidgets.contentHealth");
    },
  },
  {
    key: "quickActions",
    get label() {
      return t("dashboardWidgets.quickActions");
    },
  },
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
      <MenuTrigger
        data-icon-only=""
        aria-label={t("dashboardWidgets.customizeDashboard")}
        title={t("dashboardWidgets.customizeDashboard")}
      >
        <Icon name="layoutGrid" />
      </MenuTrigger>
      <MenuContent align="end" class="min-w-52">
        <MenuGroup>
          <MenuGroupLabel>{t("dashboardWidgets.showOnThisDashboard")}</MenuGroupLabel>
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
                    toast(t("dashboardWidgets.couldntSaveYourDashboard"), {
                      description: toAppError(error).message,
                    }),
                  )
                }
              >
                <MenuItemIndicator>
                  <Icon name="check" class="size-3.5" />
                </MenuItemIndicator>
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
    <Loading
      fallback={
        <Card title={t("dashboardWidgets.translationStatus")} description={<DescriptionSkeleton />}>
          {/* One row per locale other than the default, as the card lists them. */}
          <ul class="m-0 flex list-none flex-col gap-4 p-0" aria-hidden="true">
            <For
              each={workspace().environment.locales.filter(
                (locale) => locale.code !== workspace().environment.defaultLocale,
              )}
            >
              {(locale) => (
                <li class="flex flex-col gap-1.5">
                  <div class="flex items-baseline justify-between gap-2 text-[0.8125rem]">
                    <span class="font-medium">{locale.displayName}</span>
                    <Skeleton class="h-3 w-20" />
                  </div>
                  <Skeleton class="h-1.5 w-full rounded-full" />
                  <Skeleton class="my-0.5 h-3 w-48 max-w-full" />
                </li>
              )}
            </For>
          </ul>
        </Card>
      }
    >
      <Show when={status.data.locales.length > 0}>
        <Card
          title={t("dashboardWidgets.translationStatus")}
          description={t("dashboardWidgets.comparedWith", {
            value:
              status.data.models.length > 2
                ? t("dashboardWidgets.modelsWithLocalizedFields", {
                    count: status.data.models.length,
                  })
                : status.data.models.map((model) => model.displayName).join(t("common.and")),
            displayName:
              workspace().environment.locales.find(
                (l) => l.code === workspace().environment.defaultLocale,
              )?.displayName ?? workspace().environment.defaultLocale,
          })}
        >
          <Show
            when={status.data.sampled > 0}
            fallback={
              <p class="m-0 text-xs text-muted">{t("dashboardWidgets.noEntriesToTranslateYet")}</p>
            }
          >
            <ul
              class="m-0 flex list-none flex-col gap-4 p-0"
              aria-label={t("dashboardWidgets.translationStatus")}
            >
              <For each={status.data.locales}>
                {(locale) => {
                  const fresh = () => locale.translated - locale.outdated;
                  return (
                    <li class="flex flex-col gap-1.5">
                      <div class="flex items-baseline justify-between gap-2 text-[0.8125rem]">
                        <span class="font-medium">{locale.displayName}</span>
                        <span class="text-xs text-muted tabular-nums">
                          {t("dashboardWidgets.translated", {
                            value: Math.round(percent(locale.translated)),
                          })}
                        </span>
                      </div>
                      <div
                        class="flex h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/8"
                        role="img"
                        aria-label={t("dashboardWidgets.upToDateOutdatedMissing", {
                          displayName: locale.displayName,
                          fresh: fresh(),
                          outdated: locale.outdated,
                          missing: locale.missing,
                        })}
                      >
                        <span class="bg-emerald-500" style={{ width: `${percent(fresh())}%` }} />
                        <span
                          class="bg-amber-400"
                          style={{ width: `${percent(locale.outdated)}%` }}
                        />
                      </div>
                      <div class="flex gap-3 text-xs text-muted">
                        <span class="inline-flex items-center gap-1">
                          <Trans
                            message="dashboardWidgets.upToDate"
                            values={{
                              span: (
                                <span
                                  class="size-1.5 rounded-full bg-emerald-500"
                                  aria-hidden="true"
                                />
                              ),
                              fresh: fresh(),
                            }}
                          />
                        </span>
                        <span class="inline-flex items-center gap-1">
                          <Trans
                            message="dashboardWidgets.outdated"
                            values={{
                              span: (
                                <span
                                  class="size-1.5 rounded-full bg-amber-400"
                                  aria-hidden="true"
                                />
                              ),
                              outdated: locale.outdated,
                            }}
                          />
                        </span>
                        <span class="inline-flex items-center gap-1">
                          <Trans
                            message="dashboardWidgets.missing"
                            values={{
                              span: (
                                <span
                                  class="size-1.5 rounded-full bg-zinc-300 dark:bg-zinc-600"
                                  aria-hidden="true"
                                />
                              ),
                              missing: locale.missing,
                            }}
                          />
                        </span>
                      </div>
                    </li>
                  );
                }}
              </For>
            </ul>
            <Show when={status.data.sampled < status.data.total}>
              <p class="m-0 mt-4 text-xs text-muted">
                {t("dashboardWidgets.basedOnTheMostRecentlyEdited", {
                  sampled: status.data.sampled,
                  value: status.data.total >= 500 ? "500+" : status.data.total,
                })}
              </p>
            </Show>
          </Show>
        </Card>
      </Show>
    </Loading>
  );
}

/** A card description's two lines while it loads (it names what the card counts). */
function DescriptionSkeleton() {
  return (
    <span class="flex flex-col py-0.5" aria-hidden="true">
      <Skeleton class="my-[3px] h-3.5 w-full" />
      <Skeleton class="my-[3px] h-3.5 w-1/2" />
    </span>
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
    <Card
      title={t("dashboardWidgets.contentHealth")}
      description={t("dashboardWidgets.whatNeedsAttentionInThisEnvironment")}
    >
      <Loading
        fallback={
          <div class="flex flex-col gap-3" aria-hidden="true">
            <div class="flex flex-col">
              <Skeleton class="my-0.5 h-3 w-full" />
              <Skeleton class="my-0.5 h-3 w-full" />
              <Skeleton class="my-0.5 h-3 w-1/3" />
            </div>
            <For each={["w-24", "w-28"]}>
              {(width) => (
                <div class="flex h-8 items-center justify-between gap-3">
                  <Skeleton class={`h-3.5 ${width}`} />
                  <Skeleton class="h-5 w-6 rounded-md" />
                </div>
              )}
            </For>
          </div>
        }
      >
        <div class="flex flex-col gap-3">
          <Show
            when={health.data.run}
            fallback={
              <p class="m-0 text-xs text-muted">
                <Trans
                  message="dashboardWidgets.runTheContentHealthAgentFrom"
                  tags={{
                    link: (children) => (
                      <Link
                        to="/projects/$slug/suggestions"
                        params={{ slug: workspace().project.slug }}
                        search={search()}
                        class="link"
                      >
                        {children}
                      </Link>
                    ),
                  }}
                />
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
                    {t("dashboardWidgets.open", { open: run().open })}
                  </span>
                  <span class="flex gap-1">
                    <Show when={run().errors > 0}>
                      <Badge tone="danger">
                        {t("dashboardWidgets.errors", { errors: run().errors })}
                      </Badge>
                    </Show>
                    <Show when={run().warnings > 0}>
                      <Badge tone="warning">
                        {t("dashboardWidgets.warnings", { warnings: run().warnings })}
                      </Badge>
                    </Show>
                    <Show when={run().info > 0}>
                      <Badge tone="info">{t("dashboardWidgets.info", { info: run().info })}</Badge>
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
                  <Trans
                    message="dashboardWidgets.latestRunCheckedEntriesReviewIn"
                    values={{ processed: run().processed }}
                    tags={{ span: (children) => <span class="text-brand">{children}</span> }}
                  />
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
                {t("dashboardWidgets.overdueTasks")}
              </span>
              <Badge tone={health.data.overdueTasks > 0 ? "danger" : "neutral"}>
                {health.data.overdueTasks >= 500 ? "500+" : health.data.overdueTasks}
              </Badge>
            </Link>
            <div class={ROW}>
              <span class="flex items-center gap-2">
                <Icon name="history" class="size-3.5 text-muted" />
                {t("dashboardWidgets.notEditedForDays", { days: health.data.stale.days })}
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
