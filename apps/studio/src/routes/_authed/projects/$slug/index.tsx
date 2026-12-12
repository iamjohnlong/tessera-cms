import { useQuery } from "@tanstack/solid-query";
import { createFileRoute, Link } from "@tanstack/solid-router";
import { convexQuery } from "@tessera-cms/convex-solid";
import type { Permission } from "@tessera-cms/core";
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  Icon,
  type IconName,
  Page,
  PageHeader,
  RelativeTime,
  Skeleton,
  StatusBadge,
} from "@tessera-cms/ui";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuTrigger,
} from "@ui-sdk/solid/menu";
import type { FunctionReturnType } from "convex/server";
import { For, Loading, Show } from "solid-js";
import { DashboardApps } from "~/components/apps/AppLocations";
import { RecentActivityCard } from "~/components/collaboration/activity";
import {
  ContentHealthCard,
  TranslationStatusCard,
  useHiddenWidgets,
  WidgetsMenu,
} from "~/components/collaboration/DashboardWidgets";
import { MyTasksCard } from "~/components/collaboration/tasks";
import { UpcomingCard } from "~/components/publishing/Agenda";
import { WaitingCard } from "~/components/workflows/WaitingCard";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { entryStatus } from "~/lib/status";
import { useWorkspace } from "~/lib/workspace";

export const Route = createFileRoute("/_authed/projects/$slug/")({
  ssr: false,
  component: ProjectHome,
});

type Overview = FunctionReturnType<typeof api.dashboard.overview>;
type ModelStats = Overview["models"][number];

/** The backend's count cap (`COUNT_CAP` in convex/dashboard.ts): a count at it reads "500+". */
const COUNT_CAP = 500;
const formatCount = (count: number) => (count >= COUNT_CAP ? `${COUNT_CAP}+` : String(count));

/** Where a project opens: a greeting, its content at a glance, recent edits and next steps. */
function ProjectHome() {
  const workspace = useWorkspace();
  const me = useQuery(() => convexQuery(api.instance.me, {}));
  const overview = useQuery(() =>
    convexQuery(api.dashboard.overview, { environmentId: workspace().environment._id }),
  );
  const can = (permission: Permission) => workspace().permissions.includes(permission);
  // Widgets each person hid with Customize (components/collaboration/DashboardWidgets.tsx).
  const hidden = useHiddenWidgets();
  const hour = new Date().getHours();
  const greeting =
    hour < 5
      ? t("dashboard.goodEvening")
      : hour < 12
        ? t("dashboard.goodMorning")
        : hour < 18
          ? t("dashboard.goodAfternoon")
          : t("dashboard.goodEvening");
  const creatable = () =>
    (overview.data?.models ?? []).filter((model) => model.kind === "model" || model.total === 0);

  return (
    <Page width="wide">
      <PageHeader
        eyebrow={
          <>
            <span>{workspace().project.name}</span>
            <span aria-hidden="true">·</span>
            <span>{workspace().environment.displayName}</span>
          </>
        }
        title={
          <Loading fallback={greeting}>
            {me.data.username
              ? t("dashboard.greetingWithName", { greeting, name: me.data.username })
              : greeting}
          </Loading>
        }
        description={t("dashboard.heresWhatsHappeningInYourProject")}
        actions={
          <>
            <WidgetsMenu />
            <Show when={can("content:create") && creatable().length > 0}>
              <NewEntryMenu models={creatable()} />
            </Show>
          </>
        }
      />
      <Loading fallback={<DashboardSkeleton />}>
        <StatGrid overview={overview.data} />
        <div class="grid gap-6 lg:grid-cols-3">
          <div class="flex min-w-0 flex-col gap-6 lg:col-span-2">
            {/* Review workflows: entries waiting for this person (components/workflows). */}
            <Show when={!hidden("waiting")}>
              <WaitingCard />
            </Show>
            {/* Tasks and the activity feed (components/collaboration). */}
            <Show when={!hidden("tasks")}>
              <MyTasksCard />
            </Show>
            <Show when={!hidden("recent")}>
              <RecentlyEdited overview={overview.data} />
            </Show>
            <Show when={!hidden("activity")}>
              <RecentActivityCard />
            </Show>
            {/* The next scheduled publishes and releases (components/publishing). */}
            <Show when={!hidden("upcoming")}>
              <UpcomingCard />
            </Show>
            {/* Apps' dashboard widgets (components/apps, docs/APPS.md). */}
            <DashboardApps />
          </div>
          <div class="flex min-w-0 flex-col gap-6">
            <GettingStarted overview={overview.data} />
            {/* Translation status and content health (components/collaboration). */}
            <Show when={!hidden("translation")}>
              <TranslationStatusCard />
            </Show>
            <Show when={!hidden("health")}>
              <ContentHealthCard />
            </Show>
            <Show when={!hidden("quickActions")}>
              <QuickActions />
            </Show>
          </div>
        </div>
      </Loading>
    </Page>
  );
}

function NewEntryMenu(props: { models: ModelStats[] }) {
  const workspace = useWorkspace();
  return (
    <Menu>
      <MenuTrigger data-variant="solid">
        <Icon name="plus" />
        {t("common.newEntry")}
        <Icon name="chevronDown" class="size-3.5 opacity-70" />
      </MenuTrigger>
      <MenuContent align="end" class="min-w-52">
        <MenuGroup>
          <MenuGroupLabel>{t("dashboard.createIn")}</MenuGroupLabel>
          <For each={props.models}>
            {(model) => (
              <MenuItem
                render={(attributes) => (
                  <Link
                    {...attributes}
                    to="/projects/$slug/content/$modelApiId/$entryId"
                    params={{
                      slug: workspace().project.slug,
                      modelApiId: model.apiId,
                      entryId: "new",
                    }}
                    search={{ env: workspace().environment.apiId }}
                  />
                )}
              >
                <Icon name={model.kind === "singleton" ? "appWindow" : "fileText"} />
                {model.displayName}
              </MenuItem>
            )}
          </For>
        </MenuGroup>
      </MenuContent>
    </Menu>
  );
}

const STAT_SEGMENTS = [
  {
    key: "published",
    get label() {
      return t("dashboard.published");
    },
    dot: "bg-emerald-500",
  },
  {
    key: "changed",
    get label() {
      return t("dashboard.changed");
    },
    dot: "bg-amber-500",
  },
  {
    key: "draft",
    get label() {
      return t("dashboard.draft");
    },
    dot: "bg-zinc-300 dark:bg-zinc-600",
  },
] as const;

const STAT_CARD =
  "group relative flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-surface p-4 shadow-xs transition-colors hover:border-zinc-300 dark:hover:border-zinc-700";
const STRETCHED_LINK =
  "rounded-sm after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-brand";

/** Entries per content model by status, then assets and (for schema builders) proposals. */
function StatGrid(props: { overview: Overview }) {
  const workspace = useWorkspace();
  const slug = () => workspace().project.slug;
  const env = () => workspace().environment.apiId;
  return (
    <ul
      aria-label={t("dashboard.overview")}
      class="grid grid-cols-2 gap-3 lg:grid-cols-[repeat(auto-fill,minmax(15rem,1fr))]"
    >
      <For each={props.overview.models}>
        {(model) => (
          <li class={STAT_CARD}>
            <div class="flex items-center justify-between gap-2">
              <Link
                to="/projects/$slug/content/$modelApiId"
                params={{ slug: slug(), modelApiId: model.apiId }}
                search={{ env: env() }}
                class={`flex min-w-0 items-center gap-2 text-[0.8125rem] font-medium text-muted transition-colors group-hover:text-ink ${STRETCHED_LINK}`}
              >
                <Icon
                  name={model.kind === "singleton" ? "appWindow" : "fileText"}
                  class="size-4 shrink-0"
                />
                <span class="truncate" title={model.displayName}>
                  {model.displayName}
                </span>
              </Link>
              <Icon
                name="arrowRight"
                class="size-3.5 shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100"
              />
            </div>
            <div class="flex items-baseline gap-1.5">
              <span class="text-2xl leading-none font-semibold tracking-tight tabular-nums">
                {formatCount(model.total)}
              </span>
              <span class="text-xs text-muted">
                {t("dashboard.entries", { count: model.total })}
              </span>
            </div>
            <div class="flex h-1.5 overflow-hidden rounded-full bg-canvas" aria-hidden="true">
              <For each={STAT_SEGMENTS}>
                {(segment) => (
                  <span
                    class={segment.dot}
                    style={{
                      width: `${model.total ? (model[segment.key] / model.total) * 100 : 0}%`,
                    }}
                  />
                )}
              </For>
            </div>
            <p class="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
              <For
                each={STAT_SEGMENTS.filter((segment) => model[segment.key] > 0)}
                fallback={<span>{t("dashboard.nothingWrittenYet")}</span>}
              >
                {(segment) => (
                  <span class="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" class={`size-1.5 rounded-full ${segment.dot}`} />
                    <span class="tabular-nums">{model[segment.key]}</span> {segment.label}
                    {segment.key === "draft" && model.draft !== 1 ? "s" : ""}
                  </span>
                )}
              </For>
            </p>
          </li>
        )}
      </For>
      <li class={STAT_CARD}>
        <div class="flex items-center justify-between gap-2">
          <Link
            to="/projects/$slug/assets"
            params={{ slug: slug() }}
            search={{ env: env() }}
            class={`flex items-center gap-2 text-[0.8125rem] font-medium text-muted transition-colors group-hover:text-ink ${STRETCHED_LINK}`}
          >
            <Icon name="image" class="size-4" />
            {t("common.assets")}
          </Link>
          <Icon
            name="arrowRight"
            class="size-3.5 text-muted opacity-0 transition-opacity group-hover:opacity-100"
          />
        </div>
        <div class="flex items-baseline gap-1.5">
          <span class="text-2xl leading-none font-semibold tracking-tight tabular-nums">
            {formatCount(props.overview.assets)}
          </span>
          <span class="text-xs text-muted">
            {t("dashboard.files", { count: props.overview.assets })}
          </span>
        </div>
        <p class="mt-auto text-xs text-muted">{t("dashboard.imagesVideosAndDocuments")}</p>
      </li>
      <Show when={props.overview.proposals}>
        {(proposals) => (
          <li class={STAT_CARD}>
            <div class="flex items-center justify-between gap-2">
              <Link
                to="/projects/$slug/schema"
                params={{ slug: slug() }}
                search={{ env: env() }}
                class={`flex items-center gap-2 text-[0.8125rem] font-medium text-muted transition-colors group-hover:text-ink ${STRETCHED_LINK}`}
              >
                <Icon name="gitBranch" class="size-4" />
                {t("dashboard.schemaProposals")}
              </Link>
              <Icon
                name="arrowRight"
                class="size-3.5 text-muted opacity-0 transition-opacity group-hover:opacity-100"
              />
            </div>
            <div class="flex items-baseline gap-1.5">
              <span class="text-2xl leading-none font-semibold tracking-tight tabular-nums">
                {formatCount(proposals())}
              </span>
              <span class="text-xs text-muted">{t("dashboard.pending")}</span>
            </div>
            <p class="mt-auto text-xs text-muted">
              {t("dashboard.draftedChangesWaitingForReview")}
            </p>
          </li>
        )}
      </Show>
    </ul>
  );
}

function RecentlyEdited(props: { overview: Overview }) {
  const workspace = useWorkspace();
  const slug = () => workspace().project.slug;
  const env = () => workspace().environment.apiId;
  const firstModel = () =>
    props.overview.models.find((model) => model.kind === "model" || model.total === 0);
  return (
    <Card
      title={t("dashboard.recentlyEdited")}
      description={t("dashboard.theLatestDraftsAcrossEveryModel")}
      flush
    >
      <ul class="divide-y divide-line">
        <For
          each={props.overview.recent}
          fallback={
            <li>
              <EmptyState
                icon="fileText"
                title={t("dashboard.noEntriesYet")}
                description={
                  props.overview.models.length === 0
                    ? t("dashboard.contentLivesInModelsAddOne")
                    : t("dashboard.entriesYouAndYourTeamEdit")
                }
                action={
                  <>
                    <Show when={workspace().permissions.includes("content:create") && firstModel()}>
                      {(model) => (
                        <Button
                          size="sm"
                          render={(attributes) => (
                            <Link
                              {...attributes}
                              to="/projects/$slug/content/$modelApiId/$entryId"
                              params={{ slug: slug(), modelApiId: model().apiId, entryId: "new" }}
                              search={{ env: env() }}
                            />
                          )}
                        >
                          <Icon name="plus" />
                          {t("dashboard.new", { displayName: model().displayName })}
                        </Button>
                      )}
                    </Show>
                    <Show
                      when={
                        props.overview.models.length === 0 &&
                        workspace().permissions.includes("schema:write")
                      }
                    >
                      <Button
                        size="sm"
                        render={(attributes) => (
                          <Link
                            {...attributes}
                            to="/projects/$slug/schema"
                            params={{ slug: slug() }}
                            search={{ env: env() }}
                          />
                        )}
                      >
                        <Icon name="database" />
                        {t("dashboard.openTheSchema")}
                      </Button>
                    </Show>
                  </>
                }
              />
            </li>
          }
        >
          {(entry) => (
            <li class="group/row relative flex items-center gap-3 px-5 py-3 transition-colors hover:bg-canvas/70">
              <span class="flex size-8 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-muted">
                <Icon name="fileText" class="size-4" />
              </span>
              <div class="flex min-w-0 flex-1 flex-col">
                <Link
                  to="/projects/$slug/content/$modelApiId/$entryId"
                  params={{ slug: slug(), modelApiId: entry.modelApiId, entryId: entry.id }}
                  search={{ env: env() }}
                  class={`truncate text-sm font-medium ${entry.title ? "" : "text-muted italic"} rounded-sm after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-brand focus-visible:after:ring-inset`}
                  title={entry.title ?? t("common.untitled")}
                >
                  {entry.title ?? t("common.untitled")}
                </Link>
                <span class="text-xs text-muted">
                  {entry.modelName}
                  <span class="sm:hidden">
                    {" · "}
                    <RelativeTime time={entry.updatedAt} />
                  </span>
                </span>
              </div>
              <StatusBadge status={entryStatus(entry)} />
              <span class="hidden w-36 shrink-0 items-center justify-end gap-2 text-xs text-muted sm:flex">
                <Show when={entry.editor}>
                  {(editor) => (
                    <span title={t("dashboard.editedBy", { editor: editor() })} class="flex">
                      <Avatar name={editor()} size="xs" />
                    </span>
                  )}
                </Show>
                <RelativeTime time={entry.updatedAt} />
              </span>
            </li>
          )}
        </For>
      </ul>
    </Card>
  );
}

/** The first steps, while the project is still close to empty. */
function GettingStarted(props: { overview: Overview }) {
  const workspace = useWorkspace();
  const can = (permission: Permission) => workspace().permissions.includes(permission);
  const entries = () => props.overview.models.reduce((sum, model) => sum + model.total, 0);
  const firstModel = () => props.overview.models[0];
  const steps = () => [
    {
      label: t("dashboard.modelYourContent"),
      description: t("dashboard.addAModelWithTheFields"),
      done: props.overview.models.length > 0,
      allowed: can("schema:write"),
      link: { to: "/projects/$slug/schema" as const },
    },
    {
      label: t("dashboard.writeTheFirstEntry"),
      description: t("dashboard.fillInADraftAndPublish"),
      done: entries() > 0,
      allowed: can("content:create") && firstModel() !== undefined,
      link: firstModel()
        ? {
            to: "/projects/$slug/content/$modelApiId/$entryId" as const,
            params: { modelApiId: firstModel()?.apiId ?? "", entryId: "new" },
          }
        : { to: "/projects/$slug/schema" as const },
    },
    {
      label: t("dashboard.uploadAnAsset"),
      description: t("dashboard.imagesVideosAndDocumentsForYour"),
      done: props.overview.assets > 0,
      allowed: can("content:create"),
      link: { to: "/projects/$slug/assets" as const },
    },
    {
      label: t("dashboard.createAnApiToken"),
      description: t("dashboard.readContentFromYourSiteOr"),
      done: (props.overview.tokens ?? 0) > 0,
      allowed: props.overview.tokens !== null,
      link: { to: "/projects/$slug/settings" as const, hash: "api-tokens" },
    },
  ];
  const visible = () => steps().filter((step) => step.allowed || step.done);
  const doneCount = () => visible().filter((step) => step.done).length;
  const show = () =>
    props.overview.models.length === 0 || entries() === 0 || props.overview.tokens === 0;

  return (
    <Show when={show() && visible().length > 0}>
      <Card
        title={t("dashboard.getStarted")}
        description={t("dashboard.ofDone", { doneCount: doneCount(), count: visible().length })}
        flush
      >
        <div class="h-1 bg-canvas" aria-hidden="true">
          <div
            class="h-full bg-brand transition-[width]"
            style={{ width: `${(doneCount() / visible().length) * 100}%` }}
          />
        </div>
        <ol class="flex flex-col p-2">
          <For each={visible()}>
            {(step) => (
              <li>
                <Link
                  to={step.link.to}
                  params={{
                    slug: workspace().project.slug,
                    ...("params" in step.link ? step.link.params : {}),
                  }}
                  search={{ env: workspace().environment.apiId }}
                  hash={"hash" in step.link ? step.link.hash : undefined}
                  class="group flex items-start gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-canvas"
                >
                  <span
                    class={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border ${
                      step.done
                        ? "border-transparent bg-emerald-500 text-white"
                        : "border-zinc-300 dark:border-zinc-600"
                    }`}
                  >
                    <Show when={step.done}>
                      <Icon name="check" class="size-3" label={t("common.done")} />
                    </Show>
                  </span>
                  <span class="flex min-w-0 flex-1 flex-col">
                    <span
                      class={`text-sm font-medium ${step.done ? "text-muted line-through decoration-zinc-400/60" : ""}`}
                    >
                      {step.label}
                    </span>
                    <span class="text-xs text-muted">{step.description}</span>
                  </span>
                  <Icon
                    name="chevronRight"
                    class="mt-0.5 size-4 shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100"
                  />
                </Link>
              </li>
            )}
          </For>
        </ol>
      </Card>
    </Show>
  );
}

/** Shortcuts to the places people go next, limited to what the caller may do. */
function QuickActions() {
  const workspace = useWorkspace();
  const can = (permission: Permission) => workspace().permissions.includes(permission);
  const actions = (): {
    label: string;
    description: string;
    icon: IconName;
    to:
      | "/projects/$slug/schema"
      | "/projects/$slug/playground"
      | "/projects/$slug/assets"
      | "/projects/$slug/settings";
    hash?: string;
  }[] => [
    ...(can("schema:write")
      ? [
          {
            label: t("dashboard.openTheSchema"),
            description: t("dashboard.modelsComponentsAndEnumerations"),
            icon: "database" as const,
            to: "/projects/$slug/schema" as const,
          },
        ]
      : []),
    {
      label: t("common.apiPlayground"),
      description: t("dashboard.queryContentWithGraphql"),
      icon: "terminal",
      to: "/projects/$slug/playground",
    },
    {
      label: t("dashboard.browseAssets"),
      description: t("dashboard.uploadAndManageFiles"),
      icon: "image",
      to: "/projects/$slug/assets",
    },
    ...(can("members:manage")
      ? [
          {
            label: t("dashboard.invitePeople"),
            description: t("dashboard.addTeammatesWithARole"),
            icon: "users" as const,
            to: "/projects/$slug/settings" as const,
            hash: "members",
          },
        ]
      : []),
  ];
  return (
    <Card title={t("dashboard.quickActions")} flush>
      <ul class="flex flex-col p-2">
        <For each={actions()}>
          {(action) => (
            <li>
              <Link
                to={action.to}
                params={{ slug: workspace().project.slug }}
                search={{ env: workspace().environment.apiId }}
                hash={action.hash}
                class="group flex items-center gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-canvas"
              >
                <span class="flex size-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-muted shadow-xs transition-colors group-hover:text-brand">
                  <Icon name={action.icon} class="size-4" />
                </span>
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="text-sm font-medium">{action.label}</span>
                  <span class="truncate text-xs text-muted">{action.description}</span>
                </span>
                <Icon
                  name="chevronRight"
                  class="size-4 shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100"
                />
              </Link>
            </li>
          )}
        </For>
      </ul>
    </Card>
  );
}

/** A widget card in outline: its header (title and description), then `rows` list rows. */
function WidgetSkeleton(props: { rows: number }) {
  return (
    <div class="flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-xs">
      <div class="flex flex-col gap-1.5 border-b border-line px-5 py-4">
        <Skeleton class="my-0.5 h-4 w-28" />
        <Skeleton class="my-0.5 h-3.5 w-56 max-w-full" />
      </div>
      <For each={Array.from({ length: props.rows })}>
        {() => (
          <div class="flex h-[3.75rem] items-center gap-3 border-b border-line px-5 last:border-b-0">
            <Skeleton class="size-8 rounded-lg" />
            <Skeleton class="h-3.5 w-1/3" />
            <Skeleton class="ms-auto h-3 w-16" />
          </div>
        )}
      </For>
    </div>
  );
}

/**
 * The overview while it loads: one stat card per content model plus assets (the workspace already
 * knows how many), then the two widget columns.
 */
function DashboardSkeleton() {
  const workspace = useWorkspace();
  const cards = () =>
    workspace().snapshot.models.filter((model) => model.kind !== "component").length + 1;
  return (
    <div role="status" class="flex flex-col gap-6">
      <span class="sr-only">{t("dashboard.loadingTheOverview")}</span>
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-[repeat(auto-fill,minmax(15rem,1fr))]">
        <For each={Array.from({ length: cards() })}>
          {() => (
            <div class={STAT_CARD}>
              <div class="flex h-5 items-center gap-2">
                <Skeleton class="size-4 rounded" />
                <Skeleton class="h-3.5 w-20" />
              </div>
              <Skeleton class="h-6 w-16" />
              <Skeleton class="h-1.5 w-full rounded-full" />
              <Skeleton class="my-0.5 h-3 w-36 max-w-full" />
            </div>
          )}
        </For>
      </div>
      <div class="grid gap-6 lg:grid-cols-3">
        <div class="flex min-w-0 flex-col gap-6 lg:col-span-2">
          <WidgetSkeleton rows={3} />
          <WidgetSkeleton rows={4} />
        </div>
        <div class="flex min-w-0 flex-col gap-6">
          <WidgetSkeleton rows={1} />
          <WidgetSkeleton rows={2} />
        </div>
      </div>
    </div>
  );
}
