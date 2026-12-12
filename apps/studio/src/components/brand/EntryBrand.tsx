import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexAction } from "@tessera-cms/convex-solid";
import {
  applyEntryBrandFix,
  type BrandFix,
  type BrandIssue,
  type BrandKit,
  type BrandLinter,
  brandInstructions,
  createBrandLinter,
  type EntryBrandIssue,
  entryTexts,
  type FieldDef,
  findBrandText,
  isComponentValue,
  lintEntry,
  type ModelDef,
  plainBrandText,
  resolveBrandKit,
} from "@tessera-cms/core";
import { Badge, Button, Card, Icon } from "@tessera-cms/ui";
import { toast } from "@ui-sdk/solid/toast";
import {
  type Accessor,
  createContext,
  createEffect,
  createMemo,
  createSignal,
  For,
  Show,
  useContext,
} from "solid-js";
import type { FormValues } from "~/components/entries/formValues";
import { BRAND_SELECT_EVENT } from "~/components/richtext/brandLint";
import { SpinnerIcon } from "~/components/Spinner";
import { useAiErrorToast } from "~/components/usage/AiLimitNotice";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";

/**
 * The brand kit in the entry editor (WF-06): the form's text checked live against the
 * environment's brand kit, for the locale being edited. Text fields list their issues below the
 * field, rich text underlines them, and the sidebar's Brand card lists them all with quick fixes
 * and "Check with AI". Fixes go through the form like typing does, so autosave saves them.
 */

export interface EntryBrand {
  kit: Accessor<BrandKit | null>;
  /** The linter for the kit and locale; null until the kit has loaded. */
  linter: Accessor<BrandLinter | null>;
  issues: Accessor<EntryBrandIssue[]>;
  model: () => ModelDef;
  values: () => FormValues;
  locale: () => string;
  setKit: (kit: BrandKit) => void;
  /** Applies a fix through the form; false when the text has changed since. */
  fix: (issue: BrandFix & { path: string }) => boolean;
  /**
   * Whether the text at a lint path (`title`, `blocks[0].heading`) is this locale's own, not a
   * fallback locale's shown in its place: only own text is checked.
   */
  own: (path: string) => boolean;
  /** Scrolls to the issue's text and selects it. */
  reveal: (issue: Pick<EntryBrandIssue, "path" | "from" | "to" | "block">) => void;
}

export const EntryBrandContext = createContext<EntryBrand | null>(null);

/** The editor's brand kit state; null outside the entry editor. */
export const useEntryBrand = () => useContext(EntryBrandContext);

export function createEntryBrand(options: {
  model: () => ModelDef;
  values: () => FormValues;
  locale: () => string;
  setValue: (apiId: string, value: unknown) => void;
  /** A top-level field showing a fallback locale's value. */
  inheritedField?: (apiId: string) => boolean;
  /** A localized field inside a shared block showing a fallback locale's value. */
  inheritedInner?: (itemId: string, apiId: string, value: unknown) => boolean;
}): EntryBrand {
  const workspace = useWorkspace();
  const [kit, setKit] = createSignal<BrandKit | null>(null);
  const linter = createMemo(() => {
    const current = kit();
    return current ? createBrandLinter(current, options.locale()) : null;
  });
  const own = (path: string) => {
    const steps = [...path.matchAll(/([^.[\]]+)(?:\[(\d+)\])?/g)];
    let values: Record<string, unknown> = options.values();
    let itemId: string | null = null;
    for (const [index, step] of steps.entries()) {
      const apiId = step[1] ?? "";
      const current = values[apiId];
      const value =
        step[2] === undefined
          ? current
          : Array.isArray(current)
            ? current[Number(step[2])]
            : undefined;
      if (index === steps.length - 1) {
        return itemId === null
          ? !options.inheritedField?.(apiId)
          : !options.inheritedInner?.(itemId, apiId, value);
      }
      // A block without an id is new: everything in it is this locale's.
      if (!isComponentValue(value) || typeof value.id !== "string") return true;
      itemId = value.id;
      values = value.data;
    }
    return true;
  };
  const issues = createMemo(() => {
    const current = linter();
    return current && !current.empty
      ? lintEntry(options.model(), workspace().snapshot, options.values(), current).filter(
          (issue) => own(issue.path),
        )
      : [];
  });
  return {
    kit,
    linter,
    issues,
    own,
    model: options.model,
    values: options.values,
    locale: options.locale,
    setKit,
    fix: (issue) => {
      const fixed = applyEntryBrandFix(options.values(), issue);
      if (!fixed) return false;
      options.setValue(fixed.apiId, fixed.value);
      return true;
    },
    reveal: (issue) => {
      const path = CSS.escape(issue.path);
      const editor = document.querySelector(`[data-brand-path="${path}"]`);
      if (editor) {
        editor.dispatchEvent(
          new CustomEvent(BRAND_SELECT_EVENT, {
            detail: { block: issue.block ?? 0, from: issue.from, to: issue.to },
          }),
        );
        return;
      }
      const input = document.querySelector(`[name="${path}"]`);
      if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) {
        input.scrollIntoView({ block: "center", behavior: "smooth" });
        input.focus({ preventScroll: true });
        input.setSelectionRange(issue.from, issue.to);
      }
    },
  };
}

/** Hands the environment's brand kit to the editor as it loads and changes. */
export function BrandKitFeed(props: { brand: EntryBrand }) {
  const workspace = useWorkspace();
  const kit = useQuery(() =>
    convexQuery(api.brandKit.get, { environmentId: workspace().environment._id }),
  );
  createEffect(
    () => kit.data,
    (data) => {
      props.brand.setKit(data);
    },
  );
  return null;
}

const DOT_CLASSES = {
  error: "bg-red-500",
  warning: "bg-amber-500",
} as const;

/** Below a text field: its brand issues (and its components' fields'), with quick fixes. */
export function FieldBrandIssues(props: { field: FieldDef }) {
  const brand = useEntryBrand();
  const issues = () =>
    brand
      ?.issues()
      .filter((issue) => issue.field === props.field.apiId && issue.fieldType !== "richText") ?? [];
  return (
    <Show when={brand}>
      {(current) => (
        <Show when={issues().length > 0}>
          <ul
            class="m-0 mt-2 flex list-none flex-col gap-1 p-0 text-xs"
            aria-label={t("entryBrand.brandIssuesIn", { displayName: props.field.displayName })}
          >
            <For each={issues().slice(0, 3)}>
              {(issue) => <IssueLine issue={issue} brand={current()} />}
            </For>
            <Show when={issues().length > 3}>
              <li class="text-muted">
                {t("entryBrand.moreInTheBrandCard", { value: issues().length - 3 })}
              </li>
            </Show>
          </ul>
        </Show>
      )}
    </Show>
  );
}

/**
 * One issue: what's wrong (jumps to it) and its quick fix. With `label` (the field's name) it's
 * a row of the Brand card; without, a line below the field.
 */
function IssueLine(props: { issue: EntryBrandIssue; brand: EntryBrand; label?: string }) {
  const fix = () => {
    if (!props.brand.fix(props.issue)) toast(t("entryBrand.theTextHasChangedCheckIt"));
  };
  return (
    <li class={`flex items-start gap-2 ${props.label ? "px-4 py-2.5" : ""}`}>
      <span
        aria-hidden="true"
        class={`mt-1.5 size-1.5 shrink-0 rounded-full ${DOT_CLASSES[props.issue.severity]}`}
      />
      <button
        type="button"
        class="min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-start text-muted hover:text-ink"
        title={t("entryBrand.showItInTheField")}
        onClick={() => props.brand.reveal(props.issue)}
      >
        <Show when={props.label}>
          {(label) => <span class="block text-xs text-muted">{label()}</span>}
        </Show>
        <span class={props.label ? "text-[0.8125rem] text-ink" : ""}>{props.issue.message}</span>
        <Show when={props.issue.rule === "sentenceLength" || props.issue.rule === "headingCase"}>
          <span class="mt-0.5 block truncate text-xs text-muted italic">“{props.issue.text}”</span>
        </Show>
      </button>
      <Show when={props.issue.suggestion !== undefined}>
        <Button
          size="sm"
          variant="ghost"
          class="h-6 shrink-0 px-1.5 text-xs"
          aria-label={t("entryBrand.replaceWith", {
            text: props.issue.text,
            suggestion: props.issue.suggestion,
          })}
          onClick={fix}
        >
          <Icon name="check" class="size-3" />
          {t("entryBrand.fix")}
        </Button>
      </Show>
    </li>
  );
}

interface AiSuggestion {
  path: string;
  quote: string;
  message: string;
  suggestion: string;
}

/**
 * The sidebar's Brand card: every issue in the entry, grouped by field, with jump-to-text and
 * quick fixes; and "Check with AI" for the kit's voice and free-text rules.
 */
export function BrandCard() {
  const brand = useEntryBrand();
  return <Show when={brand}>{(current) => <BrandCardBody brand={current()} />}</Show>;
}

function BrandCardBody(props: { brand: EntryBrand }) {
  const workspace = useWorkspace();
  const check = useConvexAction(api.brandKit.checkWithAi);
  // AI budgets (components/usage): refusals say when they reset.
  const aiError = useAiErrorToast();
  const [checking, setChecking] = createSignal(false);
  const [suggestions, setSuggestions] = createSignal<AiSuggestion[] | null>(null);
  const canWrite = () => workspace().permissions.includes("content:update");
  // The card shows once the kit says anything for this locale.
  const active = () => {
    const kit = props.brand.kit();
    return kit !== null && brandInstructions(kit, props.brand.locale()) !== "";
  };
  const hasRules = () => {
    const kit = props.brand.kit();
    if (!kit) return false;
    const resolved = resolveBrandKit(kit, props.brand.locale());
    return (
      resolved.rules.length > 0 ||
      resolved.dos.length > 0 ||
      resolved.donts.length > 0 ||
      Boolean(resolved.voice.trim())
    );
  };
  const texts = () =>
    entryTexts(props.brand.model(), workspace().snapshot, props.brand.values()).filter((text) =>
      props.brand.own(text.path),
    );
  const labelOf = (path: string) => texts().find((text) => text.path === path)?.label ?? path;
  const errors = () => props.brand.issues().filter((issue) => issue.severity === "error").length;

  const runCheck = async () => {
    setChecking(true);
    try {
      const found = await check({
        environmentId: workspace().environment._id,
        locale: props.brand.locale(),
        texts: texts().map((text) => ({
          path: text.path,
          label: text.label,
          text: plainBrandText(text.value),
        })),
      });
      setSuggestions(found);
      if (found.length === 0) toast(t("entryBrand.theAiFoundNothingToChange"));
    } catch (cause) {
      aiError(t("entryBrand.couldntCheckTheEntry"), cause);
    } finally {
      setChecking(false);
    }
  };

  const applySuggestion = (suggestion: AiSuggestion) => {
    const text = texts().find((candidate) => candidate.path === suggestion.path);
    const range = text ? findBrandText(text.value, suggestion.quote) : null;
    if (
      !range ||
      !props.brand.fix({ ...range, path: suggestion.path, suggestion: suggestion.suggestion })
    ) {
      toast(t("entryBrand.theTextHasChangedOrSpans"));
      return;
    }
    setSuggestions(suggestions()?.filter((other) => other !== suggestion) ?? null);
  };

  return (
    <Show when={active()}>
      <Card
        title={t("entryBrand.brand")}
        flush
        actions={
          <>
            <Show when={props.brand.issues().length > 0}>
              <Badge tone={errors() > 0 ? "danger" : "warning"}>
                {props.brand.issues().length}
              </Badge>
            </Show>
            <Show when={hasRules() && canWrite()}>
              <Button
                size="sm"
                variant="ghost"
                disabled={checking()}
                onClick={() => void runCheck()}
              >
                <Show when={checking()} fallback={<Icon name="sparkles" class="size-3.5" />}>
                  <SpinnerIcon class="size-3.5" />
                </Show>
                {t("entryBrand.checkWithAi")}
              </Button>
            </Show>
          </>
        }
      >
        <Show
          when={props.brand.issues().length > 0}
          fallback={
            <p class="m-0 flex items-center gap-2 px-4 py-3 text-[0.8125rem] text-muted">
              <Icon name="circleCheck" class="size-4 text-emerald-600 dark:text-emerald-400" />
              {t("entryBrand.followsTheBrandKitsChecks")}
            </p>
          }
        >
          <ul
            class="m-0 flex max-h-96 list-none flex-col divide-y divide-line overflow-y-auto p-0"
            aria-label={t("entryBrand.brandIssues")}
          >
            <For each={props.brand.issues()}>
              {(issue) => (
                <IssueLine issue={issue} brand={props.brand} label={labelOf(issue.path)} />
              )}
            </For>
          </ul>
        </Show>
        <Show when={suggestions()?.length}>
          <section class="border-t border-line" aria-labelledby="brand-ai-heading">
            <h3
              id="brand-ai-heading"
              class="m-0 flex items-center gap-1.5 px-4 pt-3 text-xs font-semibold text-muted"
            >
              <Icon name="sparkles" class="size-3 text-brand" />
              {t("entryBrand.aiSuggestions")}
            </h3>
            <ul class="m-0 flex list-none flex-col divide-y divide-line p-0">
              <For each={suggestions() ?? []}>
                {(suggestion) => (
                  <li class="flex flex-col gap-1.5 px-4 py-3 text-[0.8125rem]">
                    <span class="text-xs text-muted">{labelOf(suggestion.path)}</span>
                    <span>{suggestion.message}</span>
                    <span class="rounded-md bg-canvas px-2 py-1.5 text-xs ring-1 ring-line ring-inset">
                      <del class="text-red-700 dark:text-red-300">{suggestion.quote}</del>{" "}
                      <Icon name="arrowRight" class="inline size-3 text-muted" />{" "}
                      <ins class="text-emerald-700 no-underline dark:text-emerald-300">
                        {suggestion.suggestion}
                      </ins>
                    </span>
                    <span class="flex justify-end gap-1.5">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setSuggestions(
                            suggestions()?.filter((other) => other !== suggestion) ?? null,
                          )
                        }
                      >
                        {t("common.dismiss")}
                      </Button>
                      <Button size="sm" onClick={() => applySuggestion(suggestion)}>
                        {t("common.apply")}
                      </Button>
                    </span>
                  </li>
                )}
              </For>
            </ul>
          </section>
        </Show>
      </Card>
    </Show>
  );
}

/** Brand issues in a suggestion AI Assist made, before the person uses it. */
export function SuggestionBrandIssues(props: { text: string; markdown: boolean }) {
  const brand = useEntryBrand();
  const issues = (): BrandIssue[] =>
    brand?.linter()?.text(props.text, { markdown: props.markdown }) ?? [];
  return (
    <Show when={issues().length > 0}>
      <div
        role="status"
        class="flex flex-col gap-1 rounded-md bg-amber-50 px-2.5 py-2 text-xs text-amber-950 ring-1 ring-amber-300/70 ring-inset dark:bg-amber-400/10 dark:text-amber-100 dark:ring-amber-400/25"
      >
        <span class="flex items-center gap-1.5 font-medium">
          <Icon name="triangleAlert" class="size-3.5 text-amber-600 dark:text-amber-300" />
          {t("entryBrand.doesntFollowTheBrandKit")}
        </span>
        <ul class="m-0 flex list-disc flex-col gap-0.5 ps-5">
          <For each={issues()}>{(issue) => <li>{issue.message}</li>}</For>
        </ul>
      </div>
    </Show>
  );
}
