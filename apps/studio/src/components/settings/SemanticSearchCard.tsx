import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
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
} from "@tessera-cms/ui";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, Errored, For, Loading, Match, Show, Switch } from "solid-js";
import { locale, t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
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
        <Card title={t("semanticSearchCard.semanticSearch")} description={description()}>
          <p role="alert" class="text-[0.8125rem] text-muted">
            {t("semanticSearchCard.couldntLoadSemanticSearch", {
              message: toAppError(error()).message,
            })}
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

const description = () => t("semanticSearchCard.description");

const SETUP_SNIPPET =
  "npx convex env set TESSERA_EMBEDDINGS_PROVIDER openai\nnpx convex env set OPENAI_API_KEY sk-…";

/** What to do when no embedding provider is set up on the deployment. */
function SetupHint(props: { reason: string }) {
  return (
    <Card title={t("semanticSearchCard.semanticSearch")} description={description()}>
      <div class="flex flex-col gap-4">
        <div class="flex items-start gap-3 rounded-lg border border-line bg-canvas/60 px-4 py-3.5">
          <span class="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md border border-line bg-surface text-muted shadow-xs">
            <Icon name="sparkles" class="size-3.5" />
          </span>
          <div class="flex min-w-0 flex-col gap-1">
            <p class="text-sm font-medium">{t("semanticSearchCard.needsAnEmbeddingProvider")}</p>
            <p class="text-[0.8125rem] text-muted">{props.reason}</p>
          </div>
        </div>
        <div class="flex flex-col gap-2">
          <p class="text-[0.8125rem] text-muted">
            <Trans
              message="semanticSearchCard.setTheProviderAndItsKey"
              tags={{ mono: (children) => <Mono>{children}</Mono> }}
            />
          </p>
          <pre class="rounded-lg whitespace-pre-wrap break-all border border-line bg-canvas px-3.5 py-3 font-mono text-xs leading-5 text-ink">
            {SETUP_SNIPPET}
          </pre>
          <p class="text-xs text-muted">
            <Trans
              message="semanticSearchCard.providersModelsCostsAndLimitsDocs"
              tags={{ mono: (children) => <Mono>{children}</Mono> }}
            />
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
      toast(t("semanticSearchCard.couldntChangeSemanticSearch"), {
        description: toAppError(error).message,
      });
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
    void save(
      props.data.enabled,
      all ? null : chosen,
      t("semanticSearchCard.savedTheIndexedModels"),
    );
  };
  const backfill = () => props.data.backfill;
  const percent = () => {
    const current = backfill();
    if (!current || current.total === 0) return 100;
    return Math.min(100, Math.round((current.processed / current.total) * 100));
  };

  return (
    <Card
      title={t("semanticSearchCard.semanticSearch")}
      description={description()}
      actions={
        <Show when={canWrite() && props.data.enabled}>
          <Button
            size="sm"
            disabled={busy() || backfill()?.status === "running"}
            onClick={() =>
              void run(
                () => reindex({ environmentId: props.environmentId }),
                t("semanticSearchCard.reindexingEveryEntry"),
              )
            }
          >
            <Icon name="history" class="size-3.5" />
            {t("semanticSearchCard.reindex")}
          </Button>
        </Show>
      }
      flush
    >
      <div class="flex flex-col divide-y divide-line">
        <div class="px-5 py-4">
          <SwitchField
            label={t("semanticSearchCard.indexContentForSemanticSearch")}
            description={t("semanticSearchCard.entriesSearchableFieldsAreEmbeddedPer")}
            disabled={!canWrite() || busy()}
            checked={props.data.enabled}
            onCheckedChange={(enabled) =>
              void save(
                enabled,
                // Turning it on with no model chosen means every model, not nothing.
                enabled && props.data.selection?.length === 0 ? null : props.data.selection,
                enabled
                  ? t("semanticSearchCard.semanticSearchIsOnIndexingEntries")
                  : t("semanticSearchCard.semanticSearchIsOff"),
              )
            }
          />
        </div>
        <dl class="m-0 flex flex-col divide-y divide-line">
          <DetailRow label={t("semanticSearchCard.provider")}>
            <span class="truncate">{props.data.providerLabel}</span>
            <Mono>{props.data.model}</Mono>
            <Badge>{t("semanticSearchCard.dimensions", { dimension: props.data.dimension })}</Badge>
          </DetailRow>
          <DetailRow label={t("semanticSearchCard.index")}>
            <Switch>
              <Match when={!props.data.enabled}>
                <span class="text-muted">{t("common.off")}</span>
              </Match>
              <Match when={props.data.lastError}>
                {(message) => (
                  <span class="flex min-w-0 items-center gap-2">
                    <Badge tone="danger">{t("common.retrying")}</Badge>
                    <span class="truncate text-[0.8125rem] text-muted" title={message()}>
                      {message()}
                    </span>
                  </span>
                )}
              </Match>
              <Match when={props.data.behind > 0 || props.data.syncing}>
                <Badge tone="info">{t("semanticSearchCard.syncing")}</Badge>
                <span class="text-[0.8125rem] text-muted">
                  {t("semanticSearchCard.toIndex", { behind: props.data.behind })}
                </span>
              </Match>
              <Match when={true}>
                <Badge tone="success">{t("semanticSearchCard.upToDate")}</Badge>
                <Show when={props.data.lastSyncAt}>
                  {(time) => (
                    <span class="text-[0.8125rem] text-muted">
                      <Trans
                        message="semanticSearchCard.synced"
                        values={{ relativeTime: <RelativeTime time={time()} /> }}
                      />
                    </span>
                  )}
                </Show>
              </Match>
            </Switch>
          </DetailRow>
          <DetailRow label={t("semanticSearchCard.indexedDocuments")}>
            <span class="tabular-nums">
              {props.data.documents.toLocaleString(locale())}
              {props.data.capped ? "+" : ""}
            </span>
            <span class="text-xs text-muted">
              {t("semanticSearchCard.onePerEntryStageAndLocale")}
            </span>
          </DetailRow>
          <Show when={backfill()}>
            {(current) => (
              <DetailRow
                label={
                  current().force
                    ? t("semanticSearchCard.reindex")
                    : t("semanticSearchCard.backfill")
                }
              >
                <div class="flex min-w-0 flex-1 items-center gap-3">
                  <Switch>
                    <Match when={current().status === "running"}>
                      <div
                        class="h-1.5 w-40 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/10"
                        role="progressbar"
                        aria-label={t("semanticSearchCard.backfillProgress")}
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
                        {t("semanticSearchCard.ofEntries", {
                          processed: current().processed.toLocaleString(locale()),
                          total: current().total.toLocaleString(locale()),
                        })}
                      </span>
                    </Match>
                    <Match when={current().status === "failed"}>
                      <Badge tone="danger">{t("semanticSearchCard.stopped")}</Badge>
                      <span class="truncate text-[0.8125rem] text-muted" title={current().error}>
                        {current().error}
                      </span>
                    </Match>
                    <Match when={true}>
                      <Badge tone="success">{t("common.done")}</Badge>
                      <span class="text-[0.8125rem] text-muted">
                        {t("semanticSearchCard.entries", {
                          processed: current().processed.toLocaleString(locale()),
                        })}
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
              title={t("semanticSearchCard.noModelsWithSearchableFields")}
              description={t("semanticSearchCard.markTextFieldsAsSearchableIn")}
            />
          }
        >
          <table class={tableClasses.table} aria-label={t("semanticSearchCard.indexedModels")}>
            <thead class={tableClasses.head}>
              <tr>
                <th class={`${tableClasses.headCell} w-10`}>
                  <span class="sr-only">{t("semanticSearchCard.indexed")}</span>
                </th>
                <th class={tableClasses.headCell}>{t("common.model")}</th>
                <th class={`${tableClasses.headCell} text-end ${tableClasses.hideBelow.sm}`}>
                  {t("semanticSearchCard.entriesIndexed")}
                </th>
                <th class={`${tableClasses.headCell} text-end ${tableClasses.hideBelow.md}`}>
                  {t("common.documents")}
                </th>
              </tr>
            </thead>
            <tbody>
              <For each={props.data.models}>
                {(model) => (
                  <tr class={tableClasses.row}>
                    <td class={tableClasses.cell}>
                      <CheckboxControl
                        label={t("semanticSearchCard.index2", { displayName: model.displayName })}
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
                      class={`${tableClasses.cell} text-end text-muted tabular-nums ${tableClasses.hideBelow.sm}`}
                    >
                      <Show when={model.selected && props.data.enabled} fallback="—">
                        {t("semanticSearchCard.of", {
                          indexedEntries: model.indexedEntries.toLocaleString(locale()),
                          entries: model.entries.toLocaleString(locale()),
                        })}
                      </Show>
                    </td>
                    <td
                      class={`${tableClasses.cell} text-end text-muted tabular-nums ${tableClasses.hideBelow.md}`}
                    >
                      {model.documents.toLocaleString(locale())}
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
