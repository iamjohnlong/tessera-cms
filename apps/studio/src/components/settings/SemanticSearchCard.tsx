import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import {
  Badge,
  Button,
  Card,
  CheckboxControl,
  EmptyState,
  Icon,
  RelativeTime,
  SwitchField,
  tableClasses,
} from "@tessera/ui";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, Errored, For, Loading, Match, Show, Switch } from "solid-js";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { DetailRow, Mono, RowsSkeleton } from "./parts";

/**
 * Semantic search (AI-06, docs/SEMANTIC-SEARCH.md): the embedding provider, which models are
 * indexed, how far the index is, and a "Reindex". Without a provider it shows how to set one up.
 */
export function SemanticSearchCard() {
  const workspace = useWorkspace();
  const overview = useQuery(() =>
    convexQuery(api.semantic.overview, { environmentId: workspace().environment._id }),
  );
  return (
    // A failing read shows here instead of taking down the whole Settings page.
    <Errored
      fallback={(error) => (
        <Card title="Semantic search" description={DESCRIPTION}>
          <p role="alert" class="text-[0.8125rem] text-muted">
            Couldn't load semantic search: {toAppError(error()).message}
          </p>
        </Card>
      )}
    >
      <Loading fallback={<RowsSkeleton rows={4} />}>
        <Show when={overview.data}>
          {(data) => (
            <Show when={data().configured} fallback={<SetupHint reason={data().reason ?? ""} />}>
              <SemanticSettings data={data()} environmentId={workspace().environment._id} />
            </Show>
          )}
        </Show>
      </Loading>
    </Errored>
  );
}

const DESCRIPTION =
  "Find entries by meaning, not just words: the _similar API filter, related entries, ⌘K's Semantic mode, suggested references and the Copilot's content answers.";

/** What to do when no embedding provider is set up on the deployment. */
function SetupHint(props: { reason: string }) {
  return (
    <Card title="Semantic search" description={DESCRIPTION}>
      <div class="flex flex-col gap-4">
        <div class="flex items-start gap-3 rounded-lg border border-line bg-canvas/60 px-4 py-3.5">
          <span class="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md border border-line bg-surface text-muted shadow-xs">
            <Icon name="sparkles" class="size-3.5" />
          </span>
          <div class="flex min-w-0 flex-col gap-1">
            <p class="text-sm font-medium">Needs an embedding provider</p>
            <p class="text-[0.8125rem] text-muted">{props.reason}</p>
          </div>
        </div>
        <div class="flex flex-col gap-2">
          <p class="text-[0.8125rem] text-muted">
            Set the provider and its key on the Convex deployment, then turn semantic search on
            here. OpenAI and Voyage AI work out of the box; any OpenAI-compatible server (such as
            Ollama) works with <Mono>TESSERA_EMBEDDINGS_BASE_URL</Mono>.
          </p>
          <pre class="rounded-lg whitespace-pre-wrap break-all border border-line bg-canvas px-3.5 py-3 font-mono text-xs leading-5 text-ink">
            {`npx convex env set TESSERA_EMBEDDINGS_PROVIDER openai
npx convex env set OPENAI_API_KEY sk-…`}
          </pre>
          <p class="text-xs text-muted">
            Providers, models, costs and limits: <Mono>docs/SEMANTIC-SEARCH.md</Mono>.
          </p>
        </div>
      </div>
    </Card>
  );
}

/** Settings → Search's semantic card, as `semantic.overview` returns it. */
interface Overview {
  providerLabel?: string;
  model?: string;
  dimension?: number;
  enabled: boolean;
  selection: string[] | null;
  models: {
    id: string;
    apiId: string;
    displayName: string;
    selected: boolean;
    entries: number;
    indexedEntries: number;
    documents: number;
  }[];
  documents: number;
  capped: boolean;
  behind: number;
  syncing: boolean;
  lastSyncAt: number | null;
  lastError: string | null;
  backfill: {
    status: "running" | "done" | "failed";
    force: boolean;
    processed: number;
    total: number;
    startedAt: number;
    finishedAt?: number;
    error?: string;
  } | null;
}

function SemanticSettings(props: { data: Overview; environmentId: Id<"environments"> }) {
  const workspace = useWorkspace();
  const update = useConvexMutation(api.semantic.updateSettings);
  const reindex = useConvexMutation(api.semantic.reindex);
  const [busy, setBusy] = createSignal(false);
  const canWrite = () => workspace().permissions.includes("settings:write");

  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await action();
      toast(done);
    } catch (error) {
      toast("Couldn't change semantic search", { description: toAppError(error).message });
    } finally {
      setBusy(false);
    }
  };
  const save = (enabled: boolean, modelIds: string[] | null, done: string) =>
    run(() => update({ environmentId: props.environmentId, enabled, modelIds }), done);
  /** Checking or unchecking a model; every model checked means "all", new ones included. */
  const toggleModel = (modelId: string, checked: boolean) => {
    const chosen = props.data.models
      .filter((model) => (model.id === modelId ? checked : model.selected))
      .map((model) => model.id);
    const all = chosen.length === props.data.models.length;
    void save(props.data.enabled, all ? null : chosen, "Saved the indexed models");
  };
  const backfill = () => props.data.backfill;
  const percent = () => {
    const current = backfill();
    if (!current || current.total === 0) return 100;
    return Math.min(100, Math.round((current.processed / current.total) * 100));
  };

  return (
    <Card
      title="Semantic search"
      description={DESCRIPTION}
      actions={
        <Show when={canWrite() && props.data.enabled}>
          <Button
            size="sm"
            disabled={busy() || backfill()?.status === "running"}
            onClick={() =>
              void run(
                () => reindex({ environmentId: props.environmentId }),
                "Reindexing every entry",
              )
            }
          >
            <Icon name="history" class="size-3.5" />
            Reindex
          </Button>
        </Show>
      }
      flush
    >
      <div class="flex flex-col divide-y divide-line">
        <div class="px-5 py-4">
          <SwitchField
            label="Index content for semantic search"
            description="Entries' searchable fields are embedded per stage and locale as they change. Embedding calls count toward the project's AI usage."
            disabled={!canWrite() || busy()}
            checked={props.data.enabled}
            onCheckedChange={(enabled) =>
              void save(
                enabled,
                // Turning it on with no model chosen means every model, not nothing.
                enabled && props.data.selection?.length === 0 ? null : props.data.selection,
                enabled ? "Semantic search is on: indexing entries" : "Semantic search is off",
              )
            }
          />
        </div>
        <dl class="m-0 flex flex-col divide-y divide-line">
          <DetailRow label="Provider">
            <span class="truncate">{props.data.providerLabel}</span>
            <Mono>{props.data.model}</Mono>
            <Badge>{props.data.dimension} dimensions</Badge>
          </DetailRow>
          <DetailRow label="Index">
            <Switch>
              <Match when={!props.data.enabled}>
                <span class="text-muted">Off</span>
              </Match>
              <Match when={props.data.lastError}>
                {(message) => (
                  <span class="flex min-w-0 items-center gap-2">
                    <Badge tone="danger">Retrying</Badge>
                    <span class="truncate text-[0.8125rem] text-muted" title={message()}>
                      {message()}
                    </span>
                  </span>
                )}
              </Match>
              <Match when={props.data.behind > 0 || props.data.syncing}>
                <Badge tone="info">Syncing</Badge>
                <span class="text-[0.8125rem] text-muted">
                  {props.data.behind} {props.data.behind === 1 ? "change" : "changes"} to index
                </span>
              </Match>
              <Match when={true}>
                <Badge tone="success">Up to date</Badge>
                <Show when={props.data.lastSyncAt}>
                  {(time) => (
                    <span class="text-[0.8125rem] text-muted">
                      synced <RelativeTime time={time()} />
                    </span>
                  )}
                </Show>
              </Match>
            </Switch>
          </DetailRow>
          <DetailRow label="Indexed documents">
            <span class="tabular-nums">
              {props.data.documents.toLocaleString()}
              {props.data.capped ? "+" : ""}
            </span>
            <span class="text-xs text-muted">one per entry, stage and locale</span>
          </DetailRow>
          <Show when={backfill()}>
            {(current) => (
              <DetailRow label={current().force ? "Reindex" : "Backfill"}>
                <div class="flex min-w-0 flex-1 items-center gap-3">
                  <Switch>
                    <Match when={current().status === "running"}>
                      <div
                        class="h-1.5 w-40 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/10"
                        role="progressbar"
                        aria-label="Backfill progress"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={percent()}
                      >
                        <div
                          class="h-full rounded-full bg-brand"
                          style={{ width: `${percent()}%` }}
                        />
                      </div>
                      <span class="text-[0.8125rem] text-muted tabular-nums">
                        {current().processed.toLocaleString()} of {current().total.toLocaleString()}{" "}
                        entries
                      </span>
                    </Match>
                    <Match when={current().status === "failed"}>
                      <Badge tone="danger">Stopped</Badge>
                      <span class="truncate text-[0.8125rem] text-muted" title={current().error}>
                        {current().error}
                      </span>
                    </Match>
                    <Match when={true}>
                      <Badge tone="success">Done</Badge>
                      <span class="text-[0.8125rem] text-muted">
                        {current().processed.toLocaleString()} entries
                        <Show when={current().finishedAt}>
                          {(time) => (
                            <>
                              {" "}
                              · <RelativeTime time={time()} />
                            </>
                          )}
                        </Show>
                      </span>
                    </Match>
                  </Switch>
                </div>
              </DetailRow>
            )}
          </Show>
        </dl>
        <Show
          when={props.data.models.length > 0}
          fallback={
            <EmptyState
              icon="search"
              title="No models with searchable fields"
              description="Mark text fields as searchable in the schema to index their models."
            />
          }
        >
          <table class={tableClasses.table} aria-label="Indexed models">
            <thead class={tableClasses.head}>
              <tr>
                <th class={`${tableClasses.headCell} w-10`}>
                  <span class="sr-only">Indexed</span>
                </th>
                <th class={tableClasses.headCell}>Model</th>
                <th class={`${tableClasses.headCell} text-right ${tableClasses.hideBelow.sm}`}>
                  Entries indexed
                </th>
                <th class={`${tableClasses.headCell} text-right ${tableClasses.hideBelow.md}`}>
                  Documents
                </th>
              </tr>
            </thead>
            <tbody>
              <For each={props.data.models}>
                {(model) => (
                  <tr class={tableClasses.row}>
                    <td class={tableClasses.cell}>
                      <CheckboxControl
                        label={`Index ${model.displayName}`}
                        checked={model.selected}
                        disabled={!canWrite() || busy() || !props.data.enabled}
                        onCheckedChange={(checked) => toggleModel(model.id, checked)}
                      />
                    </td>
                    <td class={tableClasses.cell}>
                      <span class="font-medium">{model.displayName}</span>{" "}
                      <span class="text-xs text-muted">{model.apiId}</span>
                    </td>
                    <td
                      class={`${tableClasses.cell} text-right text-muted tabular-nums ${tableClasses.hideBelow.sm}`}
                    >
                      <Show when={model.selected && props.data.enabled} fallback="—">
                        {model.indexedEntries.toLocaleString()} of {model.entries.toLocaleString()}
                      </Show>
                    </td>
                    <td
                      class={`${tableClasses.cell} text-right text-muted tabular-nums ${tableClasses.hideBelow.md}`}
                    >
                      {model.documents.toLocaleString()}
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>
      </div>
    </Card>
  );
}
