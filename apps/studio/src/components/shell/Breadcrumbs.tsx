import type { JSX } from "@solidjs/web";
import { Icon } from "@tessera/ui";
import { For, Show } from "solid-js";

/** One step of the trail: a link while it's an ancestor, plain text for the current page. */
export interface Crumb {
  label: string;
  /** Renders the step as a link; the last crumb ignores it. */
  link?: (label: string) => JSX.Element;
}

export function Breadcrumbs(props: { crumbs: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" class="min-w-0">
      <ol class="flex min-w-0 items-center gap-1.5 text-sm text-muted">
        <For each={props.crumbs}>
          {(crumb, index) => (
            <li class="flex min-w-0 items-center gap-1.5">
              <Show when={index() > 0}>
                <Icon name="chevronRight" class="size-3.5 shrink-0" />
              </Show>
              <Show
                when={index() < props.crumbs.length - 1 && crumb.link}
                fallback={
                  <span
                    class="truncate font-normal text-slate-900 dark:text-slate-100"
                    aria-current={index() === props.crumbs.length - 1 ? "page" : undefined}
                  >
                    {crumb.label}
                  </span>
                }
              >
                {(link) => link()(crumb.label)}
              </Show>
            </li>
          )}
        </For>
      </ol>
    </nav>
  );
}
