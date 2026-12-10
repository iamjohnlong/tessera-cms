import { useQuery } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { convexQuery } from "@tessera/convex-solid";
import { Card, EmptyState, RelativeTime } from "@tessera/ui";
import { For, Loading, Show } from "solid-js";
import { api } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";
import { StepPill, useWorkflows } from "./workflowParts";

/**
 * The dashboard's "Waiting for you" (WF-01): entries in a workflow step whose next step the
 * person may move them into. Only shown where the environment has workflows.
 */
export function WaitingCard() {
  const workflows = useWorkflows();
  return (
    <Show when={(workflows()?.length ?? 0) > 0}>
      <Loading fallback={null}>
        <WaitingList />
      </Loading>
    </Show>
  );
}

function WaitingList() {
  const workspace = useWorkspace();
  const waiting = useQuery(() =>
    convexQuery(api.workflows.waiting, { environmentId: workspace().environment._id }),
  );
  return (
    <Card title="Waiting for you" description="Entries in a workflow step you can move on." flush>
      <ul class="m-0 list-none divide-y divide-line p-0">
        <For
          each={waiting.data}
          fallback={
            <li>
              <EmptyState
                icon="inbox"
                title="Nothing waiting"
                description="Entries others move into a step you act on show up here."
              />
            </li>
          }
        >
          {(item) => (
            <li class="group/row relative flex items-center gap-3 px-5 py-3 transition-colors hover:bg-canvas/70">
              <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                <Link
                  to="/projects/$slug/content/$modelApiId/$entryId"
                  params={{
                    slug: workspace().project.slug,
                    modelApiId: item.entry.modelApiId,
                    entryId: item.entry.id,
                  }}
                  search={{
                    env: workspace().environment.apiId,
                    ...(item.locale ? { locale: item.locale } : {}),
                  }}
                  class={`truncate rounded-sm text-sm font-medium after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-brand focus-visible:after:ring-inset ${item.entry.title ? "" : "text-muted italic"}`}
                >
                  {item.entry.title ?? "Untitled"}
                </Link>
                <span class="truncate text-xs text-muted">
                  {item.entry.modelName} · Move on to {item.next}
                </span>
              </div>
              <StepPill
                name={
                  item.locale ? `${item.step.name} · ${item.locale.toUpperCase()}` : item.step.name
                }
                color={item.step.color}
              />
              <RelativeTime
                time={item.since}
                class="hidden w-20 shrink-0 text-right text-xs text-muted sm:block"
              />
            </li>
          )}
        </For>
      </ul>
    </Card>
  );
}
