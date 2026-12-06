import { createFileRoute, Navigate } from "@tanstack/solid-router";
import { Match, Switch } from "solid-js";
import { useWorkspace } from "~/lib/workspace";

export const Route = createFileRoute("/_authed/projects/$slug/")({
  ssr: false,
  component: ProjectHome,
});

/** Where a project opens: the schema for those who build it, otherwise the first content. */
function ProjectHome() {
  const workspace = useWorkspace();
  const params = Route.useParams();
  const search = Route.useSearch();
  const firstModel = () => workspace().snapshot.models.find((model) => model.kind !== "component");
  return (
    <Switch>
      <Match when={workspace().permissions.includes("schema:write") || !firstModel()}>
        <Navigate to="/projects/$slug/schema" params={params()} search={search()} />
      </Match>
      <Match when={firstModel()}>
        {(model) => (
          <Navigate
            to="/projects/$slug/content/$modelApiId"
            params={{ slug: params().slug, modelApiId: model().apiId }}
            search={{ env: search().env }}
          />
        )}
      </Match>
    </Switch>
  );
}
