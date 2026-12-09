import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera/convex-solid";
import { Badge, Card, Icon, RelativeTime } from "@tessera/ui";
import { For, Show } from "solid-js";
import { api, type Id } from "~/lib/convex";

const PHASES: Record<string, string> = {
  assets: "Copying assets",
  entries: "Copying entries",
  documents: "Copying content",
  done: "Done",
};

const STATUS: Record<string, { label: string; tone: "success" | "danger" | "neutral" }> = {
  running: { label: "Copying", tone: "neutral" },
  done: { label: "Done", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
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
                fallback={`Cloned from ${data().sourceName ?? "a deleted project"}`}
              >
                Cloning {data().sourceName ?? "a deleted project"}
                {data().includeContent ? " with its content" : ""}…
              </Show>
            </span>
            <span class="font-medium tabular-nums">{Math.round(data().fraction * 100)}%</span>
          </div>
          <div
            class="h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/8"
            role="progressbar"
            aria-label="Clone progress"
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
            <ul class="m-0 flex list-none flex-col gap-2 p-0" aria-label="Environments">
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
                      {environment.copied.entries} entries · {environment.copied.documents}{" "}
                      documents · {environment.copied.assets} assets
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
            Started <RelativeTime time={data().startedAt} />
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
        title="Project clone"
        description="Content keeps arriving in the background; you can work meanwhile."
      >
        <CloneProgress projectId={props.projectId} />
      </Card>
    </Show>
  );
}
