import type { JSX } from "@solidjs/web";
import { Drawer, DrawerBackdrop, DrawerContent, DrawerTitle } from "@ui-sdk/solid/drawer";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/solid/tooltip";
import { type Accessor, createContext, createSignal, onSettled, Show, useContext } from "solid-js";
import { Icon } from "./icons";

/**
 * An app sidebar in the shape of shadcn/ui's sidebar blocks: a header (project switcher), grouped
 * navigation, a footer (account), and an inset main area whose header holds the toggle and
 * breadcrumbs. On wide screens it collapses to icons (⌘B or Ctrl+B, remembered per browser);
 * on narrow screens it opens as a drawer from the left.
 */

interface SidebarState {
  collapsed: Accessor<boolean>;
  mobile: Accessor<boolean>;
  mobileOpen: Accessor<boolean>;
  setMobileOpen: (open: boolean) => void;
  toggle: () => void;
}

const SidebarContext = createContext<SidebarState>();

export function useSidebar(): SidebarState {
  const sidebar = useContext(SidebarContext);
  if (!sidebar) throw new Error("useSidebar must be used inside SidebarProvider");
  return sidebar;
}

const MOBILE_QUERY = "(max-width: 767px)";

export function SidebarProvider(props: { children: JSX.Element; storageKey?: string }) {
  const [collapsed, setCollapsed] = createSignal(false);
  const [mobile, setMobile] = createSignal(false);
  const [mobileOpen, setMobileOpen] = createSignal(false);
  const storageKey = () => props.storageKey ?? "tessera:sidebar";

  const toggle = () => {
    if (mobile()) {
      setMobileOpen(!mobileOpen());
      return;
    }
    const next = !collapsed();
    setCollapsed(next);
    localStorage.setItem(storageKey(), next ? "collapsed" : "expanded");
  };

  onSettled(() => {
    setCollapsed(localStorage.getItem(storageKey()) === "collapsed");
    const media = window.matchMedia(MOBILE_QUERY);
    const onMedia = () => setMobile(media.matches);
    onMedia();
    media.addEventListener("change", onMedia);
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "b" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      media.removeEventListener("change", onMedia);
      window.removeEventListener("keydown", onKey);
    };
  });

  return (
    <SidebarContext value={{ collapsed, mobile, mobileOpen, setMobileOpen, toggle }}>
      <div class="flex min-h-svh w-full">{props.children}</div>
    </SidebarContext>
  );
}

export function Sidebar(props: { children: JSX.Element; label: string }) {
  const sidebar = useSidebar();
  return (
    <Show
      when={sidebar.mobile()}
      fallback={
        <aside
          aria-label={props.label}
          data-state={sidebar.collapsed() ? "collapsed" : "expanded"}
          class="group/sidebar sticky top-0 flex h-svh w-64 shrink-0 flex-col border-r border-line bg-slate-50 transition-[width] duration-200 ease-out data-[state=collapsed]:w-12 dark:bg-slate-900"
        >
          {props.children}
          <button
            type="button"
            aria-label="Toggle sidebar"
            title="Toggle sidebar (⌘B)"
            tabindex={-1}
            onClick={() => sidebar.toggle()}
            class="absolute inset-y-0 -right-2 w-4 cursor-ew-resize after:absolute after:inset-y-0 after:left-1/2 after:w-px hover:after:bg-slate-300"
          />
        </aside>
      }
    >
      <Drawer
        side="left"
        open={sidebar.mobileOpen()}
        onOpenChange={(open) => sidebar.setMobileOpen(open)}
      >
        <DrawerBackdrop />
        <DrawerContent class="w-72 max-w-[85vw] gap-0 p-0">
          <nav
            aria-label={props.label}
            data-state="expanded"
            class="group/sidebar flex h-full flex-col bg-slate-50 dark:bg-slate-900"
          >
            <DrawerTitle class="sr-only">{props.label}</DrawerTitle>
            {props.children}
          </nav>
        </DrawerContent>
      </Drawer>
    </Show>
  );
}

export function SidebarHeader(props: { children: JSX.Element }) {
  return <div class="flex flex-col gap-2 p-2">{props.children}</div>;
}

export function SidebarContent(props: { children: JSX.Element }) {
  return (
    <div class="flex min-h-0 flex-1 flex-col gap-1 overflow-x-hidden overflow-y-auto">
      {props.children}
    </div>
  );
}

export function SidebarFooter(props: { children: JSX.Element }) {
  return <div class="flex flex-col gap-2 p-2">{props.children}</div>;
}

export function SidebarGroup(props: { label?: string; children: JSX.Element }) {
  return (
    <section class="relative flex w-full min-w-0 flex-col p-2">
      <Show when={props.label}>
        <h2 class="flex h-8 shrink-0 items-center rounded-md px-2 text-xs font-medium text-muted transition-[margin,opacity] duration-200 group-data-[state=collapsed]/sidebar:-mt-8 group-data-[state=collapsed]/sidebar:opacity-0">
          {props.label}
        </h2>
      </Show>
      <ul class="flex w-full min-w-0 flex-col gap-1">{props.children}</ul>
    </section>
  );
}

/**
 * Item classes. Links that TanStack Router marks active (`data-status="active"`) are
 * highlighted; collapsed, an item shrinks to its icon.
 */
const ITEM_CLASS =
  "flex w-full min-w-0 items-center gap-2 overflow-hidden justify-start rounded-md border-0 bg-transparent px-2 text-left text-sm font-normal no-underline text-slate-700 outline-none ring-indigo-500 transition-[width,height,padding] hover:bg-slate-200/70 hover:text-slate-900 focus-visible:ring-2 data-[status=active]:bg-slate-200/80 data-[status=active]:font-medium data-[status=active]:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:data-[status=active]:bg-slate-800 [&>span]:truncate [&>svg]:size-4 [&>svg]:shrink-0";
const SIZE_CLASS = {
  md: "h-8 group-data-[state=collapsed]/sidebar:size-8 group-data-[state=collapsed]/sidebar:p-2",
  lg: "h-12 group-data-[state=collapsed]/sidebar:size-8 group-data-[state=collapsed]/sidebar:p-0",
};

export const sidebarItemClass = (size: keyof typeof SIZE_CLASS = "md") =>
  `${ITEM_CLASS} ${SIZE_CLASS[size]}`;

/** Attributes an item's element receives; spread them onto the link or button it renders. */
export interface SidebarItemAttributes {
  class: string;
  children: JSX.Element;
  onClick?: JSX.EventHandlerUnion<HTMLElement, MouseEvent>;
  [attribute: string]: unknown;
}

/**
 * One navigation item. `render` draws the element, usually a router link, from the attributes
 * it's given; collapsed, the item gets a tooltip with its label. Choosing an item closes the
 * mobile drawer.
 */
export function SidebarItem(props: {
  label: string;
  icon: JSX.Element;
  render: (attributes: SidebarItemAttributes) => JSX.Element;
}) {
  const sidebar = useSidebar();
  const content = () => (
    <>
      {props.icon}
      <span>{props.label}</span>
    </>
  );
  const close = () => sidebar.setMobileOpen(false);
  return (
    <li>
      <Show
        when={sidebar.collapsed() && !sidebar.mobile()}
        fallback={props.render({ class: sidebarItemClass(), children: content(), onClick: close })}
      >
        <Tooltip>
          <TooltipTrigger
            render={(attributes) =>
              props.render({ ...attributes, class: sidebarItemClass(), children: content() })
            }
          />
          <TooltipContent side="right">{props.label}</TooltipContent>
        </Tooltip>
      </Show>
    </li>
  );
}

export function SidebarTrigger() {
  const sidebar = useSidebar();
  return (
    <button
      type="button"
      aria-label="Toggle sidebar"
      title="Toggle sidebar (⌘B)"
      onClick={() => sidebar.toggle()}
      class="-ml-1 inline-flex size-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800"
    >
      <Icon name="panelLeft" />
    </button>
  );
}

export function SidebarInset(props: { children: JSX.Element }) {
  return <div class="flex min-w-0 flex-1 flex-col">{props.children}</div>;
}
