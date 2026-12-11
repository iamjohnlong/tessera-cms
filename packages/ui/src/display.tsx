import type { JSX } from "@solidjs/web";
import { Button as BaseButton } from "@ui-sdk/solid/button";
import {
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastRegion,
  ToastTitle,
} from "@ui-sdk/solid/toast";
import { omit, Show } from "solid-js";
import { uiStrings } from "./i18n";

type BaseButtonProps = Parameters<typeof BaseButton>[0];

/**
 * ui-sdk's Button with Tessera's variants: `solid` (primary), `destructive`, `ghost` (no
 * border until hovered), or outline; `size="sm"` for dense rows and toolbars.
 *
 * Don't put `aria-label` on a button that also has visible text: ui-sdk squares any labelled
 * button whose only element is an icon (text nodes don't count), and the visible text already
 * names it. For extra context, add visually hidden text (`<span class="sr-only">`) instead;
 * for icon-only buttons use `IconButton`.
 */
export function Button(
  props: BaseButtonProps & {
    variant?: "solid" | "destructive" | "outline" | "ghost";
    size?: "sm" | "md";
  },
) {
  const rest = omit(props, "variant", "size");
  return (
    <BaseButton
      {...rest}
      data-variant={props.variant === "outline" ? undefined : props.variant}
      data-size={props.size === "sm" ? "sm" : undefined}
    />
  );
}

const BADGE_TONES = {
  neutral:
    "bg-zinc-100 text-zinc-700 ring-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:ring-zinc-700",
  success:
    "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/30",
  info: "bg-indigo-50 text-indigo-700 ring-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-500/30",
  warning:
    "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30",
  danger:
    "bg-red-50 text-red-700 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/30",
} as const;

export function Badge(props: { tone?: keyof typeof BADGE_TONES; children: JSX.Element }) {
  return (
    <span
      class={`inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] leading-4 font-medium ring-1 ring-inset ${BADGE_TONES[props.tone ?? "neutral"]}`}
    >
      {props.children}
    </span>
  );
}

/**
 * Class names for plain tables, until TanStack Table supports Solid 2. Put a table in
 * `tableClasses.frame` (rounded border), or in a flush `Card` inside `tableClasses.scroller`.
 * Both scroll sideways when the table is wider, with an edge shadow on the side that has more.
 *
 * Column priority: put `tableClasses.hideBelow.md` (etc.) on a secondary column's header cell
 * and body cells to hide it while the table's scroller is narrower than that size. It follows
 * the table's own width, not the window's, so it works with the sidebar, drawers and split
 * panes: `sm` < 28rem, `md` < 42rem, `lg` < 56rem, `xl` < 72rem.
 */
export const tableClasses = {
  frame:
    "@container/table scroll-shadows-x relative overflow-x-auto rounded-xl border border-line bg-surface shadow-xs",
  scroller: "@container/table scroll-shadows-x relative overflow-x-auto",
  table: "w-full border-collapse text-sm",
  head: "border-b border-line bg-canvas/60 text-start text-xs text-muted",
  headCell: "px-4 py-2.5 font-medium whitespace-nowrap",
  row: "group/row border-b border-line last:border-b-0 transition-colors hover:bg-canvas/70",
  cell: "px-4 py-2.5 align-middle",
  hideBelow: {
    sm: "hidden @md/table:table-cell",
    md: "hidden @2xl/table:table-cell",
    lg: "hidden @4xl/table:table-cell",
    xl: "hidden @6xl/table:table-cell",
  },
};

/** Renders the toasts queued with ui-sdk's `toast()`. Mount once at the root. */
export function ToastHost() {
  return (
    // Bottom left: right-side drawers keep their submit buttons bottom right.
    <ToastRegion class="fixed bottom-4 start-4 z-[60] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2">
      {(item) => (
        <Toast class="rounded-xl border border-line bg-surface p-3.5 pe-8 shadow-lg">
          <ToastTitle class="text-sm font-medium" />
          <ToastDescription class="text-xs text-muted" />
          {/* An action such as Undo: a small outline button under the text. */}
          <Show when={item.action}>
            <ToastAction class="mt-2.5 inline-flex h-7 items-center rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-ink shadow-xs transition-colors hover:bg-canvas data-pending:opacity-60" />
          </Show>
          <ToastClose aria-label={uiStrings().dismiss} class="absolute top-2 end-2 text-muted" />
        </Toast>
      )}
    </ToastRegion>
  );
}
