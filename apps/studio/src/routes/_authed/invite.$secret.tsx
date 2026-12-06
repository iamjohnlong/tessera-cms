import { useQuery } from "@tanstack/solid-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { Button } from "@tessera/ui";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, Loading, Match, Show, Switch } from "solid-js";
import { Spinner } from "~/components/Spinner";
import { AppShell } from "~/components/shell/AppShell";
import { Breadcrumbs } from "~/components/shell/Breadcrumbs";
import { BrandHeader, ProjectsGroup } from "~/components/shell/navigation";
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
      toast("Welcome aboard", { description: `You joined ${projectName}` });
      await navigate({ to: "/projects/$slug", params: { slug }, search: { env: "main" } });
    } catch (error) {
      toast("Couldn't accept the invitation", { description: toAppError(error).message });
      setJoining(false);
    }
  };

  return (
    <AppShell
      header={<BrandHeader />}
      navigation={<ProjectsGroup />}
      breadcrumbs={<Breadcrumbs crumbs={[{ label: "Invitation" }]} />}
    >
      <div class="mx-auto flex w-full max-w-md flex-col gap-4 p-6">
        <Loading fallback={<Spinner />}>
          <div class="flex flex-col gap-4 rounded-xl border border-line p-6">
            <Show
              when={invitation.data}
              fallback={
                <>
                  <h1 class="text-xl font-semibold">Invitation not found</h1>
                  <p class="text-sm text-muted">
                    This link doesn't exist, was revoked, or was already used. Ask for a new one.
                  </p>
                </>
              }
            >
              {(offer) => (
                <>
                  <h1 class="text-xl font-semibold">Join {offer().projectName}</h1>
                  <Switch>
                    <Match when={offer().alreadyMember}>
                      <p class="text-sm text-muted">You're already a member of this project.</p>
                      <Link
                        to="/projects/$slug"
                        params={{ slug: offer().projectSlug }}
                        search={{ env: "main" }}
                        class="text-sm text-brand underline"
                      >
                        Open {offer().projectName}
                      </Link>
                    </Match>
                    <Match when={offer().expired}>
                      <p class="text-sm text-muted">
                        This invitation has expired. Ask {offer().invitedBy ?? "the inviter"} for a
                        new one.
                      </p>
                    </Match>
                    <Match when>
                      <p class="text-sm text-muted">
                        {offer().invitedBy ?? "Someone"} invited you to join as{" "}
                        <strong class="text-fg">{offer().roleName}</strong>.
                      </p>
                      <div>
                        <Button
                          variant="solid"
                          disabled={joining()}
                          onClick={() => void onAccept(offer().projectName)}
                        >
                          Accept invitation
                        </Button>
                      </div>
                    </Match>
                  </Switch>
                </>
              )}
            </Show>
          </div>
        </Loading>
      </div>
    </AppShell>
  );
}
