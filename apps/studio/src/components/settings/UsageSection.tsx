import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvex } from "@tessera-cms/convex-solid";
import { Button, Card, Icon, type IconName, Skeleton } from "@tessera-cms/ui";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { BarChart, type ChartSeries, LineChart } from "~/components/usage/Charts";
import { locale, t } from "~/i18n";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { SettingsSection } from "./parts";

/** `1234` → `1.2K`. */
const compact = (value: number) =>
  new Intl.NumberFormat(locale(), { notation: "compact", maximumFractionDigits: 1 }).format(value);

/** `1536` → `1.5 KB`. */
function bytes(value: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let amount = value;
  let unit = 0;
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024;
    unit++;
  }
  return `${amount >= 10 || unit === 0 ? Math.round(amount) : amount.toFixed(1)} ${units[unit]}`;
}

const KIND_LABELS: Record<string, string> = {
  graphql: "GraphQL",
  rest: "REST",
  mcp: "MCP",
  get live() {
    return t("usageSection.liveSdk");
  },
  get management() {
    return t("usageSection.managementApi");
  },
};

/** Feature keys of AI usage, in the Studio's words; `agent:<key>` reads as the agent's key. */
const FEATURE_LABELS: Record<string, string> = {
  get assist() {
    return t("usageSection.aiAssist");
  },
  get altText() {
    return t("common.altText");
  },
  get translate() {
    return t("usageSection.translation");
  },
  get copilot() {
    return t("usageSection.copilot");
  },
  get brandKit() {
    return t("usageSection.brandCheck");
  },
  get suggestTags() {
    return t("usageSection.tagSuggestions");
  },
  get assetTags() {
    return t("usageSection.assetTags");
  },
  get focalPoint() {
    return t("usageSection.focalPoints");
  },
  get embeddings() {
    return t("usageSection.embeddings");
  },
};
const featureLabel = (feature: string) =>
  FEATURE_LABELS[feature] ??
  (feature.startsWith("agent:")
    ? t("usageSection.agent", { feature: feature.slice("agent:".length) })
    : feature);

const RANGES = [
  {
    days: 7,
    get label() {
      return t("usageSection.text7Days");
    },
  },
  {
    days: 30,
    get label() {
      return t("usageSection.text30Days");
    },
  },
  {
    days: 90,
    get label() {
      return t("usageSection.text90Days");
    },
  },
] as const;

/** OPS-03 and AI-08: API requests, AI tokens, bandwidth and storage per day, and a CSV export. */
export function UsageSection() {
  const workspace = useWorkspace();
  const convex = useConvex();
  const [days, setDays] = createSignal(30);
  const [exporting, setExporting] = createSignal(false);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const csv = await convex.query(api.usage.exportCsv, {
        projectId: workspace().project._id,
        days: days(),
      });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      link.download = `${workspace().project.slug}-usage-${days()}d.csv`;
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (error) {
      toast(t("usageSection.couldntExportUsage"), { description: toAppError(error).message });
    } finally {
      setExporting(false);
    }
  };

  return (
    <SettingsSection
      id="usage"
      title={t("usageSection.usage")}
      description={t("usageSection.contentApiRequestsAiTokensAsset")}
      actions={
        <>
          <SegmentedControl<string>
            aria-label={t("usageSection.period")}
            value={String(days())}
            onValueChange={(value) => value && setDays(Number(value))}
            class="text-[0.8125rem]"
          >
            <SegmentedControlIndicator />
            <For each={RANGES}>
              {(range) => (
                <SegmentedControlItem value={String(range.days)}>
                  {range.label}
                </SegmentedControlItem>
              )}
            </For>
          </SegmentedControl>
          <Button disabled={exporting()} onClick={() => void exportCsv()}>
            <Icon name="arrowDown" class="size-4" />
            {t("usageSection.exportCsv")}
          </Button>
        </>
      }
    >
      <Loading fallback={<UsageSkeleton />}>
        <UsageCharts days={days()} />
      </Loading>
      <p class="text-xs leading-5 text-muted">{t("usageSection.apiRequestsAreCountedAsTheyre")}</p>
    </SettingsSection>
  );
}

function UsageSkeleton() {
  return (
    <div class="flex flex-col gap-5">
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <For each={[0, 1, 2, 3]}>{() => <Skeleton class="h-[4.5rem] rounded-xl" />}</For>
      </div>
      <Skeleton class="h-72 rounded-xl" />
      <Skeleton class="h-72 rounded-xl" />
    </div>
  );
}

function Stat(props: { icon: IconName; label: string; value: string; hint: string }) {
  return (
    <div class="flex flex-col gap-1 rounded-xl border border-line bg-surface px-4 py-3 shadow-xs">
      <span class="flex items-center gap-1.5 text-xs text-muted">
        <Icon name={props.icon} class="size-3.5" />
        {props.label}
      </span>
      <span class="text-xl leading-7 font-semibold tracking-tight tabular-nums">{props.value}</span>
      <span class="truncate text-[11px] text-muted">{props.hint}</span>
    </div>
  );
}

/** A chart card whose view (`by`) toggles between two breakdowns. */
function SplitCard<View extends string>(props: {
  title: string;
  description: string;
  views: { value: View; label: string }[];
  view: View;
  onView: (view: View) => void;
  children: JSX.Element;
}) {
  return (
    <Card
      title={props.title}
      description={props.description}
      actions={
        <SegmentedControl<View>
          aria-label={t("usageSection.breakdown", { title: props.title })}
          value={props.view}
          onValueChange={(value) => value && props.onView(value)}
          class="text-xs"
        >
          <SegmentedControlIndicator />
          <For each={props.views}>
            {(view) => <SegmentedControlItem value={view.value}>{view.label}</SegmentedControlItem>}
          </For>
        </SegmentedControl>
      }
    >
      {props.children}
    </Card>
  );
}

function UsageCharts(props: { days: number }) {
  const workspace = useWorkspace();
  const usage = useQuery(() =>
    convexQuery(api.usage.overview, { projectId: workspace().project._id, days: props.days }),
  );
  const [apiView, setApiView] = createSignal<"kind" | "token">("kind");
  const [aiView, setAiView] = createSignal<"feature" | "user">("feature");
  const sum = (values: (number | null)[]) =>
    values.reduce<number>((total, value) => total + (value ?? 0), 0);

  return (
    <Show when={usage.data}>
      {(data) => {
        const apiSeries = (): ChartSeries[] =>
          apiView() === "kind"
            ? data()
                .api.kinds.filter((kind) => sum(kind.values) > 0)
                .map((kind) => ({
                  key: kind.kind,
                  label: KIND_LABELS[kind.kind] ?? kind.kind,
                  values: kind.values,
                }))
            : data().api.tokens.map((token) => ({
                key: token.key,
                label: token.label,
                values: token.values,
              }));
        const aiSeries = (): ChartSeries[] =>
          aiView() === "feature"
            ? data().ai.features.map((feature) => ({
                key: feature.key,
                label: featureLabel(feature.key),
                values: feature.values,
              }))
            : data().ai.users.map((user) => ({
                key: user.key,
                label: user.label,
                values: user.values,
              }));
        const apiTotal = () => sum(data().api.kinds.flatMap((kind) => kind.values));
        const served = () => sum(data().bandwidth.bytes) + sum(data().bandwidth.estimatedBytes);
        const latest = (values: (number | null)[]) =>
          values.findLast((value) => value !== null) ?? null;
        const storedBytes = () => latest(data().storage.assetBytes);
        const storageHint = () => {
          const assets = latest(data().storage.assets);
          const entries = latest(data().storage.entries);
          return assets === null || entries === null
            ? t("usageSection.snapshotTakenDaily")
            : t("usageSection.assetsEntries", {
                assets: compact(assets),
                entries: compact(entries),
              });
        };
        return (
          <div class="flex flex-col gap-5">
            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat
                icon="zap"
                label={t("usageSection.apiRequests")}
                value={compact(apiTotal())}
                hint={t("usageSection.callers", { count: data().api.tokens.length })}
              />
              <Stat
                icon="sparkles"
                label={t("usageSection.aiTokens")}
                value={compact(data().ai.inputTokens + data().ai.outputTokens)}
                hint={t("usageSection.calls", {
                  calls: compact(data().ai.calls),
                  value: data().ai.errors
                    ? t("usageSection.failed", { errors: data().ai.errors })
                    : "",
                })}
              />
              <Stat
                icon="arrowDown"
                label={t("usageSection.bandwidth")}
                value={bytes(served())}
                hint={t("usageSection.fileRequests", {
                  sum: compact(sum(data().bandwidth.requests)),
                })}
              />
              <Stat
                icon="database"
                label={t("usageSection.assetStorage")}
                value={storedBytes() === null ? "—" : bytes(storedBytes() ?? 0)}
                hint={storageHint()}
              />
            </div>

            <SplitCard
              title={t("usageSection.apiRequests")}
              description={t("usageSection.graphqlRestMcpAndLiveSdk")}
              views={[
                { value: "kind", label: t("usageSection.byApi") },
                { value: "token", label: t("usageSection.byToken") },
              ]}
              view={apiView()}
              onView={setApiView}
            >
              <Show
                when={apiSeries().length > 0}
                fallback={<ChartEmpty text={t("usageSection.noApiRequestsInThisPeriod")} />}
              >
                <BarChart
                  label={t("usageSection.apiRequestsPerDay")}
                  days={data().days}
                  series={apiSeries()}
                  format={compact}
                />
              </Show>
            </SplitCard>

            <SplitCard
              title={t("usageSection.aiTokens")}
              description={t("usageSection.inputAndOutputTokensOfEvery")}
              views={[
                { value: "feature", label: t("usageSection.byFeature") },
                { value: "user", label: t("usageSection.byPerson") },
              ]}
              view={aiView()}
              onView={setAiView}
            >
              <Show
                when={aiSeries().length > 0}
                fallback={<ChartEmpty text={t("usageSection.noAiCallsInThisPeriod")} />}
              >
                <BarChart
                  label={t("usageSection.aiTokensPerDay")}
                  days={data().days}
                  series={aiSeries()}
                  format={compact}
                />
              </Show>
            </SplitCard>

            <Card
              title={t("usageSection.bandwidth")}
              description={t("usageSection.assetFilesServedThroughTesserasAsset")}
            >
              <Show
                when={served() > 0}
                fallback={<ChartEmpty text={t("usageSection.noAssetFilesServedInThis")} />}
              >
                <BarChart
                  label={t("usageSection.assetBandwidthPerDay")}
                  days={data().days}
                  series={[
                    {
                      key: "exact",
                      label: t("usageSection.streamed"),
                      values: data().bandwidth.bytes,
                    },
                    {
                      key: "estimated",
                      label: t("usageSection.redirectedEstimated"),
                      values: data().bandwidth.estimatedBytes,
                    },
                  ]}
                  format={bytes}
                  binary
                />
              </Show>
            </Card>

            <div class="grid gap-5 *:min-w-0 lg:grid-cols-2">
              <Card
                title={t("usageSection.assetStorage")}
                description={t("usageSection.filesAndTheirKeptPreviousVersions")}
              >
                <Show
                  when={latest(data().storage.assetBytes) !== null}
                  fallback={<ChartEmpty text={t("usageSection.theFirstDailySnapshotHasntRun")} />}
                >
                  <LineChart
                    label={t("usageSection.assetStoragePerDay")}
                    days={data().days}
                    series={[
                      {
                        key: "assetBytes",
                        label: t("common.assets"),
                        values: data().storage.assetBytes,
                      },
                    ]}
                    format={bytes}
                    binary
                  />
                </Show>
              </Card>
              <Card
                title={t("common.content")}
                description={t("usageSection.entriesAndTheirStoredDocumentsPer")}
              >
                <Show
                  when={latest(data().storage.entries) !== null}
                  fallback={<ChartEmpty text={t("usageSection.theFirstDailySnapshotHasntRun")} />}
                >
                  <LineChart
                    label={t("usageSection.entriesAndDocumentsPerDay")}
                    days={data().days}
                    series={[
                      {
                        key: "documents",
                        label: t("common.documents"),
                        values: data().storage.documents,
                      },
                      {
                        key: "entries",
                        label: t("common.entries"),
                        values: data().storage.entries,
                      },
                    ]}
                    format={compact}
                  />
                </Show>
              </Card>
            </div>
          </div>
        );
      }}
    </Show>
  );
}

function ChartEmpty(props: { text: string }) {
  return (
    <p class="flex h-40 items-center justify-center rounded-lg border border-dashed border-line text-[0.8125rem] text-muted">
      {props.text}
    </p>
  );
}
