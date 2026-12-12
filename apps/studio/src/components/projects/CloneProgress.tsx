import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera-cms/convex-solid";
import { Badge, Card, Icon, RelativeTime } from "@tessera-cms/ui";
import { For, Show } from "solid-js";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api, type Id } from "~/lib/convex";

const PHASES: Record<string, string> = {
  get assets() {
    return t("cloneProgress.copyingAssets");
  },
  get entries() {
    return t("cloneProgress.copyingEntries");
  },
  get documents() {
    return t("cloneProgress.copyingContent");
  },
  get done() {
    return t("common.done");
  },
};

const STATUS: Record<string, { label: string; tone: "success" | "danger" | "neutral" }> = {
  running: {
    get label() {
      return t("cloneProgress.copying");
    },
    tone: "neutral",
  },
  done: {
    get label() {
      return t("common.done");
    },
    tone: "success",
  },
  failed: {
    get label() {
      return t("common.failed");
    },
    tone: "danger",
  },
};

/** How the clone that made `projectId` is going: overall, then per environment. */
export function CloneProgress(props: { projectId: Id<"projects">; compact?: boolean }) {
  const progress = useQuery(() =>
    convexQuery(api.projectClones.progress, { projectId: props.projectId }),
  );

  return (
    <Show when={progress.data}>
      {(data) => (
        <div class="flex flex-col gap-3" role="status" aria-live="polite">
          <div class="flex items-center justify-between gap-3 text-[0.8125rem]">
            <span class="text-muted">
              <Show
                when={data().status === "running"}
                fallback={t("cloneProgress.clonedFrom", {
                  sourceName: data().sourceName ?? t("cloneProgress.aDeletedProject"),
                })}
              >
                {t("cloneProgress.cloning", {
                  sourceName: data().sourceName ?? t("cloneProgress.aDeletedProject"),
                  value: data().includeContent ? t("cloneProgress.withItsContent") : "",
                })}
              </Show>
            </span>
            <span class="font-medium tabular-nums">{Math.round(data().fraction * 100)}%</span>
          </div>
          <div
            class="h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/8"
            role="progressbar"
            aria-label={t("cloneProgress.cloneProgress")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(data().fraction * 100)}
          >
            <div
              class={`h-full rounded-full transition-[width] duration-500 ${data().status === "failed" ? "bg-red-500" : "bg-brand"}`}
              style={{ width: `${Math.max(4, Math.round(data().fraction * 100))}%` }}
            />
          </div>
          <Show when={!props.compact}>
            <ul class="m-0 flex list-none flex-col gap-2 p-0" aria-label={t("common.environments")}>
              <For each={data().environments}>
                {(environment) => (
                  <li class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8125rem]">
                    <Icon name="gitBranch" class="size-3.5 text-muted" />
                    <span class="font-medium">{environment.displayName}</span>
                    <Badge tone={STATUS[environment.status]?.tone ?? "neutral"}>
                      {environment.status === "running"
                        ? (PHASES[environment.phase] ?? environment.phase)
                        : (STATUS[environment.status]?.label ?? environment.status)}
                    </Badge>
                    <span class="text-xs text-muted tabular-nums">
                      {t("cloneProgress.entriesDocumentsAssets", {
                        entries: environment.copied.entries,
                        documents: environment.copied.documents,
                        assets: environment.copied.assets,
                      })}
                    </span>
                    <Show when={environment.error}>
                      {(error) => (
                        <span class="w-full text-xs text-red-600 dark:text-red-400">{error()}</span>
                      )}
                    </Show>
                  </li>
                )}
              </For>
            </ul>
          </Show>
          <span class="text-xs text-muted">
            <Trans
              message="cloneProgress.started"
              values={{ relativeTime: <RelativeTime time={data().startedAt} /> }}
            />
          </span>
        </div>
      )}
    </Show>
  );
}

/** Settings → General: the clone's progress, while this project is still being copied. */
export function CloneStatusCard(props: { projectId: Id<"projects"> }) {
  const progress = useQuery(() =>
    convexQuery(api.projectClones.progress, { projectId: props.projectId }),
  );
  return (
    <Show when={progress.data && progress.data.status !== "done"}>
      <Card
        title={t("cloneProgress.projectClone")}
        description={t("cloneProgress.contentKeepsArrivingInTheBackground")}
      >
        <CloneProgress projectId={props.projectId} />
      </Card>
    </Show>
  );
}
