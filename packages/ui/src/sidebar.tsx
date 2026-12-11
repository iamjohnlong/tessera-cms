import type { JSX } from "@solidjs/web";
import { Drawer, DrawerBackdrop, DrawerContent, DrawerTitle } from "@ui-sdk/solid/drawer";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/solid/tooltip";
import { type Accessor, createContext, createSignal, onSettled, Show, useContext } from "solid-js";
import { uiStrings } from "./i18n";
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
      <div class="flex min-h-svh w-full bg-canvas">{props.children}</div>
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
          class="group/sidebar sticky top-0 flex h-svh w-60 shrink-0 flex-col bg-canvas transition-[width] duration-200 ease-out data-[state=collapsed]:w-14"
        >
          {props.children}
          <button
            type="button"
            aria-label={uiStrings().toggleSidebar}
            title={`${uiStrings().toggleSidebar} (⌘B)`}
            tabindex={-1}
            onClick={() => sidebar.toggle()}
            class="absolute inset-y-0 -end-1 w-2 cursor-ew-resize after:absolute after:inset-y-4 after:left-1/2 after:w-px after:rounded-full after:transition-colors hover:after:bg-zinc-300 dark:hover:after:bg-zinc-700"
          />
        </aside>
      }
    >
      <Drawer
        side="start"
        open={sidebar.mobileOpen()}
        onOpenChange={(open) => sidebar.setMobileOpen(open)}
      >
        <DrawerBackdrop />
        <DrawerContent class="w-72 max-w-[85vw] gap-0 p-0">
          <nav
            aria-label={props.label}
            data-state="expanded"
            class="group/sidebar flex h-full flex-col bg-canvas"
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
        <h2 class="flex h-7 shrink-0 items-center rounded-md px-2 text-[11px] font-medium tracking-wide text-muted uppercase transition-[margin,opacity] duration-200 group-data-[state=collapsed]/sidebar:-mt-7 group-data-[state=collapsed]/sidebar:opacity-0">
          {props.label}
        </h2>
      </Show>
      <ul class="flex w-full min-w-0 flex-col gap-px">{props.children}</ul>
    </section>
  );
}

/**
 * Item classes. Links that TanStack Router marks active (`data-status="active"`) are
 * highlighted; collapsed, an item shrinks to its icon.
 */
const ITEM_CLASS =
  "flex w-full min-w-0 items-center gap-2.5 overflow-hidden justify-start rounded-lg border-0 bg-transparent px-2 text-start text-[0.8125rem] font-normal shadow-none text-zinc-600 outline-none ring-brand/40 transition-[width,height,padding,background-color,color] hover:bg-zinc-200/60 hover:text-zinc-900 focus-visible:ring-2 data-[status=active]:bg-surface data-[status=active]:font-medium data-[status=active]:text-zinc-900 data-[status=active]:shadow-sm data-[status=active]:ring-1 data-[status=active]:ring-zinc-950/5 dark:text-zinc-400 dark:hover:bg-zinc-800/70 dark:hover:text-zinc-100 dark:data-[status=active]:bg-zinc-800 dark:data-[status=active]:text-zinc-50 dark:data-[status=active]:ring-white/5 [&>span]:truncate [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-zinc-400 data-[status=active]:[&>svg]:text-brand dark:[&>svg]:text-zinc-500";
const SIZE_CLASS = {
  md: "h-8 group-data-[state=collapsed]/sidebar:size-8 group-data-[state=collapsed]/sidebar:p-2",
  lg: "h-12 hover:bg-zinc-200/50 group-data-[state=collapsed]/sidebar:size-10 group-data-[state=collapsed]/sidebar:p-1",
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
          <TooltipContent side="end">{props.label}</TooltipContent>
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
      aria-label={uiStrings().toggleSidebar}
      title={`${uiStrings().toggleSidebar} (⌘B)`}
      onClick={() => sidebar.toggle()}
      class="-ms-1 inline-flex size-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-muted hover:text-ink"
    >
      <Icon name="panelLeft" />
    </button>
  );
}

/**
 * The page beside the sidebar. On wide screens it's a raised panel that scrolls by itself, so
 * its sticky header and rounded corners stay put; on narrow screens the page scrolls.
 */
export function SidebarInset(props: { children: JSX.Element }) {
  return (
    <div
      data-scroll-root=""
      class="relative flex min-w-0 flex-1 flex-col bg-surface md:my-2 md:me-2 md:h-[calc(100svh-1rem)] md:overflow-y-auto md:rounded-xl md:border md:border-line md:shadow-sm dark:md:border-zinc-800/80"
    >
      {props.children}
    </div>
  );
}
