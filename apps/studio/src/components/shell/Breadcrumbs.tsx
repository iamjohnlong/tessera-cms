import type { JSX } from "@solidjs/web";
import { Icon } from "@tessera-cms/ui";
import { For, Show } from "solid-js";
import { t } from "~/i18n";

/** One step of the trail: a link while it's an ancestor, plain text for the current page. */
export interface Crumb {
  label: string;
  /** Renders the step as a link; the last crumb ignores it. */
  link?: (label: string) => JSX.Element;
  /** Renders the current page's step from live data, e.g. an entry's title; `label` is its fallback. */
  render?: () => JSX.Element;
}

export function Breadcrumbs(props: { crumbs: Crumb[] }) {
  return (
    <nav aria-label={t("breadcrumbs.breadcrumb")} class="min-w-0">
      <ol class="flex min-w-0 items-center gap-1 text-[0.8125rem] text-muted">
        <For each={props.crumbs}>
          {(crumb, index) => (
            // On a phone only the parent and the current page fit.
            <li
              class={`min-w-0 items-center gap-1 ${
                index() < props.crumbs.length - 2 ? "hidden sm:flex" : "flex"
              }`}
            >
              <Show when={index() > 0}>
                <Icon
                  name="chevronRight"
                  class={`size-3.5 shrink-0 text-zinc-300 dark:text-zinc-600 ${
                    index() === props.crumbs.length - 2 ? "hidden sm:block" : ""
                  }`}
                />
              </Show>
              <Show
                when={index() < props.crumbs.length - 1 && crumb.link}
                fallback={
                  <span
                    class={`truncate ${
                      index() === props.crumbs.length - 1 ? "font-medium text-ink" : ""
                    }`}
                    aria-current={index() === props.crumbs.length - 1 ? "page" : undefined}
                  >
                    {crumb.render ? crumb.render() : crumb.label}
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
