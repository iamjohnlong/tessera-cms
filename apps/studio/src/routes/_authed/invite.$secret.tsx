import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { Avatar, Badge, Button, Icon, type IconName, Page, Skeleton } from "@tessera/ui";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, Loading, Match, Show, Switch } from "solid-js";
import { AppShell } from "~/components/shell/AppShell";
import { Breadcrumbs } from "~/components/shell/Breadcrumbs";
import { BrandHeader, ProjectsGroup } from "~/components/shell/navigation";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";

export const Route = createFileRoute("/_authed/invite/$secret")({
  ssr: false,
  component: InvitePage,
});

/** Where an invitation link lands, once signed in: shows the offer and joins on accept. */
function InvitePage() {
  const params = Route.useParams();
  const navigate = useNavigate();
  const invitation = useQuery(() =>
    convexQuery(api.invitations.preview, { secret: params().secret }),
  );
  const accept = useConvexMutation(api.invitations.accept);
  const [joining, setJoining] = createSignal(false);

  const onAccept = async (projectName: string) => {
    setJoining(true);
    try {
      const slug = await accept({ secret: params().secret });
      toast(t("invite.welcomeAboard"), { description: t("invite.youJoined", { projectName }) });
      await navigate({ to: "/projects/$slug", params: { slug }, search: { env: "main" } });
    } catch (error) {
      toast(t("invite.couldntAcceptTheInvitation"), { description: toAppError(error).message });
      setJoining(false);
    }
  };

  return (
    <AppShell
      header={<BrandHeader />}
      navigation={<ProjectsGroup />}
      breadcrumbs={<Breadcrumbs crumbs={[{ label: t("common.invitation") }]} />}
    >
      <Page width="narrow">
        <div class="mx-auto flex w-full max-w-md flex-col pt-[8vh]">
          <Loading
            fallback={
              <div
                role="status"
                class="flex flex-col items-center gap-4 rounded-2xl border border-line bg-surface p-8"
              >
                <span class="sr-only">{t("invite.loadingTheInvitation")}</span>
                <Skeleton class="size-14 rounded-2xl opacity-20" />
                <Skeleton class="h-5 w-48 opacity-25" />
                <Skeleton class="h-3 w-64 opacity-15" />
              </div>
            }
          >
            <Show
              when={invitation.data}
              fallback={
                <InviteCard
                  icon="link"
                  title={t("invite.invitationNotFound")}
                  description={t("invite.thisLinkDoesntExistWasRevoked")}
                >
                  <Button render={(attributes) => <Link {...attributes} to="/projects" />}>
                    {t("invite.goToYourProjects")}
                  </Button>
                </InviteCard>
              }
            >
              {(offer) => (
                <Switch>
                  <Match when={offer().alreadyMember}>
                    <InviteCard
                      project={offer().projectName}
                      title={t("invite.youreAlreadyIn", { projectName: offer().projectName })}
                      description={t("invite.thisInvitationIsForAProject")}
                    >
                      <Button
                        variant="solid"
                        render={(attributes) => (
                          <Link
                            {...attributes}
                            to="/projects/$slug"
                            params={{ slug: offer().projectSlug }}
                            search={{ env: "main" }}
                          />
                        )}
                      >
                        {t("invite.open", { projectName: offer().projectName })}
                        <Icon name="arrowRight" />
                      </Button>
                    </InviteCard>
                  </Match>
                  <Match when={offer().expired}>
                    <InviteCard
                      icon="clock"
                      title={t("invite.thisInvitationHasExpired")}
                      description={t("invite.invitationsLast7DaysAskTo", {
                        invitedBy: offer().invitedBy ?? t("invite.theInviter"),
                        projectName: offer().projectName,
                      })}
                    >
                      <Button render={(attributes) => <Link {...attributes} to="/projects" />}>
                        {t("invite.goToYourProjects")}
                      </Button>
                    </InviteCard>
                  </Match>
                  <Match when>
                    <InviteCard
                      project={offer().projectName}
                      title={t("invite.join", { projectName: offer().projectName })}
                      description={
                        <span class="inline-flex flex-wrap items-center justify-center gap-1.5">
                          <Show when={offer().invitedBy} fallback={t("invite.youveBeenInvited")}>
                            {(name) => (
                              <>
                                <Avatar name={name()} size="xs" />
                                <Trans
                                  message="invite.invitedYou"
                                  values={{ name: name() }}
                                  tags={{
                                    strong: (children) => (
                                      <strong class="font-medium text-ink">{children}</strong>
                                    ),
                                  }}
                                />
                              </>
                            )}
                          </Show>
                          <Trans
                            message="invite.toJoinAs"
                            values={{ roleName: offer().roleName }}
                            tags={{ badge: (children) => <Badge tone="info">{children}</Badge> }}
                          />
                        </span>
                      }
                    >
                      <Button
                        variant="solid"
                        disabled={joining()}
                        onClick={() => void onAccept(offer().projectName)}
                      >
                        {joining() ? t("invite.joining") : t("invite.acceptInvitation")}
                      </Button>
                      <Button
                        variant="ghost"
                        render={(attributes) => <Link {...attributes} to="/projects" />}
                      >
                        {t("invite.notNow")}
                      </Button>
                    </InviteCard>
                  </Match>
                </Switch>
              )}
            </Show>
          </Loading>
        </div>
      </Page>
    </AppShell>
  );
}

/** The invitation's one card: the project's tile (or an icon), what this is, and what to do. */
function InviteCard(props: {
  project?: string;
  icon?: IconName;
  title: string;
  description: JSX.Element;
  children: JSX.Element;
}) {
  return (
    <section
      aria-labelledby="invite-title"
      class="flex flex-col items-center gap-5 rounded-2xl border border-line bg-surface px-8 py-10 text-center shadow-sm"
    >
      <Show
        when={props.project}
        fallback={
          <span class="flex size-12 items-center justify-center rounded-xl border border-line bg-canvas text-muted shadow-xs">
            <Icon name={props.icon ?? "link"} class="size-5" />
          </span>
        }
      >
        {(project) => (
          <span
            aria-hidden="true"
            class="flex size-14 items-center justify-center rounded-2xl bg-linear-to-br from-indigo-500 to-violet-600 text-xl font-semibold text-white uppercase shadow-sm ring-1 ring-white/20 ring-inset"
          >
            {project().trim().charAt(0)}
          </span>
        )}
      </Show>
      <div class="flex flex-col gap-2">
        <h1 id="invite-title" class="text-xl font-semibold tracking-tight text-balance break-words">
          {props.title}
        </h1>
        <p class="text-sm text-muted">{props.description}</p>
      </div>
      <div class="flex flex-wrap items-center justify-center gap-2">{props.children}</div>
    </section>
  );
}
