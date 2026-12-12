import { useQuery } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import {
  lintSummary,
  SCHEMA_LINT_RULES,
  type SchemaLintFinding,
  type SchemaLintSeverity,
} from "@tessera-cms/core";
import { Badge, Button, EmptyState, Icon, type IconName } from "@tessera-cms/ui";
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from "@ui-sdk/solid/drawer";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show, snapshot } from "solid-js";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

/**
 * Schema health (MOD-17): the schema linted on the server (convex/schemaHealth.ts), in a sheet
 * from the schema page. Each finding says what's wrong and how to fix it, jumps to its model or
 * enumeration, and, when a fix exists, proposes it as a draft changeset under Proposed changes.
 */

const SEVERITY_META: Record<
  SchemaLintSeverity,
  {
    label: string;
    plural: string;
    tone: "danger" | "warning" | "info";
    icon: IconName;
    class: string;
  }
> = {
  error: {
    get label() {
      return t("common.error");
    },
    get plural() {
      return t("schemaHealth.errors");
    },
    tone: "danger",
    icon: "x",
    class:
      "bg-red-50 text-red-600 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-400/20",
  },
  warning: {
    get label() {
      return t("schemaHealth.warning");
    },
    get plural() {
      return t("schemaHealth.warnings");
    },
    tone: "warning",
    icon: "zap",
    class:
      "bg-amber-50 text-amber-600 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/20",
  },
  info: {
    get label() {
      return t("schemaHealth.note");
    },
    get plural() {
      return t("schemaHealth.notes");
    },
    tone: "info",
    icon: "sparkles",
    class:
      "bg-sky-50 text-sky-600 ring-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-400/20",
  },
};

type Filter = "all" | SchemaLintSeverity;

export function SchemaHealth() {
  const workspace = useWorkspace();
  const [open, setOpen] = createSignal(false);
  const health = useQuery(() =>
    convexQuery(api.schemaHealth.lint, { environmentId: workspace().environment._id }),
  );
  const summary = () => lintSummary(health.data?.findings ?? []);
  return (
    <Drawer side="end" open={open()} onOpenChange={(next) => setOpen(next)}>
      <DrawerTrigger
        data-variant="ghost"
        data-size="sm"
        class="w-full justify-start gap-2"
        aria-label={t("schemaHealth.schemaHealth")}
      >
        <Icon name="shield" class="size-3.5" />
        <span class="flex-1 text-start">{t("schemaHealth.schemaHealth")}</span>
        <Show when={health.data}>
          <span class="flex items-center gap-1" aria-hidden="true">
            <Show when={summary().error > 0}>
              <Badge tone="danger">{summary().error}</Badge>
            </Show>
            <Show when={summary().warning > 0}>
              <Badge tone="warning">{summary().warning}</Badge>
            </Show>
            <Show when={summary().error + summary().warning === 0}>
              <Icon name="circleCheck" class="size-3.5 text-emerald-600 dark:text-emerald-400" />
            </Show>
          </span>
        </Show>
      </DrawerTrigger>
      <DrawerBackdrop />
      <DrawerContent class="w-[36rem] max-w-[92vw] max-h-none gap-0 p-0">
        <div class="flex h-full min-h-0 flex-col">
          <header class="flex items-start gap-3 border-b border-line px-6 py-5">
            <span class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-muted">
              <Icon name="shield" class="size-[18px]" />
            </span>
            <div class="flex min-w-0 flex-1 flex-col gap-0.5">
              <DrawerTitle class="text-[0.9375rem] font-semibold">
                {t("schemaHealth.schemaHealth")}
              </DrawerTitle>
              <DrawerDescription class="text-[0.8125rem] text-muted">
                {t("schemaHealth.adviceOnTitlesNestingIndexesUniqueness")}
              </DrawerDescription>
            </div>
            <DrawerClose
              data-variant="ghost"
              data-size="sm"
              data-icon-only=""
              aria-label={t("common.close")}
            >
              <Icon name="x" class="size-4" />
            </DrawerClose>
          </header>
          <Loading
            fallback={
              <p class="px-6 py-5 text-[0.8125rem] text-muted">
                {t("schemaHealth.checkingTheSchema")}
              </p>
            }
          >
            <HealthBody findings={health.data?.findings ?? []} onJump={() => setOpen(false)} />
          </Loading>
        </div>
      </DrawerContent>
    </Drawer>
  );
}

function HealthBody(props: { findings: SchemaLintFinding[]; onJump: () => void }) {
  const [filter, setFilter] = createSignal<Filter>("all");
  const summary = () => lintSummary(props.findings);
  const shown = () =>
    props.findings.filter((finding) => filter() === "all" || finding.severity === filter());
  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div class="flex flex-wrap items-center gap-3 border-b border-line px-6 py-3">
        <SegmentedControl<Filter>
          aria-label={t("schemaHealth.showFindings")}
          value={filter()}
          onValueChange={(value) => {
            if (value) setFilter(value);
          }}
        >
          <SegmentedControlIndicator />
          <SegmentedControlItem value="all" class="h-[1.625rem] gap-1.5 px-2.5">
            <Trans
              message="schemaHealth.all"
              values={{ count: props.findings.length }}
              tags={{ span: (children) => <span class="tabular-nums text-muted">{children}</span> }}
            />
          </SegmentedControlItem>
          <For each={["error", "warning", "info"] as const}>
            {(severity) => (
              <SegmentedControlItem value={severity} class="h-[1.625rem] gap-1.5 px-2.5">
                {SEVERITY_META[severity].plural}
                <span class="tabular-nums text-muted">{summary()[severity]}</span>
              </SegmentedControlItem>
            )}
          </For>
        </SegmentedControl>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto">
        <Show
          when={shown().length > 0}
          fallback={
            <EmptyState
              icon="circleCheck"
              title={
                props.findings.length === 0
                  ? t("schemaHealth.theSchemaLooksHealthy")
                  : t("schemaHealth.nothingHere")
              }
              description={
                props.findings.length === 0
                  ? t("schemaHealth.noAdviceForThisSchemaLint")
                  : t("schemaHealth.noFindingsOfThisKind")
              }
            />
          }
        >
          <ul
            class="m-0 flex list-none flex-col divide-y divide-line p-0"
            aria-label={t("schemaHealth.findings")}
          >
            <For each={shown()}>
              {(finding) => <FindingRow finding={finding} onJump={props.onJump} />}
            </For>
          </ul>
        </Show>
      </div>
    </div>
  );
}

function FindingRow(props: { finding: SchemaLintFinding; onJump: () => void }) {
  const workspace = useWorkspace();
  const navigate = useNavigate();
  const propose = useConvexMutation(api.changesets.propose);
  const [busy, setBusy] = createSignal(false);
  const meta = () => SEVERITY_META[props.finding.severity];
  const canEdit = () => workspace().permissions.includes("schema:write");
  const jumpable = () => props.finding.modelId ?? props.finding.enumerationId;

  const jump = () => {
    props.onJump();
    void navigate({
      to: "/projects/$slug/schema",
      params: { slug: workspace().project.slug },
      search: (prev) => ({
        ...prev,
        model: props.finding.modelId,
        enum: props.finding.modelId ? undefined : props.finding.enumerationId,
        view: undefined,
      }),
    });
  };
  const fix = async () => {
    const proposal = props.finding.fix;
    if (!proposal) return;
    setBusy(true);
    try {
      await propose({
        environmentId: workspace().environment._id,
        title: proposal.title,
        source: "ui",
        ops: snapshot(proposal.ops),
      });
      toast(t("schemaHealth.fixProposed"), {
        description: t("schemaHealth.reviewAndApplyItUnderProposed"),
      });
      props.onJump();
    } catch (error) {
      toast(t("schemaHealth.couldntProposeTheFix"), { description: toAppError(error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <li class="flex items-start gap-3 px-6 py-4">
      <span
        class={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md ring-1 ring-inset ${meta().class}`}
        title={meta().label}
      >
        <Icon name={meta().icon} class="size-3.5" label={meta().label} />
      </span>
      <div class="flex min-w-0 flex-1 flex-col gap-1">
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span class="text-xs font-medium text-muted">
            {SCHEMA_LINT_RULES[props.finding.rule].title}
          </span>
          <Show
            when={jumpable()}
            fallback={<code class="font-mono text-xs text-ink">{props.finding.target}</code>}
          >
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded font-mono text-xs text-brand hover:underline"
              aria-label={t("schemaHealth.goTo", { target: props.finding.target })}
              onClick={jump}
            >
              {props.finding.target}
              <Icon name="arrowRight" class="size-3" />
            </button>
          </Show>
        </div>
        <p class="m-0 text-[0.8125rem] text-ink">{props.finding.message}</p>
        <p class="m-0 text-xs text-muted">{props.finding.hint}</p>
      </div>
      <Show when={props.finding.fix && canEdit()}>
        <Button
          size="sm"
          disabled={busy()}
          title={props.finding.fix?.title}
          aria-label={t("schemaHealth.fix2", { title: props.finding.fix?.title })}
          onClick={() => void fix()}
        >
          {t("schemaHealth.fix")}
        </Button>
      </Show>
    </li>
  );
}
