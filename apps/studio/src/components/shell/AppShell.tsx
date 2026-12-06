import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import { convexQuery, useConvexAuth } from "@tessera/convex-solid";
import {
  Icon,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
  sidebarItemClass,
} from "@tessera/ui";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/solid/menu";
import { Loading } from "solid-js";
import { api } from "~/lib/convex";
import { NotificationsMenu } from "./Notifications";

/**
 * The Studio's frame: a collapsible sidebar (header, navigation, account) beside the page, whose
 * header shows the sidebar toggle and breadcrumbs.
 */
export function AppShell(props: {
  header: JSX.Element;
  navigation: JSX.Element;
  breadcrumbs: JSX.Element;
  actions?: JSX.Element;
  children: JSX.Element;
}) {
  return (
    <SidebarProvider>
      <Sidebar label="Studio">
        <SidebarHeader>{props.header}</SidebarHeader>
        <SidebarContent>{props.navigation}</SidebarContent>
        <SidebarFooter>
          <Loading>
            <AccountMenu />
          </Loading>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset>
        <header class="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b border-line bg-white/90 px-4 backdrop-blur dark:bg-slate-950/90">
          <SidebarTrigger />
          <div class="mr-1 h-4 w-px bg-slate-200 dark:bg-slate-700" />
          {props.breadcrumbs}
          <div class="ml-auto flex items-center gap-2">
            {props.actions}
            <NotificationsMenu />
          </div>
        </header>
        <main class="min-w-0 flex-1">{props.children}</main>
      </SidebarInset>
    </SidebarProvider>
  );
}

/** A square with an initial, standing in for a logo or avatar. */
export function Monogram(props: { text: string; tone?: "brand" | "neutral" }) {
  return (
    <span
      aria-hidden="true"
      class={`flex size-8 shrink-0 items-center justify-center rounded-lg text-sm font-semibold uppercase ${
        props.tone === "neutral"
          ? "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-100"
          : "bg-indigo-600 text-white"
      }`}
    >
      {props.text.charAt(0)}
    </span>
  );
}

const ROLE_LABELS: Record<string, string> = { owner: "Owner", admin: "Admin", member: "Member" };

function AccountMenu() {
  const auth = useConvexAuth();
  const navigate = useNavigate();
  const me = useQuery(() => convexQuery(api.instance.me, {}));
  const name = () => me.data.username ?? "Account";

  return (
    <Menu
      onAction={(value) => {
        if (value === "projects") void navigate({ to: "/projects" });
        if (value === "sign-out") void auth.signOut();
      }}
    >
      <MenuTrigger class={sidebarItemClass("lg")} aria-label={`Account: ${name()}`}>
        <Monogram text={name()} tone="neutral" />
        <span class="flex min-w-0 flex-1 flex-col leading-tight">
          <span class="truncate font-medium">{name()}</span>
          <span class="truncate text-xs text-muted">{ROLE_LABELS[me.data.role ?? ""] ?? "—"}</span>
        </span>
        <Icon name="chevronsUpDown" class="ml-auto size-4 text-muted" />
      </MenuTrigger>
      <MenuContent side="top" align="start" class="min-w-56">
        <MenuGroup>
          <MenuGroupLabel>Signed in as {name()}</MenuGroupLabel>
          <MenuItem value="projects">
            <Icon name="layoutGrid" />
            All projects
          </MenuItem>
        </MenuGroup>
        <MenuSeparator />
        <MenuItem value="sign-out">
          <Icon name="logOut" />
          Sign out
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
