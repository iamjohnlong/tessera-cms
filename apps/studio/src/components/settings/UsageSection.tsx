import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvex } from "@tessera/convex-solid";
import { Button, Card, Icon, type IconName, Skeleton } from "@tessera/ui";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { BarChart, type ChartSeries, LineChart } from "~/components/usage/Charts";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { SettingsSection } from "./parts";

/** `1234` → `1.2K`. */
const compact = (value: number) =>
  new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(value);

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
  live: "Live SDK",
  management: "Management API",
};

/** Feature keys of AI usage, in the Studio's words; `agent:<key>` reads as the agent's key. */
const FEATURE_LABELS: Record<string, string> = {
  assist: "AI Assist",
  altText: "Alt text",
  translate: "Translation",
  copilot: "Copilot",
  brandKit: "Brand check",
  suggestTags: "Tag suggestions",
  assetTags: "Asset tags",
  focalPoint: "Focal points",
  embeddings: "Embeddings",
};
const featureLabel = (feature: string) =>
  FEATURE_LABELS[feature] ??
  (feature.startsWith("agent:") ? `Agent: ${feature.slice("agent:".length)}` : feature);

const RANGES = [
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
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
      toast("Couldn't export usage", { description: toAppError(error).message });
    } finally {
      setExporting(false);
    }
  };

  return (
    <SettingsSection
      id="usage"
      title="Usage"
      description="Content API requests, AI tokens, asset bandwidth and storage of this project, per day (UTC). Counts cover every environment."
      actions={
        <>
          <SegmentedControl<string>
            aria-label="Period"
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
            Export CSV
          </Button>
        </>
      }
    >
      <Loading fallback={<UsageSkeleton />}>
        <UsageCharts days={days()} />
      </Loading>
      <p class="text-xs leading-5 text-muted">
        API requests are counted as they're admitted by the rate limiter; live SDK reads are
        reported by the SDK. Bandwidth through redirects to file storage is estimated at the file's
        size. Storage is a daily snapshot. See docs/USAGE.md for how each number is measured.
      </p>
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
          aria-label={`${props.title} breakdown`}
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
            ? "Snapshot taken daily"
            : `${compact(assets)} assets, ${compact(entries)} entries`;
        };
        return (
          <div class="flex flex-col gap-5">
            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat
                icon="zap"
                label="API requests"
                value={compact(apiTotal())}
                hint={`${data().api.tokens.length} ${data().api.tokens.length === 1 ? "caller" : "callers"}`}
              />
              <Stat
                icon="sparkles"
                label="AI tokens"
                value={compact(data().ai.inputTokens + data().ai.outputTokens)}
                hint={`${compact(data().ai.calls)} calls${data().ai.errors ? `, ${data().ai.errors} failed` : ""}`}
              />
              <Stat
                icon="arrowDown"
                label="Bandwidth"
                value={bytes(served())}
                hint={`${compact(sum(data().bandwidth.requests))} file requests`}
              />
              <Stat
                icon="database"
                label="Asset storage"
                value={storedBytes() === null ? "—" : bytes(storedBytes() ?? 0)}
                hint={storageHint()}
              />
            </div>

            <SplitCard
              title="API requests"
              description="GraphQL, REST, MCP and live SDK reads per day."
              views={[
                { value: "kind", label: "By API" },
                { value: "token", label: "By token" },
              ]}
              view={apiView()}
              onView={setApiView}
            >
              <Show
                when={apiSeries().length > 0}
                fallback={<ChartEmpty text="No API requests in this period." />}
              >
                <BarChart
                  label="API requests per day"
                  days={data().days}
                  series={apiSeries()}
                  format={compact}
                />
              </Show>
            </SplitCard>

            <SplitCard
              title="AI tokens"
              description="Input and output tokens of every AI call, per day."
              views={[
                { value: "feature", label: "By feature" },
                { value: "user", label: "By person" },
              ]}
              view={aiView()}
              onView={setAiView}
            >
              <Show
                when={aiSeries().length > 0}
                fallback={<ChartEmpty text="No AI calls in this period." />}
              >
                <BarChart
                  label="AI tokens per day"
                  days={data().days}
                  series={aiSeries()}
                  format={compact}
                />
              </Show>
            </SplitCard>

            <Card
              title="Bandwidth"
              description="Asset files served through Tessera's asset URLs. Files streamed by signed URLs are measured; redirects to storage are estimated at the file's size."
            >
              <Show
                when={served() > 0}
                fallback={<ChartEmpty text="No asset files served in this period." />}
              >
                <BarChart
                  label="Asset bandwidth per day"
                  days={data().days}
                  series={[
                    { key: "exact", label: "Streamed", values: data().bandwidth.bytes },
                    {
                      key: "estimated",
                      label: "Redirected (estimated)",
                      values: data().bandwidth.estimatedBytes,
                    },
                  ]}
                  format={bytes}
                  binary
                />
              </Show>
            </Card>

            <div class="grid gap-5 *:min-w-0 lg:grid-cols-2">
              <Card title="Asset storage" description="Files and their kept previous versions.">
                <Show
                  when={latest(data().storage.assetBytes) !== null}
                  fallback={<ChartEmpty text="The first daily snapshot hasn't run yet." />}
                >
                  <LineChart
                    label="Asset storage per day"
                    days={data().days}
                    series={[
                      { key: "assetBytes", label: "Assets", values: data().storage.assetBytes },
                    ]}
                    format={bytes}
                    binary
                  />
                </Show>
              </Card>
              <Card
                title="Content"
                description="Entries, and their stored documents per stage and locale."
              >
                <Show
                  when={latest(data().storage.entries) !== null}
                  fallback={<ChartEmpty text="The first daily snapshot hasn't run yet." />}
                >
                  <LineChart
                    label="Entries and documents per day"
                    days={data().days}
                    series={[
                      { key: "documents", label: "Documents", values: data().storage.documents },
                      { key: "entries", label: "Entries", values: data().storage.entries },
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
