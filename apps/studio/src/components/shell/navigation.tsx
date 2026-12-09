import { useQuery } from "@tanstack/solid-query";
import { Link, useMatches, useNavigate } from "@tanstack/solid-router";
import { convexQuery } from "@tessera/convex-solid";
import { Icon, SidebarGroup, SidebarItem, sidebarItemClass } from "@tessera/ui";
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
import {
  ENVIRONMENT_ITEM_PREFIX,
  EnvironmentMenuGroup,
} from "~/components/environments/EnvironmentMenuGroup";
import { productName } from "~/lib/branding";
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
        <Monogram text={productName()} />
      </BrandLogo>
      <span class="flex min-w-0 flex-col leading-tight">
        <span class="truncate font-semibold">{productName()}</span>
        <span class="truncate text-xs text-muted">Studio</span>
      </span>
    </div>
  );
}

/** Every project the caller can open. */
export function ProjectsGroup() {
  const projects = useQuery(() => convexQuery(api.projects.list, {}));
  return (
    <SidebarGroup label="Projects">
      <Loading>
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
        aria-label={`Project: ${workspace().project.name}`}
      >
        <BrandLogo class="size-8">
          <Monogram text={workspace().project.name} />
        </BrandLogo>
        <span class="flex min-w-0 flex-1 flex-col leading-tight">
          <span class="truncate font-semibold">{workspace().project.name}</span>
          <span class="truncate text-xs text-muted">{workspace().environment.displayName}</span>
        </span>
        <Icon name="chevronsUpDown" class="ml-auto size-4 text-muted" />
      </MenuTrigger>
      <MenuContent side="bottom" align="start" class="min-w-60">
        <MenuGroup>
          <MenuGroupLabel>Projects</MenuGroupLabel>
          <Loading>
            <For each={projects.data}>
              {(project) => (
                <MenuItem value={project.slug}>
                  <ProjectIcon name={project.name} />
                  <span class="flex-1">{project.name}</span>
                  <Show when={project.slug === workspace().project.slug}>
                    <Icon name="check" label="Current project" />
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
          All projects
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
          label="Home"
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
      <SidebarGroup label="Content">
        <SidebarItem
          label="Assets"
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
              No models yet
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
      <SidebarGroup label="Publishing">
        {/* Scheduled publishing and releases (components/publishing). */}
        <SidebarItem
          label="Scheduled"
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
          label="Releases"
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
      <SidebarGroup label="Tools">
        {/* Tasks and the activity feed (components/collaboration, docs/COLLABORATION.md). */}
        <SidebarItem
          label="Tasks"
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
          label="Activity"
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
          label="Suggestions"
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
          label="Find & replace"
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
          label="Trash"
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
      <SidebarGroup label="Build">
        <SidebarItem
          label="Schema"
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
          label="API playground"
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
      <SidebarGroup label="Project">
        <SidebarItem
          label="Settings"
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
  "/_authed/projects/$slug/schema": "Schema",
  "/_authed/projects/$slug/playground": "API playground",
  "/_authed/projects/$slug/settings": "Settings",
  "/_authed/projects/$slug/assets": "Assets",
  "/_authed/projects/$slug/find-replace": "Find & replace",
  "/_authed/projects/$slug/trash": "Trash",
  "/_authed/projects/$slug/scheduled": "Scheduled",
  "/_authed/projects/$slug/releases/": "Releases",
  "/_authed/projects/$slug/releases/$releaseId": "Release",
  "/_authed/projects/$slug/suggestions/": "Suggestions",
  "/_authed/projects/$slug/suggestions/$runId": "Agent run",
  "/_authed/projects/$slug/apps/$installationId": "App",
  "/_authed/projects/$slug/tasks": "Tasks",
  "/_authed/projects/$slug/activity": "Activity",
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
  return <Loading fallback="Entry">{summaries.data[0]?.title ?? "Untitled"}</Loading>;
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
      return [project(), { label: "Content" }, modelCrumb()];
    }
    if (routeId === "/_authed/projects/$slug/content/$modelApiId/$entryId") {
      const entryId = String(params().entryId);
      if (entryId === "new")
        return [project(), { label: "Content" }, modelCrumb(), { label: "New entry" }];
      return [
        project(),
        { label: "Content" },
        modelCrumb(),
        { label: "Entry", render: () => <EntryCrumb entryId={entryId} /> },
      ];
    }
    return [project()];
  };

  return <Breadcrumbs crumbs={crumbs()} />;
}
