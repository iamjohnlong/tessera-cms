import { useQuery } from "@tanstack/solid-query";
import { createFileRoute } from "@tanstack/solid-router";
import { convexQuery } from "@tessera-cms/convex-solid";
import { Card, EmptyState, Page, PageHeader } from "@tessera-cms/ui";
import { Loading, Show } from "solid-js";
import { ActivitySection } from "~/components/organization/ActivitySection";
import { InstanceMembersSection } from "~/components/organization/InstanceMembersSection";
import { ScimSection } from "~/components/organization/ScimSection";
import { SignupsSection } from "~/components/organization/SignupsSection";
import { SingleSignOnSection } from "~/components/organization/SingleSignOnSection";
import { ThemeSection } from "~/components/organization/ThemeSection";
import { RowsSkeleton } from "~/components/settings/parts";
import { AppShell } from "~/components/shell/AppShell";
import { Breadcrumbs } from "~/components/shell/Breadcrumbs";
import { BrandHeader, ProjectsGroup } from "~/components/shell/navigation";
import { t } from "~/i18n";
import { api } from "~/lib/convex";

export const Route = createFileRoute("/_authed/organization")({
  ssr: false,
  component: OrganizationPage,
});

/** Instance settings for owners and admins: SSO, SCIM provisioning, members (docs/SSO.md). */
function OrganizationPage() {
  return (
    <AppShell
      header={<BrandHeader />}
      navigation={<ProjectsGroup />}
      breadcrumbs={<Breadcrumbs crumbs={[{ label: t("organization.organization") }]} />}
    >
      <Page>
        <PageHeader
          title={t("organization.organization")}
          description={t("organization.signInProvisioningAndPeopleFor")}
        />
        <Loading fallback={<RowsSkeleton rows={4} />}>
          <OrganizationSections />
        </Loading>
      </Page>
    </AppShell>
  );
}

function OrganizationSections() {
  const me = useQuery(() => convexQuery(api.instance.me, {}));
  return (
    <Show
      when={me.data.role === "owner" || me.data.role === "admin"}
      fallback={
        <Card flush>
          <EmptyState
            icon="shield"
            title={t("organization.forInstanceOwnersAndAdmins")}
            description={t("organization.askAnOwnerOfThisInstall")}
          />
        </Card>
      }
    >
      <div class="flex flex-col gap-12">
        <SignupsSection />
        <SingleSignOnSection />
        <ScimSection />
        <InstanceMembersSection />
        <ThemeSection />
        <ActivitySection />
      </div>
    </Show>
  );
}
