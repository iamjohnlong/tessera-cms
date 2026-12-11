import { useQuery } from "@tanstack/solid-query";
import { createFileRoute } from "@tanstack/solid-router";
import { convexQuery } from "@tessera/convex-solid";
import { EmptyState, Page, PageHeader, Skeleton } from "@tessera/ui";
import { Loading, Show } from "solid-js";
import { AppFrame } from "~/components/apps/AppFrame";
import { appsAt } from "~/components/apps/apps";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";

export const Route = createFileRoute("/_authed/projects/$slug/apps/$installationId")({
  ssr: false,
  component: AppPage,
});

/** An app's page location (docs/APPS.md), filling the page below its header. */
function AppPage() {
  const workspace = useWorkspace();
  const params = Route.useParams();
  const apps = useQuery(() =>
    convexQuery(api.apps.forEnvironment, { environmentId: workspace().environment._id }),
  );
  const page = () =>
    appsAt(apps.data, "page").find((candidate) => candidate.app._id === params().installationId);
  return (
    <Page width="full">
      <Loading fallback={<Skeleton class="h-96 w-full opacity-20" />}>
        <Show
          when={page()}
          fallback={
            <EmptyState
              icon="appWindow"
              title={t("appPage.appNotFound")}
              description={t("appPage.itMayHaveBeenUninstalledOr")}
            />
          }
        >
          {(current) => (
            <>
              <PageHeader
                eyebrow={current().app.manifest.name}
                title={current().location.title ?? current().app.manifest.name}
                description={current().app.manifest.description}
              />
              <AppFrame
                app={current().app}
                location={current().location}
                title={current().location.title ?? current().app.manifest.name}
                locale={workspace().environment.defaultLocale}
                class="overflow-hidden rounded-xl border border-line bg-surface p-4 shadow-xs"
              />
            </>
          )}
        </Show>
      </Loading>
    </Page>
  );
}
