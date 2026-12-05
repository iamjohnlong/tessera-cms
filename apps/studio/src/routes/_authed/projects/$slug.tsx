import { useQuery } from "@tanstack/solid-query";
import { createFileRoute, Link, Outlet } from "@tanstack/solid-router";
import { convexQuery } from "@tessera/convex-solid";
import { Loading } from "solid-js";
import { z } from "zod";
import { Spinner } from "~/components/Spinner";
import { api } from "~/lib/convex";
import { WorkspaceContext } from "~/lib/workspace";

const searchSchema = z.object({
  env: z.string().default("main"),
});

export const Route = createFileRoute("/_authed/projects/$slug")({
  ssr: false,
  validateSearch: searchSchema,
  component: ProjectLayout,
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
      <WorkspaceContext value={() => workspace.data}>
        <div class="flex w-full">
          <aside
            class="flex w-56 shrink-0 flex-col gap-4 border-r border-line p-4"
            aria-label="Project"
          >
            <div class="flex flex-col">
              <span class="text-sm font-semibold">{workspace.data.project.name}</span>
              <span class="text-xs text-muted">{workspace.data.environment.displayName}</span>
            </div>
            <nav class="flex flex-col gap-1 text-sm">
              <Link
                to="/projects/$slug/schema"
                params={{ slug: params().slug }}
                search={(prev) => ({ env: prev.env ?? "main" })}
                class="rounded px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800"
                activeProps={{ class: "bg-slate-100 font-medium dark:bg-slate-800" }}
              >
                Schema
              </Link>
            </nav>
          </aside>
          <section class="min-w-0 flex-1">
            <Outlet />
          </section>
        </div>
      </WorkspaceContext>
    </Loading>
  );
}
