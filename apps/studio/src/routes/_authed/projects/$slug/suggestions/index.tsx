import { useQuery } from "@tanstack/solid-query";
import { createFileRoute, Link } from "@tanstack/solid-router";
import { convexQuery } from "@tessera/convex-solid";
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  Icon,
  Page,
  PageHeader,
  RelativeTime,
  Skeleton,
  tableClasses,
} from "@tessera/ui";
import { createSignal, For, Loading, Show } from "solid-js";
import { RunAgentDialog } from "~/components/agents/RunAgentDialog";
import { formatTokens, RunStatusBadge, TRIGGER_LABELS } from "~/components/agents/shared";
import { api } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";

export const Route = createFileRoute("/_authed/projects/$slug/suggestions/")({
  ssr: false,
  component: SuggestionsPage,
});

/** The suggestions inbox (AI-03): every agent run of the environment and what waits for review. */
function SuggestionsPage() {
  const workspace = useWorkspace();
  const runs = useQuery(() =>
    convexQuery(api.agentRuns.list, { environmentId: workspace().environment._id }),
  );
  const [running, setRunning] = createSignal(false);
  const canRun = () => workspace().permissions.includes("content:update");
  const waiting = () => runs.data.reduce((sum, run) => sum + run.pending, 0);

  return (
    <Page width="wide">
      <PageHeader
        title="Suggestions"
        description="What AI agents propose for your content. Nothing changes until someone approves it, field by field."
        meta={
          <Loading fallback={null}>
            <Show when={waiting() > 0}>
              <span class="text-[0.8125rem] text-muted">{waiting()} waiting for review</span>
            </Show>
          </Loading>
        }
        actions={
          <>
            <Show when={workspace().permissions.includes("settings:read")}>
              <Button
                render={(attributes) => (
                  <Link
                    {...attributes}
                    to="/projects/$slug/settings"
                    params={{ slug: workspace().project.slug }}
                    search={{ env: workspace().environment.apiId, section: "ai-agents" }}
                  />
                )}
              >
                <Icon name="settings" />
                Agents
              </Button>
            </Show>
            <Show when={canRun()}>
              <Button variant="solid" onClick={() => setRunning(true)}>
                <Icon name="sparkles" />
                Run agent
              </Button>
            </Show>
          </>
        }
      />
      <Card flush>
        <Loading fallback={<Skeleton class="m-4 h-32" />}>
          <Show
            when={runs.data.length > 0}
            fallback={
              <EmptyState
                icon="sparkles"
                title="No agent runs yet"
                description="Run an agent on entries from here, the content list or an entry's ⋯ menu. Its suggestions wait here for review."
                action={
                  <Show when={canRun()}>
                    <Button size="sm" onClick={() => setRunning(true)}>
                      <Icon name="sparkles" />
                      Run agent
                    </Button>
                  </Show>
                }
              />
            }
          >
            <div class={tableClasses.scroller}>
              <table class={tableClasses.table} aria-label="Agent runs">
                <thead class={tableClasses.head}>
                  <tr>
                    <th class={tableClasses.headCell}>Run</th>
                    <th class={tableClasses.headCell}>Status</th>
                    <th class={`${tableClasses.headCell} text-right`}>To review</th>
                    <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>
                      Started by
                    </th>
                    <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.lg} text-right`}>
                      Tokens
                    </th>
                    <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>Started</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={runs.data}>
                    {(run) => (
                      <tr class={tableClasses.row}>
                        <td class={`${tableClasses.cell} w-full max-w-0`}>
                          <div class="flex min-w-0 flex-col">
                            <Link
                              to="/projects/$slug/suggestions/$runId"
                              params={{ slug: workspace().project.slug, runId: run._id }}
                              search={{ env: workspace().environment.apiId }}
                              class="truncate font-medium hover:text-brand"
                              title={run.agentName}
                            >
                              {run.agentName}
                            </Link>
                            <span
                              class="truncate text-xs text-muted"
                              title={`${TRIGGER_LABELS[run.trigger]} · ${run.scope}`}
                            >
                              {TRIGGER_LABELS[run.trigger]} · {run.scope}
                            </span>
                            <span class="text-xs text-muted @2xl/table:hidden">
                              {run.startedByName ?? "Unknown user"} ·{" "}
                              <RelativeTime time={run._creationTime} />
                            </span>
                          </div>
                        </td>
                        <td class={tableClasses.cell}>
                          <div class="flex items-center gap-2">
                            <RunStatusBadge status={run.status} />
                            <Show when={run.status === "running" || run.status === "queued"}>
                              <span class="text-xs text-muted tabular-nums">
                                {run.processed}/{run.total}
                              </span>
                            </Show>
                          </div>
                        </td>
                        <td
                          class={`${tableClasses.cell} text-right whitespace-nowrap tabular-nums`}
                        >
                          <Show when={run.pending > 0} fallback={<span class="text-muted">—</span>}>
                            <span class="font-medium">{run.pending}</span>
                          </Show>
                        </td>
                        <td class={`${tableClasses.cell} ${tableClasses.hideBelow.md}`}>
                          <span class="flex items-center gap-2 text-[0.8125rem] whitespace-nowrap">
                            <Avatar name={run.startedByName ?? "?"} size="xs" />
                            {run.startedByName ?? "Unknown user"}
                          </span>
                        </td>
                        <td
                          class={`${tableClasses.cell} ${tableClasses.hideBelow.lg} text-right text-xs text-muted tabular-nums`}
                        >
                          {run.usage.calls > 0
                            ? formatTokens(run.usage.inputTokens + run.usage.outputTokens)
                            : "—"}
                        </td>
                        <td
                          class={`${tableClasses.cell} ${tableClasses.hideBelow.md} text-[0.8125rem] whitespace-nowrap text-muted`}
                        >
                          <RelativeTime time={run._creationTime} />
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </div>
          </Show>
        </Loading>
      </Card>
      <RunAgentDialog open={running()} onOpenChange={setRunning} entryIds={[]} />
    </Page>
  );
}
