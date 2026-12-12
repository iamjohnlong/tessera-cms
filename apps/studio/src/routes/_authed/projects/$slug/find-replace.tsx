import { createFileRoute, Link } from "@tanstack/solid-router";
import { useConvex, useConvexMutation } from "@tessera-cms/convex-solid";
import { canFindIn, type FindQuery, MATCH_CONTEXT, type ModelDef } from "@tessera-cms/core";
import {
  Badge,
  Button,
  Card,
  CheckboxControl,
  EmptyState,
  Icon,
  MultiSelectField,
  Page,
  PageHeader,
  SwitchField,
  TextField,
} from "@tessera-cms/ui";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { createMemo, createSignal, For, Show } from "solid-js";
import { formatFreezeTime } from "~/components/freeze/Freeze";
import { SpinnerIcon } from "~/components/Spinner";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

export const Route = createFileRoute("/_authed/projects/$slug/find-replace")({
  ssr: false,
  component: FindReplacePage,
});

type ScanResult = FunctionReturnType<typeof api.findReplace.scan>;
type Match = ScanResult["matches"][number] & { key: string; model: ModelDef };
type ApplyResult = FunctionReturnType<typeof api.findReplace.apply>["results"][number];

/** The most matches one search lists (the backend's MAX_MATCHES). */
const MAX_MATCHES = 500;
/** Entries per `apply` call. */
const APPLY_BATCH = 25;
const REGEX_FLAGS = [
  {
    value: "m",
    get label() {
      return t("findReplace.mAndMatchAtLineBreaks");
    },
  },
  {
    value: "s",
    get label() {
      return t("findReplace.sMatchesLineBreaks");
    },
  },
  {
    value: "u",
    get label() {
      return t("findReplace.uUnicode");
    },
  },
];

/**
 * Find & replace (ED-12): searches the drafts of chosen models, fields and locales for text or
 * a regular expression, lists every match with its context, and replaces the selected ones as
 * draft edits, in batches. Rich text keeps its formatting: a match that spans formatting is
 * listed but left alone. Frozen models are listed but not changed.
 */
function FindReplacePage() {
  const workspace = useWorkspace();
  const client = useConvex();
  const apply = useConvexMutation(api.findReplace.apply);
  const canReplace = () => workspace().permissions.includes("content:update");

  const [find, setFind] = createSignal("");
  const [replace, setReplace] = createSignal("");
  const [regex, setRegex] = createSignal(false);
  const [matchCase, setMatchCase] = createSignal(false);
  const [flags, setFlags] = createSignal<string[]>([]);
  const [modelIds, setModelIds] = createSignal<string[]>([]);
  const [fieldKeys, setFieldKeys] = createSignal<string[]>([]);
  const [locales, setLocales] = createSignal<string[]>([]);
  const [findError, setFindError] = createSignal<string | undefined>();

  const [matches, setMatches] = createSignal<Match[] | null>(null);
  const [selected, setSelected] = createSignal<Record<string, boolean>>({});
  const [frozen, setFrozen] = createSignal<Record<string, NonNullable<ScanResult["frozen"]>>>({});
  const [truncated, setTruncated] = createSignal(false);
  const [progress, setProgress] = createSignal<{
    label: string;
    done: number;
    total: number;
  } | null>(null);
  const [outcome, setOutcome] = createSignal<ApplyResult[] | null>(null);
  // The query the listed matches were found with: replacing uses exactly it.
  let searched: FindQuery = { find: "", replace: "", regex: false, flags: "" };

  const textModels = () =>
    workspace().snapshot.models.filter(
      (model) => model.kind !== "component" && model.fields.some(canFindIn),
    );
  const chosenModels = () =>
    modelIds().length === 0
      ? textModels()
      : textModels().filter((model) => modelIds().includes(model.id));
  const fieldOptions = () =>
    chosenModels().flatMap((model) =>
      model.fields.filter(canFindIn).map((field) => ({
        value: `${model.id}.${field.id}`,
        label: `${model.displayName} · ${field.displayName}${field.type === "slug" ? t("findReplace.slug") : field.type === "component" ? t("findReplace.component") : ""}`,
      })),
    );
  /** The fields searched in `model`: those chosen, or its text and component fields but slugs. */
  const fieldsOf = (model: ModelDef) =>
    model.fields.filter((field) =>
      fieldKeys().length === 0
        ? canFindIn(field) && field.type !== "slug"
        : fieldKeys().includes(`${model.id}.${field.id}`),
    );
  const localeName = (code: string | null) =>
    code === null
      ? t("common.allLocales")
      : (workspace().environment.locales.find((locale) => locale.code === code)?.displayName ??
        code);

  const runSearch = async () => {
    const query = {
      find: find(),
      replace: replace(),
      regex: regex(),
      flags: `${matchCase() ? "" : "i"}${regex() ? flags().join("") : ""}`,
    };
    setFindError(undefined);
    setOutcome(null);
    const found: Match[] = [];
    const frozenModels: Record<string, NonNullable<ScanResult["frozen"]>> = {};
    let cut = false;
    const chosenLocales =
      locales().length > 0
        ? locales()
        : workspace().environment.locales.map((locale) => locale.code);
    try {
      for (const model of chosenModels()) {
        const fields = fieldsOf(model);
        if (fields.length === 0) continue;
        let cursor: string | null = null;
        let scanned = 0;
        for (;;) {
          setProgress({
            label: t("findReplace.searching", { displayName: model.displayName }),
            done: scanned,
            total: 0,
          });
          const page: ScanResult = await client.query(api.findReplace.scan, {
            environmentId: workspace().environment._id,
            modelApiId: model.apiId,
            fieldApiIds: fields.map((field) => field.apiId),
            locales: chosenLocales,
            query,
            paginationOpts: { numItems: 25, cursor },
            limit: MAX_MATCHES - found.length,
          });
          scanned += page.scanned;
          if (page.frozen) frozenModels[model.id] = page.frozen;
          for (const match of page.matches) {
            found.push({
              ...match,
              model,
              key: `${match.entryId}:${match.locale ?? "*"}:${match.field}:${match.occurrence}`,
            });
          }
          if (found.length >= MAX_MATCHES) {
            cut = !page.isDone || model !== chosenModels().at(-1);
            break;
          }
          if (page.isDone) break;
          cursor = page.continueCursor;
        }
        if (found.length >= MAX_MATCHES) break;
      }
    } catch (error) {
      const appError = toAppError(error);
      setProgress(null);
      // The listed matches belong to the previous search, not this one.
      setMatches(null);
      if (appError.code === "VALIDATION_FAILED") setFindError(appError.message);
      else toast(t("findReplace.theSearchFailed"), { description: appError.message });
      return;
    }
    searched = query;
    setProgress(null);
    setFrozen(frozenModels);
    setTruncated(cut);
    setMatches(found);
    setSelected(
      Object.fromEntries(
        found
          .filter((match) => !match.crossesNodes && !frozenModels[match.model.id])
          .map((match) => [match.key, true]),
      ),
    );
  };

  const selectable = (match: Match) => !match.crossesNodes && !frozen()[match.model.id];
  const selectedMatches = () => (matches() ?? []).filter((match) => selected()[match.key]);
  /** The listed matches by entry, in the order found. */
  const groups = createMemo(() => {
    const byEntry = new Map<
      string,
      { entryId: Id<"entries">; model: ModelDef; title: string | null; matches: Match[] }
    >();
    for (const match of matches() ?? []) {
      const group = byEntry.get(match.entryId) ?? {
        entryId: match.entryId,
        model: match.model,
        title: match.title,
        matches: [],
      };
      group.matches.push(match);
      byEntry.set(match.entryId, group);
    }
    return [...byEntry.values()];
  });
  const allSelectable = () => (matches() ?? []).filter(selectable);

  const runReplace = async () => {
    // One change per entry and locale, each listing its fields' selected matches.
    const changes = new Map<
      string,
      FunctionArgs<typeof api.findReplace.apply>["entries"][number]
    >();
    for (const match of selectedMatches()) {
      const key = `${match.entryId}:${match.locale ?? "*"}`;
      const change = changes.get(key) ?? {
        entryId: match.entryId,
        locale: match.locale,
        fields: [],
      };
      let field = change.fields.find((candidate) => candidate.field === match.field);
      if (!field) {
        field = { field: match.field, matches: [] };
        change.fields.push(field);
      }
      field.matches.push({
        occurrence: match.occurrence,
        text: match.text,
        before: match.before,
        after: match.after,
      });
      changes.set(key, change);
    }
    const all = [...changes.values()];
    const results: ApplyResult[] = [];
    try {
      for (let start = 0; start < all.length; start += APPLY_BATCH) {
        setProgress({ label: t("findReplace.replacing"), done: start, total: all.length });
        const batch = await apply({
          environmentId: workspace().environment._id,
          query: searched,
          entries: all.slice(start, start + APPLY_BATCH),
        });
        results.push(...batch.results);
      }
    } catch (error) {
      toast(t("findReplace.replacingStopped"), { description: toAppError(error).message });
    }
    setProgress(null);
    const replaced = results.reduce((sum, result) => sum + result.replaced, 0);
    const failed = results.filter((result) => result.error).length;
    toast(
      t("findReplace.replaced", { count: replaced }),
      failed > 0 ? { description: t("findReplace.couldntBeChanged", { count: failed }) } : {},
    );
    await runSearch();
    setOutcome(results);
  };

  const busy = () => progress() !== null;
  const failures = () => (outcome() ?? []).filter((result) => result.error);
  const replacedCount = () => (outcome() ?? []).reduce((sum, result) => sum + result.replaced, 0);
  const titleOf = (entryId: string) =>
    groups().find((group) => group.entryId === entryId)?.title ?? t("findReplace.anEntry");

  return (
    <Page width="wide">
      <PageHeader
        title={t("common.findReplace")}
        description={t("findReplace.searchTheDraftsOfYourEntries")}
      />
      <Card title={t("common.search")} description={t("findReplace.plainTextOrARegularExpression")}>
        <form
          class="flex flex-col gap-5"
          aria-label={t("findReplace.findAndReplace")}
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy()) void runSearch();
          }}
        >
          <div class="grid gap-4 md:grid-cols-2">
            <TextField
              label={t("findReplace.find")}
              placeholder={regex() ? "colou?r" : t("findReplace.textToFind")}
              value={find()}
              error={findError()}
              onValueChange={(value) => {
                setFind(value);
                setFindError(undefined);
              }}
            />
            <TextField
              label={t("findReplace.replaceWith")}
              placeholder={
                regex() ? t("findReplace.text1AndInsertWhatMatched") : t("findReplace.replacement")
              }
              value={replace()}
              onValueChange={setReplace}
            />
          </div>
          <div class="grid gap-4 lg:grid-cols-3">
            <MultiSelectField
              label={t("common.models")}
              placeholder={t("common.everyModel")}
              options={textModels().map((model) => ({ value: model.id, label: model.displayName }))}
              value={modelIds()}
              onValueChange={(value) => {
                setModelIds(value);
                setFieldKeys(
                  fieldKeys().filter(
                    (key) => value.length === 0 || value.includes(key.split(".")[0] ?? ""),
                  ),
                );
              }}
            />
            <MultiSelectField
              label={t("common.fields")}
              placeholder={t("findReplace.everyTextFieldButSlugs")}
              options={fieldOptions()}
              value={fieldKeys()}
              onValueChange={setFieldKeys}
            />
            <MultiSelectField
              label={t("common.locales")}
              placeholder={t("common.everyLocale")}
              options={workspace().environment.locales.map((locale) => ({
                value: locale.code,
                label: locale.displayName,
              }))}
              value={locales()}
              onValueChange={setLocales}
            />
          </div>
          <div class="flex flex-wrap items-end gap-x-8 gap-y-4">
            <SwitchField
              label={t("findReplace.matchCase")}
              checked={matchCase()}
              onCheckedChange={setMatchCase}
            />
            <SwitchField
              label={t("findReplace.regularExpression")}
              checked={regex()}
              onCheckedChange={setRegex}
            />
            <Show when={regex()}>
              <div class="min-w-64">
                <MultiSelectField
                  label={t("findReplace.flags")}
                  placeholder={t("common.none")}
                  options={REGEX_FLAGS}
                  value={flags()}
                  onValueChange={setFlags}
                />
              </div>
            </Show>
            <div class="ms-auto">
              <Button
                type="submit"
                variant={matches() === null ? "solid" : "outline"}
                disabled={busy() || find().length === 0}
              >
                <Icon name="search" class="size-4" />
                {t("findReplace.findMatches")}
              </Button>
            </div>
          </div>
        </form>
      </Card>

      <Show when={progress()}>
        {(current) => (
          <div role="status" class="flex items-center gap-3 text-[0.8125rem] text-muted">
            <SpinnerIcon class="size-4" />
            <span>
              {current().label}
              {current().total > 0
                ? t("findReplace.ofEntries", { done: current().done, total: current().total })
                : current().done > 0
                  ? t("findReplace.entries", { done: current().done })
                  : "…"}
            </span>
            <Show when={current().total > 0}>
              <div class="h-1.5 w-40 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
                <div
                  class="h-full rounded-full bg-brand transition-[width]"
                  style={{ width: `${Math.round((current().done / current().total) * 100)}%` }}
                />
              </div>
            </Show>
          </div>
        )}
      </Show>

      <Show when={outcome()}>
        <div
          role="status"
          class="flex flex-col gap-1.5 rounded-lg border border-line bg-surface px-4 py-3 text-[0.8125rem] shadow-xs"
        >
          <span class="flex items-center gap-2 font-medium">
            <Icon name="circleCheck" class="size-4 text-emerald-600 dark:text-emerald-400" />
            {t("findReplace.replacedAsDraftsPublishTheChanged", { count: replacedCount() })}
          </span>
          <For each={failures()}>
            {(result) => (
              <span class="flex items-center gap-2 text-red-700 dark:text-red-400">
                <Icon name="x" class="size-3.5" />
                {titleOf(result.entryId)}: {result.error?.message}
              </span>
            )}
          </For>
        </div>
      </Show>

      <Show when={matches()}>
        {(list) => (
          <Card
            flush
            title={
              list().length === 0
                ? t("findReplace.noMatches")
                : t("findReplace.in", {
                    count: list().length,
                    value: truncated() ? "+" : "",
                    count2: groups().length,
                  })
            }
            description={
              truncated()
                ? t("findReplace.showingTheFirstMatchesNarrowThe", { maxMatches: MAX_MATCHES })
                : undefined
            }
            actions={
              <Show when={list().length > 0 && canReplace()}>
                <div class="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy() || allSelectable().length === 0}
                    onClick={() => {
                      const all = selectedMatches().length === allSelectable().length;
                      setSelected(
                        all
                          ? {}
                          : Object.fromEntries(allSelectable().map((match) => [match.key, true])),
                      );
                    }}
                  >
                    {selectedMatches().length === allSelectable().length
                      ? t("findReplace.selectNone")
                      : t("findReplace.selectAll")}
                  </Button>
                  <Button
                    variant="solid"
                    size="sm"
                    disabled={busy() || selectedMatches().length === 0}
                    data-agent-confirm={t("findReplace.replacesTheSelectedMatchesInThe")}
                    onClick={() => void runReplace()}
                  >
                    {t("findReplace.replace", { count: selectedMatches().length })}
                  </Button>
                </div>
              </Show>
            }
          >
            <Show
              when={list().length > 0}
              fallback={
                <EmptyState
                  icon="search"
                  title={t("findReplace.nothingMatches")}
                  description={t("findReplace.tryOtherWordsMoreFieldsOr")}
                />
              }
            >
              <ul
                class="m-0 flex list-none flex-col divide-y divide-line p-0"
                aria-label={t("findReplace.matches")}
              >
                <For each={groups()}>
                  {(group) => (
                    <li class="flex flex-col gap-1 px-4 py-3">
                      <div class="flex flex-wrap items-center gap-2">
                        <Link
                          to="/projects/$slug/content/$modelApiId/$entryId"
                          params={{
                            slug: workspace().project.slug,
                            modelApiId: group.model.apiId,
                            entryId: group.entryId,
                          }}
                          search={{ env: workspace().environment.apiId }}
                          class="truncate text-sm font-medium hover:text-brand"
                        >
                          {group.title ?? t("common.untitled")}
                        </Link>
                        <Badge>{group.model.displayName}</Badge>
                        <Show when={frozen()[group.model.id]}>
                          {(freeze) => (
                            <span title={t("findReplace.matchesInFrozenModelsArentReplaced")}>
                              <Badge tone="warning">
                                <Icon name="snowflake" class="size-3" />
                                {t("findReplace.frozen")}
                                <Show when={freeze().endsAt}>
                                  {(endsAt) =>
                                    t("findReplace.until", {
                                      freezeTime: formatFreezeTime(endsAt()),
                                    })
                                  }
                                </Show>
                                {` (${freeze().name})`}
                              </Badge>
                            </span>
                          )}
                        </Show>
                      </div>
                      <ul
                        class="m-0 flex list-none flex-col p-0"
                        aria-label={t("findReplace.matchesIn", {
                          title: group.title ?? t("common.untitled"),
                        })}
                      >
                        <For each={group.matches}>
                          {(match) => (
                            <li class="flex items-start gap-3 rounded-md py-1.5 pe-2 text-[0.8125rem]">
                              <span class="pt-0.5">
                                <CheckboxControl
                                  label={t("findReplace.replaceIn", {
                                    text: match.text,
                                    displayName:
                                      match.model.fields.find(
                                        (field) => field.apiId === match.field,
                                      )?.displayName ?? match.field,
                                  })}
                                  checked={Boolean(selected()[match.key])}
                                  disabled={!canReplace() || !selectable(match) || busy()}
                                  onCheckedChange={(checked) =>
                                    setSelected({ ...selected(), [match.key]: checked })
                                  }
                                />
                              </span>
                              <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                                <span class="flex flex-wrap items-center gap-x-2 text-xs text-muted">
                                  <span class="font-medium text-ink">
                                    {match.model.fields.find((field) => field.apiId === match.field)
                                      ?.displayName ?? match.field}
                                  </span>
                                  {/* Inside blocks: their type and position, then the field. */}
                                  <Show
                                    when={match.labels.length > 1}
                                    fallback={
                                      <Show when={match.path !== match.field}>
                                        <span class="font-mono">{match.path}</span>
                                      </Show>
                                    }
                                  >
                                    <span title={match.path}>
                                      {match.labels.slice(1).join(" › ")}
                                    </span>
                                  </Show>
                                  <span>{localeName(match.locale)}</span>
                                  <Show when={match.crossesNodes}>
                                    <span class="text-amber-700 dark:text-amber-300">
                                      {t("findReplace.spansFormattingEditItInThe")}
                                    </span>
                                  </Show>
                                </span>
                                <span class="min-w-0 font-mono text-xs leading-5 break-words whitespace-pre-wrap">
                                  <span class="text-muted">
                                    {match.before.length === MATCH_CONTEXT ? "…" : ""}
                                    {match.before}
                                  </span>
                                  <del class="rounded-sm bg-red-100 px-0.5 text-red-800 dark:bg-red-500/15 dark:text-red-300">
                                    {match.text}
                                  </del>
                                  <Show when={match.replacement.length > 0}>
                                    <ins class="rounded-sm bg-emerald-100 px-0.5 text-emerald-800 no-underline dark:bg-emerald-500/15 dark:text-emerald-300">
                                      {match.replacement}
                                    </ins>
                                  </Show>
                                  <span class="text-muted">
                                    {match.after}
                                    {match.after.length === MATCH_CONTEXT ? "…" : ""}
                                  </span>
                                </span>
                              </div>
                            </li>
                          )}
                        </For>
                      </ul>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Card>
        )}
      </Show>
    </Page>
  );
}
