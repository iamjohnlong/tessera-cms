import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import { convexQuery, useConvexAuth } from "@tessera/convex-solid";
import {
  Avatar,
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
import { createSignal, For, Loading, onSettled, Show } from "solid-js";
import { api } from "~/lib/convex";
import { followSystemTheme, setTheme, storedTheme, type ThemeChoice } from "~/lib/theme";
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
        <header class="@container/header sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 border-b border-line bg-surface/85 px-3 backdrop-blur-md sm:px-4">
          <SidebarTrigger />
          <div class="mr-1 h-4 w-px bg-line" />
          {props.breadcrumbs}
          <div class="ml-auto flex items-center gap-1.5">
            {props.actions}
            <NotificationsMenu />
          </div>
        </header>
        <main class="min-w-0 flex-1">{props.children}</main>
      </SidebarInset>
    </SidebarProvider>
  );
}

/** A rounded square with an initial, standing in for a project's or the product's logo. */
export function Monogram(props: { text: string }) {
  return (
    <span
      aria-hidden="true"
      class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-linear-to-br from-indigo-500 to-violet-600 text-sm font-semibold text-white uppercase shadow-sm ring-1 ring-white/20 ring-inset"
    >
      {props.text.trim().charAt(0)}
    </span>
  );
}

const THEMES: { value: ThemeChoice; label: string; icon: "sun" | "moon" | "appWindow" }[] = [
  { value: "light", label: "Light", icon: "sun" },
  { value: "dark", label: "Dark", icon: "moon" },
  { value: "system", label: "System", icon: "appWindow" },
];

const ROLE_LABELS: Record<string, string> = { owner: "Owner", admin: "Admin", member: "Member" };

function AccountMenu() {
  const auth = useConvexAuth();
  const navigate = useNavigate();
  const me = useQuery(() => convexQuery(api.instance.me, {}));
  const name = () => me.data.username ?? "Account";
  const [theme, setThemeChoice] = createSignal<ThemeChoice>("system");
  onSettled(() => {
    setThemeChoice(storedTheme());
    return followSystemTheme();
  });

  return (
    <Menu
      onAction={(value) => {
        if (value === "projects") void navigate({ to: "/projects" });
        if (value === "account") void navigate({ to: "/account" });
        if (value === "organization") void navigate({ to: "/organization" });
        if (value === "sign-out") void auth.signOut();
        const choice = THEMES.find((option) => `theme:${option.value}` === value);
        if (choice) {
          setTheme(choice.value);
          setThemeChoice(choice.value);
        }
      }}
    >
      <MenuTrigger class={sidebarItemClass("lg")} aria-label={`Account: ${name()}`}>
        <span class="flex size-8 shrink-0 items-center justify-center">
          <Avatar name={name()} size="md" />
        </span>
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
          <MenuItem value="account">
            <Icon name="key" />
            Account
          </MenuItem>
          <Show when={me.data.role === "owner" || me.data.role === "admin"}>
            <MenuItem value="organization">
              <Icon name="users" />
              Organization
            </MenuItem>
          </Show>
        </MenuGroup>
        <MenuSeparator />
        <MenuGroup>
          <MenuGroupLabel>Theme</MenuGroupLabel>
          <For each={THEMES}>
            {(option) => (
              <MenuItem value={`theme:${option.value}`}>
                <Icon name={option.icon} />
                <span class="flex-1">{option.label}</span>
                <Show when={theme() === option.value}>
                  <Icon name="check" label="Current theme" />
                </Show>
              </MenuItem>
            )}
          </For>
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
