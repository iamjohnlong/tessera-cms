import type { JSX } from "@solidjs/web";
import { createFileRoute, Navigate, Outlet, useLocation } from "@tanstack/solid-router";
import { useConvexAuth, useConvexMutation } from "@tessera-cms/convex-solid";
import { createSignal, Loading, Match, onSettled, Show, Switch } from "solid-js";
import { LanguageSync } from "~/components/account/LanguagePreference";
import { ShellSkeleton } from "~/components/Spinner";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { registerWebMcp } from "~/lib/pageAgent";

export const Route = createFileRoute("/_authed")({
  ssr: false,
  component: AuthedLayout,
});

/** Signed-in pages. Each renders its own frame (AppShell) with the sidebar that fits it. */
function AuthedLayout() {
  const auth = useConvexAuth();
  const location = useLocation();
  return (
    <Switch fallback={<ShellSkeleton />}>
      <Match when={!auth.isLoading() && !auth.isAuthenticated()}>
        {/* Back here after signing in, e.g. to an invitation link. */}
        <Navigate to="/sign-in" search={{ redirect: location().href }} />
      </Match>
      <Match when={auth.isAuthenticated()}>
        <InstanceMember>
          <Outlet />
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
  // AI-10: the page bridge's tools for the browser's own agent, where it has WebMCP.
  onSettled(() => registerWebMcp());
  return (
    <Show when={ready()} fallback={<ShellSkeleton label={t("authed.joiningWorkspace")} />}>
      <Loading>
        <LanguageSync />
      </Loading>
      {props.children}
    </Show>
  );
}
