import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexAction } from "@tessera-cms/convex-solid";
import type { FieldDef, ModelDef } from "@tessera-cms/core";
import { Button, Icon, IconButton } from "@tessera-cms/ui";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/solid/popover";
import type { FunctionReturnType } from "convex/server";
import { createSignal, For, Match, Show, Switch } from "solid-js";
import { FieldFooter, FieldHeading, FieldName } from "~/components/entries/FieldInput";
import { SpinnerIcon } from "~/components/Spinner";
import { AiLimitNotice } from "~/components/usage/AiLimitNotice";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api } from "~/lib/convex";
import { type AppError, toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { TermPicker } from "./TermPicker";
import { type TermTree, termName, termPathText, useTermTree } from "./terms";

/** The term ids a taxonomy value holds: one id, a list of ids, or nothing. */
const termIdsOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : typeof value === "string" && value !== ""
      ? [value]
      : [];

/** A chosen term as a chip: its ancestors muted, then its own name. */
function TermChip(props: {
  tree: TermTree | undefined;
  termId: string;
  locale: string;
  onRemove?: (() => void) | undefined;
}) {
  const node = () => props.tree?.byId[props.termId];
  const name = () => {
    const term = node()?.term;
    return term ? termName(term, props.locale) : "term";
  };
  const ancestors = () =>
    (node()?.ancestorIds ?? []).flatMap((id) => {
      const term = props.tree?.byId[id]?.term;
      return term ? [termName(term, props.locale)] : [];
    });
  return (
    <li
      class="inline-flex max-w-full min-w-0 items-center gap-1 rounded-md bg-amber-50 py-0.5 pe-0.5 ps-2 text-[0.8125rem] ring-1 ring-amber-200/80 ring-inset dark:bg-amber-500/10 dark:ring-amber-400/20"
      title={props.tree ? termPathText(props.tree, props.termId, props.locale) : props.termId}
    >
      <Show
        when={node()}
        fallback={
          <span class="truncate text-muted italic">
            {props.tree ? t("taxonomyField.deletedTerm") : t("common.loading")}
          </span>
        }
      >
        <span class="flex min-w-0 items-center gap-1">
          <For each={ancestors()}>
            {(ancestor) => (
              <>
                <span class="truncate text-muted">{ancestor}</span>
                <span aria-hidden="true" class="text-muted/70">
                  ›
                </span>
              </>
            )}
          </For>
          <span class="truncate font-medium">{name()}</span>
        </span>
      </Show>
      <Show when={props.onRemove}>
        {(remove) => (
          <IconButton
            icon="x"
            variant="ghost"
            size="sm"
            class="size-5 min-h-0 text-muted"
            label={t("taxonomyField.remove", { name: name() })}
            onClick={() => remove()()}
          />
        )}
      </Show>
    </li>
  );
}

/**
 * Edits a taxonomy field: the chosen terms as chips showing where they sit in the tree, and a
 * searchable tree picker (checkboxes for a list) that keeps to the field's subtree and, when
 * it says so, to leaf terms.
 */
export function TaxonomyField(props: {
  label: string;
  name: string;
  description?: string | undefined;
  error?: string | undefined;
  required: boolean;
  field: FieldDef;
  locale: string;
  value: unknown;
  onValueChange: (value: string | string[] | null) => void;
  addon?: JSX.Element;
}) {
  const taxonomyId = () => props.field.config?.taxonomyId;
  const tree = useTermTree(taxonomyId);
  const ids = () => termIdsOf(props.value);
  const setIds = (next: string[]) =>
    props.onValueChange(props.field.list ? next : (next[0] ?? null));
  const labelId = () => `${props.name}-label`;

  return (
    <fieldset
      class="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0"
      aria-labelledby={labelId()}
      aria-describedby={props.error ? `${props.name}-error` : undefined}
    >
      <FieldHeading
        field={props.field}
        locale={props.locale}
        addon={props.addon}
        label={
          <span id={labelId()} class="text-sm font-medium">
            <FieldName field={props.field} />
          </span>
        }
      />
      <div
        class={`flex min-h-11 flex-wrap items-center gap-1.5 rounded-lg border px-2 py-1.5 ${
          props.error
            ? "border-red-400 dark:border-red-500/60"
            : ids().length > 0
              ? "border-line bg-surface shadow-xs"
              : "border-dashed border-zinc-300 dark:border-zinc-700"
        }`}
      >
        <Show
          when={taxonomyId()}
          fallback={
            <span class="px-1 text-xs text-muted">
              {t("taxonomyField.thisFieldHasNoTaxonomySet")}
            </span>
          }
        >
          {(id) => (
            <>
              <Show when={ids().length > 0}>
                <ul
                  class="m-0 flex min-w-0 list-none flex-wrap gap-1.5 p-0"
                  aria-label={props.label}
                >
                  <For each={ids()}>
                    {(termId) => (
                      <TermChip
                        tree={tree()}
                        termId={termId}
                        locale={props.locale}
                        onRemove={() => setIds(ids().filter((other) => other !== termId))}
                      />
                    )}
                  </For>
                </ul>
              </Show>
              <TermPicker
                taxonomyId={id()}
                locale={props.locale}
                value={ids()}
                multiple={props.field.list}
                rules={{
                  leafOnly: props.field.config?.leafOnly,
                  rootTermId: props.field.config?.rootTermId,
                }}
                onChange={setIds}
                label={t("taxonomyField.choose", { displayName: props.field.displayName })}
                triggerSize="sm"
                triggerVariant="ghost"
                trigger={
                  <>
                    <Icon
                      name={ids().length > 0 && !props.field.list ? "pencil" : "plus"}
                      class="size-3.5"
                    />
                    {ids().length === 0
                      ? props.field.list
                        ? t("taxonomyField.addTerms")
                        : t("taxonomyField.chooseATerm")
                      : props.field.list
                        ? t("taxonomyField.editTerms")
                        : t("common.change")}
                  </>
                }
              />
            </>
          )}
        </Show>
      </div>
      <FieldFooter id={props.name} description={props.description} error={props.error} />
    </fieldset>
  );
}

type Suggestion = FunctionReturnType<typeof api.taxonomies.suggestTags>[number];

/**
 * "Suggest tags" beside a taxonomy field: the assist model reads the entry's text and proposes
 * terms the field may take, each with why; each one is added (or, for a single term, used) on
 * its own. Hidden when the deployment has no AI key.
 */
export function SuggestTags(props: {
  model: ModelDef;
  field: FieldDef;
  value: unknown;
  /** The entry's form values by field apiId, for context. */
  values: () => Record<string, unknown>;
  locale: string;
  onValueChange: (value: string | string[]) => void;
}) {
  const workspace = useWorkspace();
  const available = useQuery(() =>
    convexQuery(api.taxonomies.taggingAvailable, { environmentId: workspace().environment._id }),
  );
  const suggest = useConvexAction(api.taxonomies.suggestTags);
  const [open, setOpen] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [suggestions, setSuggestions] = createSignal<Suggestion[] | null>(null);
  const [error, setError] = createSignal<AppError | null>(null);
  const current = () => termIdsOf(props.value);

  const run = async () => {
    setSuggestions(null);
    setError(null);
    setBusy(true);
    const context = Object.fromEntries(
      props.model.fields.flatMap((field) => {
        const value = props.values()[field.apiId];
        return typeof value === "string" && value.trim() ? [[field.displayName, value]] : [];
      }),
    );
    try {
      setSuggestions(
        await suggest({
          environmentId: workspace().environment._id,
          modelApiId: props.model.apiId,
          fieldApiId: props.field.apiId,
          context,
          current: current(),
          locale: props.locale,
        }),
      );
    } catch (cause) {
      setError(toAppError(cause));
    } finally {
      setBusy(false);
    }
  };

  const accept = (suggestion: Suggestion) => {
    props.onValueChange(props.field.list ? [...current(), suggestion.id] : suggestion.id);
    const rest = (suggestions() ?? []).filter((item) => item.id !== suggestion.id);
    setSuggestions(props.field.list ? rest : []);
  };

  return (
    <Show when={available.isSuccess && available.data}>
      <Popover
        open={open()}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) void run();
        }}
      >
        <PopoverTrigger
          data-variant="ghost"
          data-size="sm"
          data-icon-only=""
          class="opacity-0 transition-opacity group-focus-within/field:opacity-100 group-hover/field:opacity-100 focus-visible:opacity-100 data-[open]:opacity-100"
          aria-label={t("taxonomyField.suggestTagsFor", { displayName: props.field.displayName })}
          title={t("common.suggestTags")}
        >
          <Icon name="sparkles" class="size-3.5" />
        </PopoverTrigger>
        <PopoverContent class="flex w-96 flex-col gap-2.5 p-2 text-start">
          <PopoverTitle class="flex items-center gap-2 px-1.5 pt-1 text-[0.8125rem] font-semibold">
            <Icon name="sparkles" class="size-3.5 text-brand" />
            <Trans
              message="taxonomyField.suggestedTags"
              values={{ displayName: props.field.displayName }}
              tags={{
                span: (children) => <span class="truncate font-normal text-muted">{children}</span>,
              }}
            />
          </PopoverTitle>
          <Switch>
            <Match when={busy()}>
              <p class="m-0 flex items-center gap-2 px-1.5 py-2 text-sm text-muted" role="status">
                <SpinnerIcon class="size-3.5 text-brand" />
                {t("taxonomyField.readingTheEntry")}
              </p>
            </Match>
            <Match when={error()}>
              {/* AI budgets (components/usage): a used-up budget says when it resets. */}
              {(failure) => <AiLimitNotice error={failure()} class="mx-1.5" />}
            </Match>
            <Match when={suggestions()}>
              {(list) => (
                <Show
                  when={list().length > 0}
                  fallback={
                    <p class="m-0 px-1.5 py-2 text-sm text-muted">
                      {t("taxonomyField.noMoreTermsFitThisEntry")}
                    </p>
                  }
                >
                  <ul
                    class="m-0 flex list-none flex-col gap-1 p-0"
                    aria-label={t("taxonomyField.suggestedTerms")}
                  >
                    <For each={list()}>
                      {(suggestion) => (
                        <li class="flex items-start gap-2.5 rounded-md p-2 ring-1 ring-line ring-inset">
                          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span class="truncate text-[0.8125rem] font-medium">
                              {suggestion.path}
                            </span>
                            <span class="text-xs text-muted">{suggestion.reason}</span>
                          </span>
                          <Button size="sm" onClick={() => accept(suggestion)}>
                            {props.field.list ? t("common.add") : t("common.use")}
                          </Button>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
              )}
            </Match>
          </Switch>
          <div class="flex justify-end">
            <Button variant="ghost" size="sm" disabled={busy()} onClick={() => void run()}>
              {t("taxonomyField.suggestAgain")}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </Show>
  );
}

/** A taxonomy value in a table cell: each term's path, "Guides › Setup". */
export function TaxonomyCellText(props: { field: FieldDef; value: unknown; locale: string }) {
  const tree = useTermTree(() => props.field.config?.taxonomyId);
  const text = () => {
    const current = tree();
    if (!current) return "";
    return termIdsOf(props.value)
      .map((id) => termPathText(current, id, props.locale))
      .join(", ");
  };
  return (
    <Show when={text()} fallback={<span class="text-muted/50">—</span>}>
      <span class="line-clamp-2 break-words" title={text()}>
        {text()}
      </span>
    </Show>
  );
}
