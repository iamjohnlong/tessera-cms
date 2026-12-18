import { useQuery } from "@tanstack/solid-query";
import { Link, useMatches, useNavigate } from "@tanstack/solid-router";
import { convexQuery } from "@tessera-cms/convex-solid";
import { Icon, SidebarGroup, SidebarItem, Skeleton, sidebarItemClass } from "@tessera-cms/ui";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/solid/menu";
import { For, Loading, Show } from "solid-js";
import { AppsNavGroup } from "~/components/apps/AppLocations";
import { BrandLogo } from "~/components/branding/BrandLogo";
import { TesseraMark } from "~/components/branding/TesseraMark";
import {
  ENVIRONMENT_ITEM_PREFIX,
  EnvironmentMenuGroup,
} from "~/components/environments/EnvironmentMenuGroup";
import { t } from "~/i18n";
import { DEFAULT_PRODUCT_NAME, productName } from "~/lib/branding";
import { api } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";
import { Monogram } from "./AppShell";
import { Breadcrumbs } from "./Breadcrumbs";

/** A project's initial at icon size, so it still reads when the sidebar is collapsed. */
function ProjectIcon(props: { name: string }) {
  return (
    <span
      aria-hidden="true"
      class="flex size-4 shrink-0 items-center justify-center rounded bg-linear-to-br from-indigo-500 to-violet-600 text-[9px] font-semibold text-white uppercase"
    >
      {props.name.charAt(0)}
    </span>
  );
}

/** Sidebar header outside a project: the product mark, or the install's theme (THEMING.md). */
export function BrandHeader() {
  return (
    <div class={`${sidebarItemClass("lg")} hover:bg-transparent`}>
      <BrandLogo class="size-8">
        <Show
          when={productName() === DEFAULT_PRODUCT_NAME}
          fallback={<Monogram text={productName()} />}
        >
          <TesseraMark class="size-8" />
        </Show>
      </BrandLogo>
      <span class="flex min-w-0 flex-col leading-tight">
        <span class="truncate font-semibold">{productName()}</span>
        <span class="truncate text-xs text-muted">{t("common.studio")}</span>
      </span>
    </div>
  );
}

/** Every project the caller can open. */
export function ProjectsGroup() {
  const projects = useQuery(() => convexQuery(api.projects.list, {}));
  return (
    <SidebarGroup label={t("common.projects")}>
      <Loading
        fallback={
          <div class="flex h-8 items-center gap-2.5 px-2" aria-hidden="true">
            <Skeleton class="size-4 rounded" />
            <Skeleton class="h-3 w-20" />
          </div>
        }
      >
        <For each={projects.data}>
          {(project) => (
            <SidebarItem
              label={project.name}
              icon={<ProjectIcon name={project.name} />}
              render={(attributes) => (
                <Link
                  {...attributes}
                  to="/projects/$slug"
                  params={{ slug: project.slug }}
                  search={{ env: "main" }}
                />
              )}
            />
          )}
        </For>
      </Loading>
    </SidebarGroup>
  );
}

/** Sidebar header inside a project: the current project and environment, and a menu to switch. */
export function ProjectSwitcher() {
  const workspace = useWorkspace();
  const navigate = useNavigate();
  const projects = useQuery(() => convexQuery(api.projects.list, {}));

  return (
    <Menu
      onAction={(value) => {
        if (value === "__all") void navigate({ to: "/projects" });
        // Environments (components/environments): switching sets ?env= on the project's home.
        else if (String(value).startsWith(ENVIRONMENT_ITEM_PREFIX))
          void navigate({
            to: "/projects/$slug",
            params: { slug: workspace().project.slug },
            search: { env: String(value).slice(ENVIRONMENT_ITEM_PREFIX.length) },
          });
        else
          void navigate({
            to: "/projects/$slug",
            params: { slug: String(value) },
            search: { env: "main" },
          });
      }}
    >
      <MenuTrigger
        class={sidebarItemClass("lg")}
        aria-label={t("navigation.project", { name: workspace().project.name })}
      >
        <BrandLogo class="size-8">
          <Monogram text={workspace().project.name} />
        </BrandLogo>
        <span class="flex min-w-0 flex-1 flex-col leading-tight">
          <span class="truncate font-semibold">{workspace().project.name}</span>
          <span class="truncate text-xs text-muted">{workspace().environment.displayName}</span>
        </span>
        <Icon name="chevronsUpDown" class="ms-auto size-4 text-muted" />
      </MenuTrigger>
      <MenuContent side="bottom" align="start" class="min-w-60">
        <MenuGroup>
          <MenuGroupLabel>{t("common.projects")}</MenuGroupLabel>
          <Loading>
            <For each={projects.data}>
              {(project) => (
                <MenuItem value={project.slug}>
                  <ProjectIcon name={project.name} />
                  <span class="flex-1">{project.name}</span>
                  <Show when={project.slug === workspace().project.slug}>
                    <Icon name="check" label={t("navigation.currentProject")} />
                  </Show>
                </MenuItem>
              )}
            </For>
          </Loading>
        </MenuGroup>
        <MenuSeparator />
        <EnvironmentMenuGroup />
        <MenuSeparator />
        <MenuItem value="__all">
          <Icon name="layoutGrid" />
          {t("navigation.allProjects")}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

/** A project's navigation: building the schema and API, its content by model, and settings. */
export function ProjectNavigation() {
  const workspace = useWorkspace();
  const slug = () => workspace().project.slug;
  const env = () => workspace().environment.apiId;
  const contentModels = () =>
    workspace().snapshot.models.filter((model) => model.kind !== "component");

  return (
    <>
      <SidebarGroup>
        <SidebarItem
          label={t("navigation.home")}
          icon={<Icon name="house" />}
          render={(attributes) => (
            <Link
              {...attributes}
              to="/projects/$slug"
              params={{ slug: slug() }}
              search={{ env: env() }}
              activeOptions={{ exact: true, includeSearch: false }}
            />
          )}
        />
      </SidebarGroup>
      <SidebarGroup label={t("common.content")}>
        <SidebarItem
          label={t("common.assets")}
          icon={<Icon name="image" />}
          render={(attributes) => (
            <Link
              {...attributes}
              to="/projects/$slug/assets"
              params={{ slug: slug() }}
              search={{ env: env() }}
            />
          )}
        />
        <For
          each={contentModels()}
          fallback={
            <li class="px-2 py-1 text-xs text-muted group-data-[state=collapsed]/sidebar:hidden">
              {t("common.noModelsYet")}
            </li>
          }
        >
          {(model) => (
            <SidebarItem
              label={model.displayName}
              icon={<Icon name={model.kind === "singleton" ? "appWindow" : "fileText"} />}
              render={(attributes) => (
                <Link
                  {...attributes}
                  to="/projects/$slug/content/$modelApiId"
                  params={{ slug: slug(), modelApiId: model.apiId }}
                  search={{ env: env() }}
                />
              )}
            />
          )}
        </For>
      </SidebarGroup>
      <SidebarGroup label={t("common.publishing")}>
        {/* Scheduled publishing and releases (components/publishing). */}
        <SidebarItem
          label={t("common.scheduled")}
          icon={<Icon name="calendar" />}
          render={(attributes) => (
            <Link
              {...attributes}
              to="/projects/$slug/scheduled"
              params={{ slug: slug() }}
              search={{ env: env() }}
            />
          )}
        />
        <SidebarItem
          label={t("common.releases")}
          icon={<Icon name="layers" />}
          render={(attributes) => (
            <Link
              {...attributes}
              to="/projects/$slug/releases"
              params={{ slug: slug() }}
              search={{ env: env() }}
            />
          )}
        />
      </SidebarGroup>
      <SidebarGroup label={t("navigation.tools")}>
        {/* Tasks and the activity feed (components/collaboration, docs/COLLABORATION.md). */}
        <SidebarItem
          label={t("common.tasks")}
          icon={<Icon name="circleCheck" />}
          render={(attributes) => (
            <Link
              {...attributes}
              to="/projects/$slug/tasks"
              params={{ slug: slug() }}
              search={{ env: env() }}
            />
          )}
        />
        <SidebarItem
          label={t("common.activity")}
          icon={<Icon name="history" />}
          render={(attributes) => (
            <Link
              {...attributes}
              to="/projects/$slug/activity"
              params={{ slug: slug() }}
              search={{ env: env() }}
            />
          )}
        />
        {/* Content agents' suggestions inbox (components/agents, docs/AGENTS.md). */}
        <SidebarItem
          label={t("common.suggestions")}
          icon={<Icon name="sparkles" />}
          render={(attributes) => (
            <Link
              {...attributes}
              to="/projects/$slug/suggestions"
              params={{ slug: slug() }}
              search={{ env: env() }}
            />
          )}
        />
        <SidebarItem
          label={t("common.findReplace")}
          icon={<Icon name="search" />}
          render={(attributes) => (
            <Link
              {...attributes}
              to="/projects/$slug/find-replace"
              params={{ slug: slug() }}
              search={{ env: env() }}
            />
          )}
        />
        <SidebarItem
          label={t("navigation.trash")}
          icon={<Icon name="trash" />}
          render={(attributes) => (
            <Link
              {...attributes}
              to="/projects/$slug/trash"
              params={{ slug: slug() }}
              search={{ env: env() }}
            />
          )}
        />
      </SidebarGroup>
      {/* Apps: their pages (components/apps, docs/APPS.md); hidden when no app has one. */}
      <AppsNavGroup />
      <SidebarGroup label={t("navigation.build")}>
        <SidebarItem
          label={t("common.schema")}
          icon={<Icon name="database" />}
          render={(attributes) => (
            <Link
              {...attributes}
              to="/projects/$slug/schema"
              params={{ slug: slug() }}
              search={{ env: env() }}
            />
          )}
        />
        <SidebarItem
          label={t("common.apiPlayground")}
          icon={<Icon name="terminal" />}
          render={(attributes) => (
            <Link
              {...attributes}
              to="/projects/$slug/playground"
              params={{ slug: slug() }}
              search={{ env: env() }}
            />
          )}
        />
      </SidebarGroup>
      <SidebarGroup label={t("common.project")}>
        <SidebarItem
          label={t("common.settings")}
          icon={<Icon name="settings" />}
          render={(attributes) => (
            <Link
              {...attributes}
              to="/projects/$slug/settings"
              params={{ slug: slug() }}
              search={{ env: env() }}
            />
          )}
        />
      </SidebarGroup>
    </>
  );
}

const PAGE_LABELS: Record<string, string> = {
  get "/_authed/projects/$slug/schema"() {
    return t("common.schema");
  },
  get "/_authed/projects/$slug/playground"() {
    return t("common.apiPlayground");
  },
  get "/_authed/projects/$slug/settings"() {
    return t("common.settings");
  },
  get "/_authed/projects/$slug/assets"() {
    return t("common.assets");
  },
  get "/_authed/projects/$slug/find-replace"() {
    return t("common.findReplace");
  },
  get "/_authed/projects/$slug/trash"() {
    return t("navigation.trash");
  },
  get "/_authed/projects/$slug/scheduled"() {
    return t("common.scheduled");
  },
  get "/_authed/projects/$slug/releases/"() {
    return t("common.releases");
  },
  "/_authed/projects/$slug/releases/$releaseId": "Release",
  get "/_authed/projects/$slug/suggestions/"() {
    return t("common.suggestions");
  },
  "/_authed/projects/$slug/suggestions/$runId": "Agent run",
  "/_authed/projects/$slug/apps/$installationId": "App",
  get "/_authed/projects/$slug/tasks"() {
    return t("common.tasks");
  },
  get "/_authed/projects/$slug/activity"() {
    return t("common.activity");
  },
};
const CRUMB_LINK = "truncate transition-colors hover:text-ink";

/** An entry's title for the trail, live as it's edited. */
function EntryCrumb(props: { entryId: string }) {
  const workspace = useWorkspace();
  const summaries = useQuery(() =>
    convexQuery(api.entries.summaries, {
      environmentId: workspace().environment._id,
      entryIds: [props.entryId],
      locale: workspace().environment.defaultLocale,
    }),
  );
  return (
    <Loading fallback={t("common.entry2")}>
      {summaries.data[0]?.title ?? t("common.untitled")}
    </Loading>
  );
}

/** The trail for the current project page, from the route that matched. */
export function ProjectBreadcrumbs() {
  const workspace = useWorkspace();
  const matches = useMatches();
  const slug = () => workspace().project.slug;
  const env = () => workspace().environment.apiId;
  const leaf = () => matches().at(-1);
  const params = (): Record<string, unknown> => ({ ...leaf()?.params });
  const modelApiId = () => {
    const value = params().modelApiId;
    return typeof value === "string" ? value : "";
  };
  const model = () => workspace().snapshot.models.find((m) => m.apiId === modelApiId());
  const project = () => ({
    label: workspace().project.name,
    link: (label: string) => (
      <Link
        to="/projects/$slug"
        params={{ slug: slug() }}
        search={{ env: env() }}
        class={CRUMB_LINK}
      >
        {label}
      </Link>
    ),
  });
  const modelCrumb = () => ({
    label: model()?.displayName ?? modelApiId(),
    link: (label: string) => (
      <Link
        to="/projects/$slug/content/$modelApiId"
        params={{ slug: slug(), modelApiId: modelApiId() }}
        search={{ env: env() }}
        class={CRUMB_LINK}
      >
        {label}
      </Link>
    ),
  });
  const crumbs = () => {
    const routeId = leaf()?.routeId ?? "";
    const page = PAGE_LABELS[routeId];
    if (page) return [project(), { label: page }];
    if (routeId === "/_authed/projects/$slug/content/$modelApiId/") {
      return [project(), { label: t("common.content") }, modelCrumb()];
    }
    if (routeId === "/_authed/projects/$slug/content/$modelApiId/$entryId") {
      const entryId = String(params().entryId);
      if (entryId === "new")
        return [
          project(),
          { label: t("common.content") },
          modelCrumb(),
          { label: t("common.newEntry") },
        ];
      return [
        project(),
        { label: t("common.content") },
        modelCrumb(),
        { label: t("common.entry2"), render: () => <EntryCrumb entryId={entryId} /> },
      ];
    }
    return [project()];
  };

  return <Breadcrumbs crumbs={crumbs()} />;
}
