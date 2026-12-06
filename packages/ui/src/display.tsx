import type { JSX } from "@solidjs/web";
import { Button as BaseButton } from "@ui-sdk/solid/button";
import { Toast, ToastClose, ToastDescription, ToastRegion, ToastTitle } from "@ui-sdk/solid/toast";
import { omit } from "solid-js";

type BaseButtonProps = Parameters<typeof BaseButton>[0];

/** ui-sdk's Button with Tessera's variants: `solid` (primary), `destructive`, or outline. */
export function Button(props: BaseButtonProps & { variant?: "solid" | "destructive" | "outline" }) {
  const rest = omit(props, "variant");
  return (
    <BaseButton {...rest} data-variant={props.variant === "outline" ? undefined : props.variant} />
  );
}

const BADGE_TONES = {
  neutral: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  success: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200",
  info: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200",
  warning: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
  danger: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200",
} as const;

export function Badge(props: { tone?: keyof typeof BADGE_TONES; children: JSX.Element }) {
  return (
    <span
      class={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${BADGE_TONES[props.tone ?? "neutral"]}`}
    >
      {props.children}
    </span>
  );
}

/** Class names for plain tables (the entries list), until TanStack Table supports Solid 2. */
export const tableClasses = {
  table: "w-full border-collapse text-sm",
  head: "border-b border-line text-left text-xs uppercase tracking-wide text-muted",
  headCell: "px-3 py-2 font-medium",
  row: "border-b border-line hover:bg-slate-50 dark:hover:bg-slate-900",
  cell: "px-3 py-2 align-middle",
};

/** Renders the toasts queued with ui-sdk's `toast()`. Mount once at the root. */
export function ToastHost() {
  return (
    // Bottom left: right-side drawers keep their submit buttons bottom right.
    <ToastRegion class="fixed bottom-4 left-4 z-[60] flex w-80 flex-col gap-2">
      {() => (
        <Toast class="rounded-lg border border-line bg-surface p-3 shadow-lg">
          <ToastTitle class="text-sm font-medium" />
          <ToastDescription class="text-xs text-muted" />
          <ToastClose aria-label="Dismiss" class="absolute top-2 right-2 text-muted" />
        </Toast>
      )}
    </ToastRegion>
  );
}
