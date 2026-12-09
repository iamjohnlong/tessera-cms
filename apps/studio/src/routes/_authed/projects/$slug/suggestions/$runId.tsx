import { useQuery } from "@tanstack/solid-query";
import { createFileRoute, Link } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import {
  Button,
  Card,
  EmptyState,
  Icon,
  Page,
  PageHeader,
  RelativeTime,
  Skeleton,
} from "@tessera/ui";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm,
} from "@ui-sdk/solid/alert-dialog";
import { Menu, MenuContent, MenuItem, MenuItemIcon, MenuTrigger } from "@ui-sdk/solid/menu";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/solid/tabs";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { SuggestionReview } from "~/components/agents/SuggestionReview";
import {
  type AgentRun,
  formatTokens,
  RunStatusBadge,
  TRIGGER_LABELS,
} from "~/components/agents/shared";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

export const Route = createFileRoute("/_authed/projects/$slug/suggestions/$runId")({
  ssr: false,
  component: RunPage,
});

const TAB_CLASS =
  "-mb-px inline-flex items-center gap-1.5 border-0 border-b-2 border-transparent bg-transparent px-0.5 pb-2.5 text-[0.8125rem] font-medium text-muted transition-colors hover:text-ink aria-selected:border-brand aria-selected:text-ink";

/** One agent run: its progress, cost and errors, and the review of its suggestions. */
function RunPage() {
  const workspace = useWorkspace();
  const params = Route.useParams();
  const run = useQuery(() =>
    convexQuery(api.agentRuns.get, { runId: params().runId as Id<"agentRuns"> }),
  );
  return (
    <Loading
      fallback={
        <Page width="default">
          <Skeleton class="h-10 w-64" />
          <Skeleton class="h-64" />
        </Page>
      }
    >
      <Show
        when={run.data}
        fallback={
          <Page width="default">
            <Card>
              <EmptyState
                icon="search"
                title="Run not found"
                description="It may have been deleted."
                action={
                  <Button
                    size="sm"
                    render={(attributes) => (
                      <Link
                        {...attributes}
                        to="/projects/$slug/suggestions"
                        params={{ slug: workspace().project.slug }}
                        search={{ env: workspace().environment.apiId }}
                      />
                    )}
                  >
                    All suggestions
                  </Button>
                }
              />
            </Card>
          </Page>
        }
      >
        {(data) => <RunView run={data()} />}
      </Show>
    </Loading>
  );
}

function RunView(props: { run: AgentRun }) {
  const workspace = useWorkspace();
  const navigate = Route.useNavigate();
  const cancel = useConvexMutation(api.agentRuns.cancel);
  const remove = useConvexMutation(api.agentRuns.remove);
  const approveRun = useConvexMutation(api.agentSuggestions.approveRun);
  const confirmDelete = createConfirm<AgentRun>();
  const [tab, setTab] = createSignal<"pending" | "decided">("pending");
  const [busy, setBusy] = createSignal(false);
  const canDecide = () => workspace().permissions.includes("content:update");
  const active = () => props.run.status === "queued" || props.run.status === "running";
  const percent = () =>
    props.run.total > 0 ? Math.round((props.run.processed / props.run.total) * 100) : 0;

  const approveAll = async () => {
    setBusy(true);
    let approved = 0;
    let failed = 0;
    let message: string | undefined;
    try {
      // The server approves a batch per call; repeat while some remain.
      for (;;) {
        const result = await approveRun({ runId: props.run._id });
        approved += result.approved;
        failed += result.failed.length;
        message ??= result.failed[0]?.message;
        if (result.remaining === 0 || result.approved + result.failed.length === 0) break;
      }
      toast(
        `Approved ${approved} ${approved === 1 ? "change" : "changes"}${failed > 0 ? `, ${failed} not` : ""}`,
        message ? { description: message } : undefined,
      );
    } catch (caught) {
      toast("Couldn't approve", { description: toAppError(caught).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page width="default">
      <PageHeader
        eyebrow="Suggestions"
        title={props.run.agentName}
        description={`${TRIGGER_LABELS[props.run.trigger]} run on ${props.run.scope.charAt(0).toLowerCase()}${props.run.scope.slice(1)}, started by ${props.run.startedByName ?? "an unknown user"}.`}
        meta={<RunStatusBadge status={props.run.status} />}
        actions={
          <Show when={canDecide() && props.run.approvable > 0}>
            <Button variant="solid" disabled={busy()} onClick={() => void approveAll()}>
              <Icon name="check" />
              Approve {props.run.approvable} valid
            </Button>
          </Show>
        }
        trailing={
          <Show when={canDecide()}>
            <Menu>
              <MenuTrigger
                data-variant="ghost"
                data-icon-only=""
                aria-label="Run actions"
                title="Run actions"
              >
                <Icon name="ellipsis" />
              </MenuTrigger>
              <MenuContent align="end" class="min-w-44">
                <Show
                  when={active()}
                  fallback={
                    <MenuItem
                      class="text-red-600 dark:text-red-400"
                      data-agent-confirm="Deletes this run and its suggestions; approved changes stay in the entries"
                      onSelect={() =>
                        void confirmDelete(props.run).then(async (confirmed) => {
                          if (!confirmed) return;
                          try {
                            await remove({ runId: props.run._id });
                            toast("Run deleted");
                            void navigate({
                              to: "/projects/$slug/suggestions",
                              params: { slug: workspace().project.slug },
                              search: { env: workspace().environment.apiId },
                            });
                          } catch (caught) {
                            toast("Couldn't delete the run", {
                              description: toAppError(caught).message,
                            });
                          }
                        })
                      }
                    >
                      <MenuItemIcon>
                        <Icon name="trash" />
                      </MenuItemIcon>
                      Delete run
                    </MenuItem>
                  }
                >
                  <MenuItem
                    onSelect={() =>
                      void cancel({ runId: props.run._id }).catch((caught: unknown) =>
                        toast("Couldn't cancel", { description: toAppError(caught).message }),
                      )
                    }
                  >
                    <MenuItemIcon>
                      <Icon name="x" />
                    </MenuItemIcon>
                    Cancel run
                  </MenuItem>
                </Show>
              </MenuContent>
            </Menu>
          </Show>
        }
      />
      <Card>
        <dl class="m-0 grid grid-cols-2 gap-x-6 gap-y-4 text-[0.8125rem] sm:grid-cols-4">
          <div class="col-span-2 flex flex-col gap-1.5 sm:col-span-4">
            <dt class="flex items-center justify-between text-xs text-muted">
              <span>Progress</span>
              <span class="tabular-nums">
                {props.run.processed} of {props.run.total}{" "}
                {props.run.total === 1 ? "entry" : "entries"}
              </span>
            </dt>
            <dd class="m-0">
              <div
                role="progressbar"
                aria-label="Entries processed"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent()}
                class="h-1.5 overflow-hidden rounded-full bg-slate-200/70 dark:bg-white/10"
              >
                <div
                  class={`h-full rounded-full transition-all ${props.run.status === "failed" ? "bg-red-500" : "bg-brand"}`}
                  style={{ width: `${percent()}%` }}
                />
              </div>
            </dd>
          </div>
          <div class="flex flex-col gap-0.5">
            <dt class="text-xs text-muted">Suggestions</dt>
            <dd class="m-0 font-medium tabular-nums">{props.run.suggestions}</dd>
          </div>
          <div class="flex flex-col gap-0.5">
            <dt class="text-xs text-muted">Findings</dt>
            <dd class="m-0 font-medium tabular-nums">{props.run.findings}</dd>
          </div>
          <div class="flex flex-col gap-0.5">
            <dt class="text-xs text-muted">Cost</dt>
            <dd
              class="m-0 flex flex-col tabular-nums"
              title="Tokens in and out, metered against the AI budget"
            >
              <Show
                when={props.run.usage.calls > 0}
                fallback={<span class="text-muted">No AI calls</span>}
              >
                <span>
                  {formatTokens(props.run.usage.inputTokens)} in ·{" "}
                  {formatTokens(props.run.usage.outputTokens)} out
                </span>
                <span class="text-xs text-muted">
                  {props.run.usage.calls} AI {props.run.usage.calls === 1 ? "call" : "calls"}
                </span>
              </Show>
            </dd>
          </div>
          <div class="flex flex-col gap-0.5">
            <dt class="text-xs text-muted">{props.run.finishedAt ? "Finished" : "Started"}</dt>
            <dd class="m-0">
              <RelativeTime time={props.run.finishedAt ?? props.run._creationTime} />
            </dd>
          </div>
        </dl>
        <Show when={props.run.error}>
          <p
            role="alert"
            class="mt-4 mb-0 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[0.8125rem] text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
          >
            Stopped: {props.run.error}
          </p>
        </Show>
      </Card>
      <Show when={props.run.errors.length > 0}>
        <Card
          title="Errors"
          description={`${props.run.errors.length} ${props.run.errors.length === 1 ? "entry" : "entries"} couldn't be processed.`}
        >
          <ul class="m-0 flex list-none flex-col gap-1.5 p-0 text-[0.8125rem]">
            <For each={props.run.errors}>
              {(error) => (
                <li class="flex items-start gap-2">
                  <Icon name="x" class="mt-0.5 size-3.5 shrink-0 text-red-500" />
                  <span class="min-w-0 break-words">{error.message}</span>
                </li>
              )}
            </For>
          </ul>
        </Card>
      </Show>
      <Tabs<"pending" | "decided"> value={tab()} onValueChange={(value) => value && setTab(value)}>
        <TabsList aria-label="Suggestions" class="flex gap-5 border-b border-line">
          <TabsTab value="pending" class={TAB_CLASS}>
            To review
            <Show when={props.run.pending > 0}>
              <span class="rounded-md bg-brand-soft px-1.5 text-xs text-brand tabular-nums">
                {props.run.pending}
              </span>
            </Show>
          </TabsTab>
          <TabsTab value="decided" class={TAB_CLASS}>
            Decided
          </TabsTab>
        </TabsList>
        <TabsPanel value="pending" class="pt-5">
          <RunSuggestions
            runId={props.run._id}
            status="pending"
            active={active()}
            found={props.run.suggestions + props.run.findings}
          />
        </TabsPanel>
        <TabsPanel value="decided" class="pt-5">
          <Show when={tab() === "decided"}>
            <RunSuggestions
              runId={props.run._id}
              status="decided"
              active={false}
              found={props.run.suggestions + props.run.findings}
            />
          </Show>
        </TabsPanel>
      </Tabs>
      <AlertDialog controller={confirmDelete.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<AgentRun>>
          {(state) => (
            <div class="flex flex-col gap-4">
              <AlertDialogTitle class="text-lg font-semibold">
                Delete this {state.payload?.agentName} run?
              </AlertDialogTitle>
              <AlertDialogDescription class="text-sm text-muted">
                Its suggestions go, decided or not. Changes already approved stay in the entries,
                and the audit log keeps every decision.
              </AlertDialogDescription>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose data-variant="destructive" value="confirm">
                  Delete run
                </AlertDialogClose>
              </div>
            </div>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </Page>
  );
}

function RunSuggestions(props: {
  runId: Id<"agentRuns">;
  status: "pending" | "decided";
  active: boolean;
  /** How many suggestions and findings the run made. */
  found: number;
}) {
  const suggestions = useQuery(() =>
    convexQuery(api.agentSuggestions.forRun, { runId: props.runId, status: props.status }),
  );
  return (
    <Loading fallback={<Skeleton class="h-40" />}>
      <Show
        when={suggestions.data.items.length > 0}
        fallback={
          <Card>
            <EmptyState
              icon={props.status === "pending" ? "inbox" : "history"}
              title={
                props.status === "pending"
                  ? props.active
                    ? "Waiting for the agent…"
                    : props.found === 0
                      ? "Nothing to suggest"
                      : "Nothing left to review"
                  : "No decisions yet"
              }
              description={
                props.status === "pending"
                  ? props.active
                    ? "Suggestions appear here as each batch of entries finishes."
                    : props.found === 0
                      ? "The agent went through its entries and found nothing to change or report."
                      : "Every suggestion of this run has been approved or rejected."
                  : "Approved and rejected suggestions are listed here."
              }
            />
          </Card>
        }
      >
        <SuggestionReview suggestions={suggestions.data.items} showEntry />
        <Show when={suggestions.data.more}>
          <p class="m-0 text-xs text-muted">
            Showing the first {suggestions.data.items.length}; decide these to see more.
          </p>
        </Show>
      </Show>
    </Loading>
  );
}
