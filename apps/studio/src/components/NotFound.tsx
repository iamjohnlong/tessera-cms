import type { JSX } from "@solidjs/web";
import { Link } from "@tanstack/solid-router";
import { Icon, type IconName } from "@tessera-cms/ui";
import { Show } from "solid-js";
import { t } from "~/i18n";

/** A whole-page message (not found, an error) with a way back to the projects. */
export function StatusScreen(props: {
  icon: IconName;
  eyebrow?: string;
  title: string;
  description: JSX.Element;
  tone?: "neutral" | "danger";
}) {
  return (
    <div class="flex min-h-[70svh] flex-col items-center justify-center gap-5 px-6 py-16 text-center">
      <span
        class={`flex size-14 items-center justify-center rounded-2xl border shadow-sm ${
          props.tone === "danger"
            ? "border-red-200 bg-red-50 text-red-600 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
            : "border-line bg-surface text-muted"
        }`}
      >
        <Icon name={props.icon} class="size-6" />
      </span>
      <div class="flex max-w-md flex-col gap-1.5">
        <Show when={props.eyebrow}>
          <p class="font-mono text-xs font-medium tracking-wide text-muted">{props.eyebrow}</p>
        </Show>
        <h1 class="text-[22px] font-semibold tracking-tight">{props.title}</h1>
        <p class="text-sm text-pretty text-muted">{props.description}</p>
      </div>
      <Link
        to="/projects"
        class="inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-surface px-3.5 text-sm font-medium shadow-xs transition-colors hover:bg-canvas"
      >
        <Icon name="layoutGrid" class="size-4 text-muted" />
        {t("notFound.backToProjects")}
      </Link>
    </div>
  );
}

export function NotFound() {
  return (
    <StatusScreen
      icon="search"
      eyebrow="404"
      title={t("notFound.pageNotFound")}
      description={t("notFound.thePageYoureLookingForDoesnt")}
    />
  );
}
