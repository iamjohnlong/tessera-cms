import { Skeleton } from "@tessera/ui";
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

/** The Studio's frame in outline (sidebar, header, page) while a signed-in page loads. */
export function ShellSkeleton(props: { label?: string }) {
  return (
    <div class="flex h-svh bg-canvas" role="status">
      <span class="sr-only">{props.label ?? t("common.loading")}</span>
      <div class="hidden w-60 shrink-0 flex-col gap-6 p-3 md:flex">
        <div class="flex items-center gap-2.5 px-1 py-0.5">
          <Skeleton class="size-8 rounded-lg opacity-25" />
          <div class="flex flex-1 flex-col gap-1.5">
            <Skeleton class="h-3 w-20 opacity-25" />
            <Skeleton class="h-2.5 w-12 opacity-15" />
          </div>
        </div>
        <For each={[4, 3, 2]}>
          {(rows) => (
            <div class="flex flex-col gap-3 px-2">
              <Skeleton class="h-2.5 w-14 opacity-15" />
              <For each={Array.from({ length: rows })}>
                {() => (
                  <div class="flex items-center gap-2.5">
                    <Skeleton class="size-4 rounded opacity-20" />
                    <Skeleton class="h-3 w-24 opacity-20" />
                  </div>
                )}
              </For>
            </div>
          )}
        </For>
      </div>
      <div class="flex min-w-0 flex-1 flex-col bg-surface md:my-2 md:me-2 md:rounded-xl md:border md:border-line md:shadow-sm">
        <div class="flex h-12 shrink-0 items-center gap-3 border-b border-line px-4">
          <Skeleton class="size-5 rounded opacity-20" />
          <Skeleton class="h-3 w-36 opacity-20" />
          <div class="ms-auto flex items-center gap-2">
            <Skeleton class="h-7 w-20 rounded-md opacity-15" />
            <Skeleton class="hidden h-7 w-52 rounded-md opacity-15 sm:block" />
            <Skeleton class="size-7 rounded-md opacity-15" />
          </div>
        </div>
        <div class="flex flex-col gap-6 p-8">
          <div class="flex flex-col gap-2.5">
            <Skeleton class="h-5 w-48 opacity-25" />
            <Skeleton class="h-3 w-80 max-w-full opacity-15" />
          </div>
          <div class="flex flex-col overflow-hidden rounded-xl border border-line">
            <For each={[0, 1, 2, 3, 4]}>
              {() => (
                <div class="flex items-center gap-4 border-b border-line px-4 py-3.5 last:border-b-0">
                  <Skeleton class="h-3 w-1/3 opacity-20" />
                  <Skeleton class="h-3 w-1/6 opacity-15" />
                  <Skeleton class="ms-auto h-3 w-16 opacity-15" />
                </div>
              )}
            </For>
          </div>
        </div>
      </div>
    </div>
  );
}
