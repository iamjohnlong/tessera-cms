import type { JSX } from "@solidjs/web";
import { createFileRoute, Link, Navigate, Outlet } from "@tanstack/solid-router";
import { useConvexAuth, useConvexMutation } from "@tessera/convex-solid";
import { Button } from "@tessera/ui";
import { createSignal, Match, onSettled, Show, Switch } from "solid-js";
import { Spinner } from "~/components/Spinner";
import { api } from "~/lib/convex";

export const Route = createFileRoute("/_authed")({
  ssr: false,
  component: AuthedLayout,
});

function AuthedLayout() {
  const auth = useConvexAuth();
  return (
    <Switch fallback={<Spinner />}>
      <Match when={!auth.isLoading() && !auth.isAuthenticated()}>
        <Navigate to="/sign-in" />
      </Match>
      <Match when={auth.isAuthenticated()}>
        <InstanceMember>
          <AppShell>
            <Outlet />
          </AppShell>
        </InstanceMember>
      </Match>
    </Switch>
  );
}

/** Joins the install once per session; the first user becomes its owner. */
function InstanceMember(props: { children: JSX.Element }) {
  const ensureMember = useConvexMutation(api.instance.ensureMember);
  const [ready, setReady] = createSignal(false);
  onSettled(() => {
    void ensureMember({}).then(() => setReady(true));
  });
  return (
    <Show when={ready()} fallback={<Spinner label="Joining workspace…" />}>
      {props.children}
    </Show>
  );
}

function AppShell(props: { children: JSX.Element }) {
  const auth = useConvexAuth();
  return (
    <div class="flex min-h-screen flex-col">
      <header class="flex items-center justify-between border-b border-line px-6 py-3">
        <Link to="/projects" class="text-base font-semibold tracking-tight">
          Tessera
        </Link>
        <Button variant="outline" onClick={() => void auth.signOut()}>
          Sign out
        </Button>
      </header>
      <div class="flex flex-1">{props.children}</div>
    </div>
  );
}
