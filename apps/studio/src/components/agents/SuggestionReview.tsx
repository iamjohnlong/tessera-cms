import { useQuery } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { diffEntryData, type FieldChange, type FieldDef, type ModelDef } from "@tessera-cms/core";
import { Badge, Button, Icon, Skeleton } from "@tessera-cms/ui";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createSignal, For, Loading, Match, Show, Switch } from "solid-js";
import { announceRestored } from "~/components/entries/restoredValues";
import { ItemList, Notes, Segments } from "~/components/entries/VersionCompare";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

export type Suggestion = FunctionReturnType<typeof api.agentSuggestions.forEntry>[number];

const SEVERITY_TONES = { info: "info", warning: "warning", error: "danger" } as const;
const STATUS_LABELS = {
  pending: {
    get label() {
      return t("suggestionReview.pending");
    },
    tone: "neutral",
  },
  approved: {
    get label() {
      return t("suggestionReview.approved");
    },
    tone: "success",
  },
  rejected: {
    get label() {
      return t("suggestionReview.rejected");
    },
    tone: "neutral",
  },
  superseded: {
    get label() {
      return t("suggestionReview.superseded");
    },
    tone: "neutral",
  },
} as const;

/**
 * Agent suggestions grouped by entry, each a field-level diff (like the version compare) with
 * Approve and Reject, plus "Approve all" per entry. Approving writes the drafts as the person
 * approving (convex/agentSuggestions.ts); values that fail validation can't be approved.
 */
export function SuggestionReview(props: {
  suggestions: Suggestion[];
  /** Show each entry's title and a link to it (off inside an entry's own review). */
  showEntry: boolean;
}) {
  const groups = () => {
    const byEntry = new Map<string, Suggestion[]>();
    for (const suggestion of props.suggestions) {
      byEntry.set(suggestion.entryId, [...(byEntry.get(suggestion.entryId) ?? []), suggestion]);
    }
    return [...byEntry.values()];
  };
  return (
    <ul
      class="m-0 flex list-none flex-col gap-5 p-0"
      aria-label={t("suggestionReview.suggestionsByEntry")}
    >
      <For each={groups()}>
        {(group) => <EntryGroup suggestions={group} showEntry={props.showEntry} />}
      </For>
    </ul>
  );
}

function EntryGroup(props: { suggestions: Suggestion[]; showEntry: boolean }) {
  const workspace = useWorkspace();
  const approve = useConvexMutation(api.agentSuggestions.approve);
  const [busy, setBusy] = createSignal(false);
  const first = () => props.suggestions[0] as Suggestion;
  const canDecide = () => workspace().permissions.includes("content:update");
  const approvable = () =>
    props.suggestions.filter(
      (suggestion) =>
        suggestion.status === "pending" &&
        suggestion.after !== undefined &&
        suggestion.problems.length === 0,
    );
  const approveAll = async () => {
    setBusy(true);
    try {
      const result = await approve({ suggestionIds: approvable().map((item) => item._id) });
      const [failure] = result.failed;
      // The open editor puts approved values in its form (components/entries/restoredValues).
      for (const written of result.written) {
        announceRestored({ ...written, at: Date.now() });
      }
      toast(
        t("suggestionReview.approved2", {
          approved: result.approved,
          value:
            result.failed.length > 0
              ? t("suggestionReview.not", { count: result.failed.length })
              : "",
        }),
        failure ? { description: failure.message } : undefined,
      );
    } catch (caught) {
      toast(t("suggestionReview.couldntApprove"), { description: toAppError(caught).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <li class="flex flex-col gap-2.5">
      <div class="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1">
        <Show when={props.showEntry}>
          <EntryTitle entryId={first().entryId} modelApiId={first().modelApiId} />
        </Show>
        <span class="text-xs text-muted">
          {t("suggestionReview.items", { count: props.suggestions.length })}
        </span>
        <Show when={canDecide() && approvable().length > 1}>
          <Button
            size="sm"
            variant="ghost"
            class="ms-auto"
            disabled={busy()}
            onClick={() => void approveAll()}
          >
            <Icon name="check" class="size-3.5" />
            {t("suggestionReview.approveAllForThisEntry")}
          </Button>
        </Show>
      </div>
      <ul class="m-0 flex list-none flex-col gap-2 p-0">
        <For each={props.suggestions}>
          {(suggestion) => <SuggestionCard suggestion={suggestion} canDecide={canDecide()} />}
        </For>
      </ul>
    </li>
  );
}

/** The entry's title, linking to its editor. */
function EntryTitle(props: { entryId: Id<"entries">; modelApiId: string | null }) {
  const workspace = useWorkspace();
  const summaries = useQuery(() =>
    convexQuery(api.entries.summaries, {
      environmentId: workspace().environment._id,
      entryIds: [props.entryId],
      locale: workspace().environment.defaultLocale,
    }),
  );
  const model = () =>
    workspace().snapshot.models.find((candidate) => candidate.apiId === props.modelApiId);
  return (
    <span class="flex max-w-full min-w-40 items-center gap-2">
      <Icon name="fileText" class="size-4 shrink-0 text-muted" />
      <Loading fallback={<Skeleton class="h-4 w-40" />}>
        <Show
          when={props.modelApiId && summaries.data[0]}
          fallback={<span class="text-sm text-muted">{t("common.deletedEntry")}</span>}
        >
          <Link
            to="/projects/$slug/content/$modelApiId/$entryId"
            params={{
              slug: workspace().project.slug,
              modelApiId: props.modelApiId ?? "",
              entryId: props.entryId,
            }}
            search={{ env: workspace().environment.apiId }}
            class="truncate text-sm font-semibold hover:text-brand"
          >
            {summaries.data[0]?.title ?? t("common.untitled")}
          </Link>
        </Show>
      </Loading>
      <Show when={model()}>
        {(found) => <span class="shrink-0 text-xs text-muted">{found().displayName}</span>}
      </Show>
    </span>
  );
}

/** One suggestion or finding: what it changes, why, warnings, and its decision. */
function SuggestionCard(props: { suggestion: Suggestion; canDecide: boolean }) {
  const workspace = useWorkspace();
  const approve = useConvexMutation(api.agentSuggestions.approve);
  const reject = useConvexMutation(api.agentSuggestions.reject);
  const [busy, setBusy] = createSignal(false);
  const model = (): ModelDef | undefined =>
    workspace().snapshot.models.find((candidate) => candidate.id === props.suggestion.modelId);
  const field = (): FieldDef | undefined =>
    model()?.fields.find((candidate) => candidate.id === props.suggestion.fieldId);
  // A value inside a block: its component and field (convex/agentSuggestions.ts `target`).
  const component = (): ModelDef | undefined =>
    workspace().snapshot.models.find(
      (candidate) => candidate.id === props.suggestion.target?.componentId,
    );
  const inner = (): FieldDef | undefined =>
    component()?.fields.find((candidate) => candidate.id === props.suggestion.target?.fieldId);
  /** Where a value inside blocks is, by block type and position: "Blocks › Hero #2 › Heading". */
  const where = () => props.suggestion.target?.labels.join(" › ");
  const change = () => {
    const owner = props.suggestion.target ? component() : model();
    const target = props.suggestion.target ? inner() : field();
    if (!owner || !target || props.suggestion.after === undefined) return undefined;
    const [found] = diffEntryData(
      { ...owner, fields: [target] },
      workspace().snapshot,
      { [target.apiId]: props.suggestion.before ?? null },
      { [target.apiId]: props.suggestion.after },
    );
    return found ? { change: found, field: target } : undefined;
  };
  const pending = () => props.suggestion.status === "pending";
  const fixable = () => props.suggestion.after !== undefined;
  const locales = () => workspace().environment.locales.length > 1;
  const decide = async (kind: "approve" | "reject") => {
    setBusy(true);
    try {
      if (kind === "approve") {
        const result = await approve({ suggestionIds: [props.suggestion._id] });
        const [failure] = result.failed;
        if (failure) toast(t("suggestionReview.notApproved"), { description: failure.message });
        else {
          // The open editor puts the saved values in its form (components/entries/restoredValues).
          for (const written of result.written) {
            announceRestored({ ...written, at: Date.now() });
          }
          toast(t("suggestionReview.approved3", { title: props.suggestion.title }), {
            description: t("suggestionReview.savedToTheDraft"),
          });
        }
      } else {
        await reject({ suggestionIds: [props.suggestion._id] });
      }
    } catch (caught) {
      toast(t("common.somethingWentWrong"), { description: toAppError(caught).message });
    } finally {
      setBusy(false);
    }
  };
  const label = () => {
    const name = where() ?? field()?.displayName;
    return name && name !== props.suggestion.title
      ? `${props.suggestion.title} (${name})`
      : props.suggestion.title;
  };

  return (
    <li class="flex flex-col gap-2.5 rounded-lg border border-line bg-surface px-4 py-3">
      <div class="flex flex-wrap items-center gap-2">
        <Show
          when={props.suggestion.kind === "finding"}
          fallback={<Icon name="sparkles" class="size-3.5 text-brand" />}
        >
          <Icon name="search" class="size-3.5 text-muted" />
        </Show>
        <span class="text-[0.8125rem] font-medium">
          {props.suggestion.kind === "change"
            ? (where() ?? props.suggestion.title)
            : props.suggestion.title}
        </span>
        <Show when={props.suggestion.kind === "finding" && (where() ?? field()?.displayName)}>
          {(name) => <span class="text-xs text-muted">{name()}</span>}
        </Show>
        <Show when={props.suggestion.kind === "finding"}>
          <Badge tone={SEVERITY_TONES[props.suggestion.severity]}>
            {props.suggestion.severity === "error"
              ? t("common.error")
              : props.suggestion.severity === "warning"
                ? t("suggestionReview.warning")
                : t("suggestionReview.info")}
          </Badge>
        </Show>
        <Show when={locales() && (field()?.localized || inner()?.localized)}>
          <Badge>
            <Icon name="globe" class="size-3" />
            {props.suggestion.locale}
          </Badge>
        </Show>
        <Show when={!pending()}>
          <Badge tone={STATUS_LABELS[props.suggestion.status].tone}>
            {STATUS_LABELS[props.suggestion.status].label}
            <Show when={props.suggestion.decidedByName}>
              {(name) => t("suggestionReview.by", { name: name() })}
            </Show>
          </Badge>
        </Show>
        <Show when={pending() && props.canDecide}>
          <div class="ms-auto flex items-center gap-1">
            <Button
              size="sm"
              variant="ghost"
              disabled={busy()}
              title={`${fixable() ? t("suggestionReview.reject") : t("common.dismiss")} ${label()}`}
              onClick={() => void decide("reject")}
            >
              <Icon name="x" class="size-3.5" />
              {fixable() ? t("suggestionReview.reject") : t("common.dismiss")}
              <span class="sr-only"> {label()}</span>
            </Button>
            <Show when={fixable()}>
              <Button
                size="sm"
                disabled={busy() || props.suggestion.problems.length > 0}
                title={
                  props.suggestion.problems.length > 0
                    ? t("suggestionReview.failsTheFieldsValidationSoIt")
                    : t("suggestionReview.approve", { label: label() })
                }
                onClick={() => void decide("approve")}
              >
                <Icon name="check" class="size-3.5" />
                {props.suggestion.kind === "finding"
                  ? t("suggestionReview.applyFix")
                  : t("suggestionReview.approve2")}
                <span class="sr-only"> {label()}</span>
              </Button>
            </Show>
          </div>
        </Show>
      </div>
      <Show when={change()}>
        {(found) => (
          <div class="rounded-md bg-canvas/60 px-3 py-2">
            <ChangeDetail
              change={found().change}
              field={found().field}
              locale={props.suggestion.locale}
            />
          </div>
        )}
      </Show>
      <p class="m-0 text-[0.8125rem] leading-5 text-muted">{props.suggestion.reasoning}</p>
      <Show when={props.suggestion.problems.length > 0}>
        <ul
          class="m-0 flex list-none flex-col gap-1 p-0"
          aria-label={t("suggestionReview.validationProblems")}
        >
          <For each={props.suggestion.problems}>
            {(problem) => (
              <li class="flex items-start gap-1.5 text-xs text-red-700 dark:text-red-300">
                <Icon name="x" class="mt-0.5 size-3 shrink-0" />
                {problem.message}
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={props.suggestion.brandWarnings.length > 0}>
        <ul
          class="m-0 flex list-none flex-col gap-1 p-0"
          aria-label={t("suggestionReview.brandKitWarnings")}
        >
          <For each={props.suggestion.brandWarnings}>
            {(warning) => (
              <li class="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300">
                <Icon name="type" class="mt-0.5 size-3 shrink-0" />
                {warning}
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={pending() && props.suggestion.error}>
        <p role="alert" class="m-0 text-xs text-red-700 dark:text-red-300">
          {t("suggestionReview.lastAttempt", { error: props.suggestion.error })}
        </p>
      </Show>
    </li>
  );
}

/** What a change does to the field, readably (the version compare's renderers). */
function ChangeDetail(props: { change: FieldChange; field: FieldDef; locale: string }) {
  return (
    <Switch>
      <Match when={props.change.detail.kind === "text" && props.change.detail}>
        {(detail) => <Segments segments={detail().segments} />}
      </Match>
      <Match when={props.change.detail.kind === "richText" && props.change.detail}>
        {(detail) => (
          <>
            <Segments segments={detail().segments} />
            <Notes notes={detail().notes} />
          </>
        )}
      </Match>
      <Match when={props.change.detail.kind === "component" && props.change.detail}>
        {(detail) => <Notes notes={detail().notes} />}
      </Match>
      <Match when={props.change.detail.kind === "items" && props.change.detail}>
        {(detail) => (
          <div class="flex flex-col gap-1">
            <ItemList field={props.field} items={detail().added} sign="+" locale={props.locale} />
            <ItemList field={props.field} items={detail().removed} sign="−" locale={props.locale} />
          </div>
        )}
      </Match>
      <Match when={props.change.detail.kind === "value" && props.change.detail}>
        {(detail) => (
          <p class="m-0 flex flex-wrap items-center gap-2 text-[0.8125rem]">
            <span class="text-muted line-through decoration-red-500/60">
              {detail().before || t("common.empty")}
            </span>
            <Icon name="arrowRight" class="size-3.5 text-muted" />
            <span>{detail().after || t("common.empty")}</span>
          </p>
        )}
      </Match>
    </Switch>
  );
}
