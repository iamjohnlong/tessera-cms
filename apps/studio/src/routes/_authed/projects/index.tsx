import { useQuery } from "@tanstack/solid-query";
import { createFileRoute, Link } from "@tanstack/solid-router";
import { convexQuery } from "@tessera-cms/convex-solid";
import {
  Button,
  Card,
  EmptyState,
  Icon,
  Page,
  PageHeader,
  RelativeTime,
  Skeleton,
} from "@tessera-cms/ui";
import { createSignal, For, Loading, Show } from "solid-js";
import { NewProjectDrawer } from "~/components/projects/NewProjectDrawer";
import { AppShell } from "~/components/shell/AppShell";
import { Breadcrumbs } from "~/components/shell/Breadcrumbs";
import { BrandHeader, ProjectsGroup } from "~/components/shell/navigation";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api } from "~/lib/convex";

export const Route = createFileRoute("/_authed/projects/")({
  ssr: false,
  component: ProjectsPage,
});

/** The backend's count cap (`COUNT_CAP` in convex/dashboard.ts): a count at it reads "500+". */
const COUNT_CAP = 500;

/** Project tiles: a gradient picked from the name, so a project keeps its colour. */
const GRADIENTS = [
  "from-indigo-500 to-violet-600",
  "from-sky-500 to-indigo-600",
  "from-emerald-500 to-teal-600",
  "from-amber-500 to-orange-600",
  "from-rose-500 to-pink-600",
  "from-fuchsia-500 to-purple-600",
];

function ProjectsPage() {
  const projects = useQuery(() => convexQuery(api.projects.list, {}));
  const cards = useQuery(() => convexQuery(api.dashboard.projectCards, {}));
  const me = useQuery(() => convexQuery(api.instance.me, {}));
  const [creating, setCreating] = createSignal(false);
  const canCreate = () => me.data.role === "owner" || me.data.role === "admin";

  return (
    <AppShell
      header={<BrandHeader />}
      navigation={<ProjectsGroup />}
      breadcrumbs={<Breadcrumbs crumbs={[{ label: t("common.projects") }]} />}
    >
      <Page>
        <Loading fallback={<ProjectsSkeleton />}>
          <PageHeader
            title={t("common.projects")}
            description={t("projects.projectsInThisWorkspace", { count: projects.data.length })}
            actions={
              <Show when={canCreate()}>
                <NewProjectDrawer open={creating()} onOpenChange={setCreating} />
              </Show>
            }
          />
          <Show
            when={projects.data.length > 0}
            fallback={
              <Card>
                <EmptyState
                  icon="layers"
                  title={t("projects.noProjectsYet")}
                  description={
                    canCreate()
                      ? t("projects.aProjectHoldsItsOwnSchema")
                      : t("projects.askAnOwnerOrAdminOf")
                  }
                  action={
                    <Show when={canCreate()}>
                      <Button onClick={() => setCreating(true)}>
                        <Icon name="plus" />
                        {t("projects.createAProject")}
                      </Button>
                    </Show>
                  }
                />
              </Card>
            }
          >
            <ul
              aria-label={t("common.projects")}
              class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-4"
            >
              <For each={projects.data}>
                {(project) => {
                  const stats = () => cards.data?.find((card) => card.slug === project.slug);
                  const gradient = () => {
                    let hash = 0;
                    for (const char of project.slug) hash = (hash * 31 + char.charCodeAt(0)) | 0;
                    return GRADIENTS[Math.abs(hash) % GRADIENTS.length];
                  };
                  return (
                    <li class="group relative flex flex-col rounded-xl border border-line bg-surface shadow-xs transition-[border-color,box-shadow] hover:border-zinc-300 hover:shadow-sm dark:hover:border-zinc-700">
                      <div class="flex items-start gap-3 p-5 pb-4">
                        <span
                          aria-hidden="true"
                          class={`flex size-10 shrink-0 items-center justify-center rounded-xl bg-linear-to-br text-base font-semibold text-white uppercase shadow-sm ring-1 ring-white/20 ring-inset ${gradient()}`}
                        >
                          {project.name.trim().charAt(0)}
                        </span>
                        <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                          <Link
                            to="/projects/$slug"
                            params={{ slug: project.slug }}
                            search={{ env: "main" }}
                            title={project.name}
                            class="truncate rounded-sm font-semibold after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-brand"
                          >
                            {project.name}
                          </Link>
                          <span class="truncate font-mono text-xs text-muted" title={project.slug}>
                            {project.slug}
                          </span>
                        </div>
                        <Icon
                          name="arrowRight"
                          class="mt-1 size-4 shrink-0 -translate-x-1 text-muted opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100"
                        />
                      </div>
                      <Show when={project.description}>
                        <p class="-mt-1 line-clamp-2 px-5 pb-4 text-[0.8125rem] text-muted">
                          {project.description}
                        </p>
                      </Show>
                      <Show when={stats()} fallback={<ProjectStatsSkeleton />}>
                        {(card) => (
                          <>
                            <dl class="mt-auto grid grid-cols-3 border-t border-line px-5 py-3.5">
                              <For
                                each={[
                                  [t("common.models"), card().models],
                                  [t("common.entries"), card().entries],
                                  [t("common.locales"), card().locales],
                                ]}
                              >
                                {([label, count]) => (
                                  <div class="flex flex-col-reverse gap-0.5">
                                    <dt class="text-xs text-muted">{label}</dt>
                                    <dd class="text-base font-semibold tabular-nums">
                                      {Number(count) >= COUNT_CAP ? `${COUNT_CAP}+` : count}
                                    </dd>
                                  </div>
                                )}
                              </For>
                            </dl>
                            <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line px-5 py-2.5 text-xs text-muted">
                              <span class="flex min-w-0 items-center gap-3">
                                <span class="inline-flex items-center gap-1.5">
                                  <Icon name="users" class="size-3.5" />
                                  {card().members}
                                  <span class="sr-only">
                                    {t("projects.members", { count: card().members })}
                                  </span>
                                </span>
                                <span class="inline-flex items-center gap-1.5">
                                  <Icon name="gitBranch" class="size-3.5" />
                                  {card().environments}
                                  <span class="sr-only">
                                    {t("projects.environments", { count: card().environments })}
                                  </span>
                                </span>
                              </span>
                              <span class="whitespace-nowrap">
                                <Trans
                                  message="projects.updated"
                                  values={{
                                    relativeTime: <RelativeTime time={card().updatedAt} />,
                                  }}
                                />
                              </span>
                            </div>
                          </>
                        )}
                      </Show>
                    </li>
                  );
                }}
              </For>
              <Show when={canCreate()}>
                <li>
                  <button
                    type="button"
                    onClick={() => setCreating(true)}
                    class="flex size-full min-h-44 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-300 text-[0.8125rem] font-medium text-muted transition-colors hover:border-brand hover:bg-brand-soft hover:text-brand dark:border-zinc-700"
                  >
                    <span class="flex size-9 items-center justify-center rounded-full border border-current/30">
                      <Icon name="plus" />
                    </span>
                    {t("projects.createAProject")}
                  </button>
                </li>
              </Show>
            </ul>
          </Show>
        </Loading>
      </Page>
    </AppShell>
  );
}

/** A project card's counts and footer while they load: the same labels, rows and borders. */
function ProjectStatsSkeleton() {
  return (
    <>
      <dl class="mt-auto grid grid-cols-3 border-t border-line px-5 py-3.5">
        <For each={[t("common.models"), t("common.entries"), t("common.locales")]}>
          {(label) => (
            <div class="flex flex-col-reverse gap-0.5">
              <dt class="text-xs text-muted">{label}</dt>
              <dd class="flex h-6 items-center">
                <Skeleton class="h-4 w-8" />
              </dd>
            </div>
          )}
        </For>
      </dl>
      <div class="flex items-center justify-between gap-3 border-t border-line px-5 py-2.5">
        <Skeleton class="my-0.5 h-3 w-16" />
        <Skeleton class="my-0.5 h-3 w-28" />
      </div>
    </>
  );
}

function ProjectsSkeleton() {
  return (
    <>
      <span class="sr-only" role="status">
        {t("projects.loadingProjects")}
      </span>
      <PageHeader
        title={t("common.projects")}
        description={<Skeleton class="my-[3px] h-3.5 w-44" />}
        actions={<Skeleton class="h-8 w-28" />}
      />
      <div class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-4">
        <For each={["w-24", "w-32"]}>
          {(width) => (
            <div class="flex flex-col rounded-xl border border-line bg-surface shadow-xs">
              <div class="flex items-start gap-3 p-5 pb-4">
                <Skeleton class="size-10 rounded-xl" />
                <div class="flex flex-1 flex-col gap-0.5">
                  <Skeleton class={`my-[3px] h-4 ${width}`} />
                  <Skeleton class="my-0.5 h-3 w-16" />
                </div>
              </div>
              <ProjectStatsSkeleton />
            </div>
          )}
        </For>
      </div>
    </>
  );
}
