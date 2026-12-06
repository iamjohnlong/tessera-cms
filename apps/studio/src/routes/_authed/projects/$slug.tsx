import { useQuery } from "@tanstack/solid-query";
import { createFileRoute, Link, Outlet } from "@tanstack/solid-router";
import { convexQuery } from "@tessera/convex-solid";
import { Loading, Show } from "solid-js";
import { z } from "zod";
import { CommandMenu } from "~/components/CommandMenu";
import { CopilotButton } from "~/components/copilot/Copilot";
import { Spinner } from "~/components/Spinner";
import { AppShell } from "~/components/shell/AppShell";
import { Breadcrumbs } from "~/components/shell/Breadcrumbs";
import {
  BrandHeader,
  ProjectBreadcrumbs,
  ProjectNavigation,
  ProjectSwitcher,
  ProjectsGroup,
} from "~/components/shell/navigation";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { WorkspaceContext } from "~/lib/workspace";

const searchSchema = z.object({
  env: z.string().default("main"),
});

export const Route = createFileRoute("/_authed/projects/$slug")({
  ssr: false,
  validateSearch: searchSchema,
  component: ProjectLayout,
  errorComponent: (props) => (
    <AppShell
      header={<BrandHeader />}
      navigation={<ProjectsGroup />}
      breadcrumbs={<Breadcrumbs crumbs={[{ label: "Projects" }]} />}
    >
      <div class="mx-auto flex max-w-md flex-col items-center gap-3 p-12 text-center">
        <h1 class="text-lg font-semibold">
          {toAppError(props.error).code === "NOT_FOUND"
            ? "Project not found"
            : "Something went wrong"}
        </h1>
        <p class="text-sm text-muted">{toAppError(props.error).message}</p>
        <Link to="/projects" class="text-sm text-brand underline">
          Back to projects
        </Link>
      </div>
    </AppShell>
  ),
});

function ProjectLayout() {
  const params = Route.useParams();
  const search = Route.useSearch();
  const workspace = useQuery(() =>
    convexQuery(api.projects.workspace, {
      slug: params().slug,
      environmentApiId: search().env,
    }),
  );

  return (
    <Loading fallback={<Spinner />}>
      {/* Pages read the workspace as they're created (e.g. in query options), so nothing
          below is created until it has loaded. */}
      <Show when={workspace.data}>
        <WorkspaceContext value={() => workspace.data}>
          <AppShell
            header={<ProjectSwitcher />}
            navigation={<ProjectNavigation />}
            breadcrumbs={<ProjectBreadcrumbs />}
            actions={
              <>
                <CopilotButton />
                <CommandMenu />
              </>
            }
          >
            <Outlet />
          </AppShell>
        </WorkspaceContext>
      </Show>
    </Loading>
  );
}
