import { useQuery } from "@tanstack/solid-query";
import { createFileRoute, Outlet } from "@tanstack/solid-router";
import { convexQuery } from "@tessera/convex-solid";
import { Loading, Show } from "solid-js";
import { z } from "zod";
import { AppOverlays } from "~/components/apps/AppOverlays";
import { CommandMenu } from "~/components/CommandMenu";
import { CopilotButton } from "~/components/copilot/Copilot";
import { StatusScreen } from "~/components/NotFound";
import { ShellSkeleton } from "~/components/Spinner";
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
      <StatusScreen
        icon={toAppError(props.error).code === "NOT_FOUND" ? "search" : "zap"}
        tone={toAppError(props.error).code === "NOT_FOUND" ? "neutral" : "danger"}
        title={
          toAppError(props.error).code === "NOT_FOUND"
            ? "Project not found"
            : "Something went wrong"
        }
        description={
          toAppError(props.error).code === "NOT_FOUND"
            ? "It may have been renamed or deleted, or you don't have access to it."
            : toAppError(props.error).message
        }
      />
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
    // Remounts on another project, so its pages aren't created against the previous project's
    // workspace while the next one loads (e.g. "Open" after a clone, from Settings to Home).
    <Show when={params().slug} keyed>
      <Loading fallback={<ShellSkeleton label="Loading the project…" />}>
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
                  <CommandMenu />
                  <CopilotButton />
                </>
              }
            >
              <Outlet />
              {/* Dialogs and pickers apps open (components/apps, docs/APPS.md). */}
              <AppOverlays />
            </AppShell>
          </WorkspaceContext>
        </Show>
      </Loading>
    </Show>
  );
}
