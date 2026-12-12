import { useQuery } from "@tanstack/solid-query";
import { createFileRoute, Link } from "@tanstack/solid-router";
import { convexQuery } from "@tessera-cms/convex-solid";
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  Icon,
  Page,
  PageHeader,
  RelativeTime,
  TableSkeleton,
  tableClasses,
} from "@tessera-cms/ui";
import { createSignal, For, Loading, Show } from "solid-js";
import { RunAgentDialog } from "~/components/agents/RunAgentDialog";
import { formatTokens, RunStatusBadge, TRIGGER_LABELS } from "~/components/agents/shared";
import { t } from "~/i18n";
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
        title={t("common.suggestions")}
        description={t("suggestions.whatAiAgentsProposeForYour")}
        meta={
          <Loading fallback={null}>
            <Show when={waiting() > 0}>
              <span class="text-[0.8125rem] text-muted">
                {t("suggestions.waitingForReview", { waiting: waiting() })}
              </span>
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
                {t("suggestions.agents")}
              </Button>
            </Show>
            <Show when={canRun()}>
              <Button variant="solid" onClick={() => setRunning(true)}>
                <Icon name="sparkles" />
                {t("suggestions.runAgent")}
              </Button>
            </Show>
          </>
        }
      />
      <Card flush>
        <Loading
          fallback={
            <TableSkeleton
              rowClass="h-14"
              columns={[
                { label: t("suggestions.run") },
                { label: t("common.status"), bar: "h-5 w-20 rounded-md" },
                { label: t("suggestions.toReview"), class: "text-end", bar: "ms-auto h-3.5 w-6" },
                { label: t("suggestions.startedBy"), hide: "md", bar: "h-3.5 w-24" },
                {
                  label: t("common.tokens"),
                  hide: "lg",
                  class: "text-end",
                  bar: "ms-auto h-3.5 w-12",
                },
                { label: t("common.started"), hide: "md", bar: "h-3.5 w-20" },
              ]}
            />
          }
        >
          <Show
            when={runs.data.length > 0}
            fallback={
              <EmptyState
                icon="sparkles"
                title={t("suggestions.noAgentRunsYet")}
                description={t("suggestions.runAnAgentOnEntriesFrom")}
                action={
                  <Show when={canRun()}>
                    <Button size="sm" onClick={() => setRunning(true)}>
                      <Icon name="sparkles" />
                      {t("suggestions.runAgent")}
                    </Button>
                  </Show>
                }
              />
            }
          >
            <div class={tableClasses.scroller}>
              <table class={tableClasses.table} aria-label={t("suggestions.agentRuns")}>
                <thead class={tableClasses.head}>
                  <tr>
                    <th class={tableClasses.headCell}>{t("suggestions.run")}</th>
                    <th class={tableClasses.headCell}>{t("common.status")}</th>
                    <th class={`${tableClasses.headCell} text-end`}>{t("suggestions.toReview")}</th>
                    <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>
                      {t("suggestions.startedBy")}
                    </th>
                    <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.lg} text-end`}>
                      {t("common.tokens")}
                    </th>
                    <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>
                      {t("common.started")}
                    </th>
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
                              {run.startedByName ?? t("common.unknownUser")} ·{" "}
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
                        <td class={`${tableClasses.cell} text-end whitespace-nowrap tabular-nums`}>
                          <Show when={run.pending > 0} fallback={<span class="text-muted">—</span>}>
                            <span class="font-medium">{run.pending}</span>
                          </Show>
                        </td>
                        <td class={`${tableClasses.cell} ${tableClasses.hideBelow.md}`}>
                          <span class="flex items-center gap-2 text-[0.8125rem] whitespace-nowrap">
                            <Avatar name={run.startedByName ?? "?"} size="xs" />
                            {run.startedByName ?? t("common.unknownUser")}
                          </span>
                        </td>
                        <td
                          class={`${tableClasses.cell} ${tableClasses.hideBelow.lg} text-end text-xs text-muted tabular-nums`}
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
