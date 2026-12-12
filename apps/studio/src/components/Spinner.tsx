import { Page, Skeleton } from "@tessera-cms/ui";
import { For } from "solid-js";
import { t } from "~/i18n";

/** A small spinning ring, sized and coloured by its class (it inherits the text colour). */
export function SpinnerIcon(props: { class?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      class={`shrink-0 animate-spin ${props.class ?? "size-4"}`}
    >
      <circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-opacity="0.2" stroke-width="2" />
      <path
        d="M14.5 8A6.5 6.5 0 0 0 8 1.5"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
      />
    </svg>
  );
}

/** A centered loading indicator with a short label. */
export function Spinner(props: { label?: string }) {
  return (
    <div
      class="flex items-center justify-center gap-2.5 p-8 text-[0.8125rem] text-muted"
      role="status"
    >
      <SpinnerIcon class="size-4 text-brand" />
      {props.label ?? t("common.loading")}
    </div>
  );
}

/** Widths of the sidebar's link placeholders, so the column reads like a list of names. */
const NAV_WIDTHS = ["w-16", "w-12", "w-20", "w-14", "w-24", "w-[4.5rem]"];

/**
 * The Studio's frame in outline while a signed-in page loads, laid out like `AppShell`: the
 * sidebar's switcher, Home and link groups and account row, the top bar's search, Copilot and
 * notifications, and a page header over a list.
 */
export function ShellSkeleton(props: { label?: string }) {
  const navRow = (index: number) => (
    <div class="flex h-8 items-center gap-2.5 px-2">
      <Skeleton class="size-4 rounded" />
      <Skeleton class={`h-3 ${NAV_WIDTHS[index % NAV_WIDTHS.length]}`} />
    </div>
  );
  return (
    <div class="flex h-svh bg-canvas" role="status">
      <span class="sr-only">{props.label ?? t("common.loading")}</span>
      <div class="hidden w-60 shrink-0 flex-col p-2 md:flex">
        <div class="flex h-12 items-center gap-2.5 px-2">
          <Skeleton class="size-8 rounded-lg" />
          <div class="flex flex-1 flex-col gap-1.5">
            <Skeleton class="h-3 w-20" />
            <Skeleton class="h-2.5 w-12" />
          </div>
        </div>
        <div class="mt-4">{navRow(0)}</div>
        <For each={[6, 2, 5, 2]}>
          {(rows, group) => (
            <div class="mt-5 flex flex-col gap-px">
              <div class="flex h-7 items-center px-2">
                <Skeleton class="h-2.5 w-16" />
              </div>
              <For each={Array.from({ length: rows })}>
                {(_, index) => navRow(group() + index())}
              </For>
            </div>
          )}
        </For>
        <div class="mt-auto flex h-12 items-center gap-2.5 px-2">
          <Skeleton class="size-8 rounded-full" />
          <div class="flex flex-1 flex-col gap-1.5">
            <Skeleton class="h-3 w-16" />
            <Skeleton class="h-2.5 w-10" />
          </div>
        </div>
      </div>
      <div class="flex min-w-0 flex-1 flex-col bg-surface md:my-2 md:me-2 md:rounded-xl md:border md:border-line md:shadow-sm">
        <div class="@container/header flex h-12 shrink-0 items-center gap-2 border-b border-line px-3 sm:px-4">
          <Skeleton class="-ms-1 size-8 rounded-lg" />
          <div class="me-1 h-4 w-px bg-line" />
          <Skeleton class="h-3 w-36" />
          <div class="ms-auto flex items-center gap-1.5">
            {/* Search and Copilot are icon buttons until the bar is wide enough for labels. */}
            <Skeleton class="size-8 rounded-lg @2xl/header:w-56" />
            <Skeleton class="size-8 rounded-lg @2xl/header:w-[5.5rem]" />
            <Skeleton class="size-8 rounded-lg" />
          </div>
        </div>
        <Page>
          <div class="flex flex-col gap-1">
            <Skeleton class="my-1.5 h-5 w-48" />
            <Skeleton class="my-1 h-3.5 w-80 max-w-full" />
          </div>
          <div class="flex flex-col overflow-hidden rounded-xl border border-line">
            <For each={["w-1/3", "w-2/5", "w-1/4", "w-1/3", "w-1/5"]}>
              {(width) => (
                <div class="flex h-12 items-center gap-4 border-b border-line px-4 last:border-b-0">
                  <Skeleton class={`h-3.5 ${width}`} />
                  <Skeleton class="h-3 w-1/6" />
                  <Skeleton class="ms-auto h-3 w-16" />
                </div>
              )}
            </For>
          </div>
        </Page>
      </div>
    </div>
  );
}
