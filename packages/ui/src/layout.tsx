import type { JSX } from "@solidjs/web";
import { omit, Show } from "solid-js";
import { Button } from "./display";
import { uiLocale, uiStrings } from "./i18n";
import { Icon, type IconName } from "./icons";

/**
 * Page-level building blocks, so every screen shares one rhythm: a `Page` column, a
 * `PageHeader` with the title and actions, and `Card`s for its sections.
 */

const PAGE_WIDTHS = {
  narrow: "max-w-3xl",
  default: "max-w-5xl",
  wide: "max-w-7xl",
  full: "",
};

/** A page's column: centred, padded, its sections spaced evenly. */
export function Page(props: { children: JSX.Element; width?: keyof typeof PAGE_WIDTHS }) {
  return (
    <div
      class={`mx-auto flex w-full flex-col gap-6 px-5 pt-7 pb-16 sm:px-8 ${PAGE_WIDTHS[props.width ?? "default"]}`}
    >
      {props.children}
    </div>
  );
}

/**
 * A page's title, what it's for, and its actions. `eyebrow` sits above the title (a kind or
 * parent). A long title truncates (full text on hover); actions wrap below it when narrow.
 * `trailing` is a compact control (a ⋯ menu) that stays top right at every width.
 */
export function PageHeader(props: {
  title: JSX.Element;
  description?: JSX.Element;
  eyebrow?: JSX.Element;
  actions?: JSX.Element;
  trailing?: JSX.Element;
  meta?: JSX.Element;
}) {
  return (
    <header class="flex items-start gap-3">
      <div class="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div class="flex min-w-0 flex-col gap-1">
          <Show when={props.eyebrow}>
            <div class="flex items-center gap-1.5 text-xs font-medium text-muted">
              {props.eyebrow}
            </div>
          </Show>
          <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <h1
              title={typeof props.title === "string" ? props.title : undefined}
              class="truncate text-[1.375rem] leading-8 font-semibold tracking-tight"
            >
              {props.title}
            </h1>
            {props.meta}
          </div>
          <Show when={props.description}>
            <p class="max-w-2xl text-sm text-muted">{props.description}</p>
          </Show>
        </div>
        <Show when={props.actions}>
          <div class="flex min-w-0 flex-wrap items-center gap-2">{props.actions}</div>
        </Show>
      </div>
      <Show when={props.trailing}>
        <div class="flex shrink-0 items-center">{props.trailing}</div>
      </Show>
    </header>
  );
}

/**
 * A raised section. With a `title` it gets a header row (title, description, actions); `flush`
 * drops the body padding for tables and lists that run edge to edge. It clips to its rounded
 * corners, so it shrinks in flex and grid rows (`min-w-0`) and long unbroken text wraps.
 */
export function Card(props: {
  children: JSX.Element;
  title?: string;
  description?: JSX.Element;
  actions?: JSX.Element;
  flush?: boolean;
  id?: string;
  class?: string;
}) {
  const headingId = () => (props.id ? `${props.id}-heading` : undefined);
  return (
    <section
      id={props.id}
      aria-labelledby={props.title ? headingId() : undefined}
      class={`min-w-0 overflow-clip rounded-xl border border-line bg-surface wrap-break-word shadow-xs ${props.class ?? ""}`}
    >
      <Show when={props.title}>
        <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-line px-5 py-4">
          <div class="flex min-w-0 flex-col gap-0.5">
            <h2 id={headingId()} class="text-[0.9375rem] font-semibold">
              {props.title}
            </h2>
            <Show when={props.description}>
              <p class="max-w-2xl text-[0.8125rem] text-muted">{props.description}</p>
            </Show>
          </div>
          <Show when={props.actions}>
            <div class="flex min-w-0 flex-wrap items-center gap-2">{props.actions}</div>
          </Show>
        </div>
      </Show>
      <div class={props.flush ? "" : "p-5"}>{props.children}</div>
    </section>
  );
}

/** What a page or list shows when there's nothing in it yet, with the action that fills it. */
export function EmptyState(props: {
  icon: IconName;
  title: string;
  description?: JSX.Element;
  action?: JSX.Element;
}) {
  return (
    <div class="flex flex-col items-center gap-3 px-6 py-14 text-center">
      <span class="flex size-11 items-center justify-center rounded-xl border border-line bg-canvas text-muted shadow-xs">
        <Icon name={props.icon} class="size-5" />
      </span>
      <div class="flex max-w-sm flex-col gap-1">
        <p class="text-sm font-semibold">{props.title}</p>
        <Show when={props.description}>
          <p class="text-[0.8125rem] text-muted">{props.description}</p>
        </Show>
      </div>
      <Show when={props.action}>
        <div class="mt-1 flex flex-wrap justify-center gap-2">{props.action}</div>
      </Show>
    </div>
  );
}

/** A row of controls above a list: search, filters, view options. */
export function Toolbar(props: { children: JSX.Element; label?: string }) {
  return (
    <div role="toolbar" aria-label={props.label} class="flex flex-wrap items-center gap-2">
      {props.children}
    </div>
  );
}

const STATUSES = {
  published: {
    label: "statusPublished",
    dot: "bg-emerald-500",
    text: "text-emerald-700 dark:text-emerald-300",
  },
  changed: {
    label: "statusChanged",
    dot: "bg-amber-500",
    text: "text-amber-700 dark:text-amber-300",
  },
  draft: { label: "statusDraft", dot: "bg-zinc-400", text: "text-muted" },
  scheduled: {
    label: "statusScheduled",
    dot: "bg-indigo-500",
    text: "text-indigo-700 dark:text-indigo-300",
  },
} as const;

export type EntryStatus = keyof typeof STATUSES;

/**
 * An entry's one status: `published` (live and unchanged), `changed` (live, with a newer draft),
 * `draft` (never published) or `scheduled`.
 */
export function StatusBadge(props: { status: EntryStatus; title?: string }) {
  return (
    <span
      title={props.title}
      class={`inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-2 py-0.5 text-xs font-medium ${STATUSES[props.status].text}`}
    >
      <span aria-hidden="true" class={`size-1.5 rounded-full ${STATUSES[props.status].dot}`} />
      {uiStrings()[STATUSES[props.status].label]}
    </span>
  );
}

const RELATIVE_STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["second", 60],
  ["minute", 60],
  ["hour", 24],
  ["day", 7],
  ["week", 4.35],
  ["month", 12],
  ["year", Number.POSITIVE_INFINITY],
];

const formats = new Map<
  string,
  { relative: Intl.RelativeTimeFormat; absolute: Intl.DateTimeFormat }
>();

/** The formatters of the kit's locale (`configureUi`), made once per locale. */
function timeFormats() {
  const locale = uiLocale();
  let found = formats.get(locale ?? "");
  if (!found) {
    found = {
      relative: new Intl.RelativeTimeFormat(locale, { numeric: "auto" }),
      absolute: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }),
    };
    formats.set(locale ?? "", found);
  }
  return found;
}

/** "3 hours ago", "in 2 days"; under a minute, "just now". */
export function relativeTime(time: number, now = Date.now()): string {
  let amount = (time - now) / 1000;
  if (Math.abs(amount) < 45) return uiStrings().justNow;
  const { relative, absolute } = timeFormats();
  for (const [unit, size] of RELATIVE_STEPS) {
    if (Math.abs(amount) < size) return relative.format(Math.round(amount), unit);
    amount /= size;
  }
  return absolute.format(time);
}

/** A time shown relative to now, with the exact date and time on hover. */
export function RelativeTime(props: { time: number; class?: string }) {
  return (
    <time
      datetime={new Date(props.time).toISOString()}
      title={timeFormats().absolute.format(props.time)}
      class={props.class}
    >
      {relativeTime(props.time)}
    </time>
  );
}

const AVATAR_TONES = [
  "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200",
  "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-200",
  "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200",
  "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-200",
  "bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-200",
  "bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-200",
];

const AVATAR_SIZES = { xs: "size-5 text-[10px]", sm: "size-6 text-[11px]", md: "size-8 text-xs" };

/** A person's (or project's) initial on a colour picked from their name, so it stays the same. */
export function Avatar(props: { name: string; size?: keyof typeof AVATAR_SIZES; class?: string }) {
  const tone = () => {
    let hash = 0;
    for (const char of props.name) hash = (hash * 31 + char.charCodeAt(0)) | 0;
    return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
  };
  return (
    <span
      aria-hidden="true"
      class={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold uppercase ${AVATAR_SIZES[props.size ?? "sm"]} ${tone()} ${props.class ?? ""}`}
    >
      {props.name.trim().charAt(0) || "?"}
    </span>
  );
}

/** A square button showing only an icon; `label` names it for screen readers and the tooltip. */
export function IconButton(
  props: Omit<Parameters<typeof Button>[0], "children"> & { icon: IconName; label: string },
) {
  const rest = omit(props, "icon", "label");
  return (
    <Button {...rest} aria-label={props.label} title={props.label} data-icon-only="">
      <Icon name={props.icon} />
    </Button>
  );
}

/** A keyboard key, e.g. <Kbd>⌘K</Kbd>. */
export function Kbd(props: { children: JSX.Element }) {
  return (
    <kbd class="inline-flex h-5 min-w-5 items-center justify-center rounded border border-line bg-canvas px-1 font-sans text-[11px] font-medium text-muted">
      {props.children}
    </kbd>
  );
}

/** A placeholder block while content loads. */
export function Skeleton(props: { class?: string }) {
  return (
    <span
      aria-hidden="true"
      class={`block animate-pulse rounded-md bg-muted ${props.class ?? ""}`}
    />
  );
}
