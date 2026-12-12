import { useConvexAction } from "@tessera-cms/convex-solid";
import type { FieldDef, ModelDef } from "@tessera-cms/core";
import { Button, Icon } from "@tessera-cms/ui";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/solid/popover";
import { createSignal, For, Match, Show, Switch } from "solid-js";
import { SuggestionBrandIssues } from "~/components/brand/EntryBrand";
import { SpinnerIcon } from "~/components/Spinner";
import { AiLimitNotice } from "~/components/usage/AiLimitNotice";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api } from "~/lib/convex";
import { type AppError, toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

type AssistAction =
  | "write"
  | "improve"
  | "shorten"
  | "expand"
  | "fixGrammar"
  | "seoTitle"
  | "seoDescription";

const FILLED: { action: AssistAction; label: string }[] = [
  {
    action: "improve",
    get label() {
      return t("assistMenu.improve");
    },
  },
  {
    action: "shorten",
    get label() {
      return t("assistMenu.shorten");
    },
  },
  {
    action: "expand",
    get label() {
      return t("common.expand");
    },
  },
  {
    action: "fixGrammar",
    get label() {
      return t("assistMenu.fixSpellingAndGrammar");
    },
  },
];
const ALWAYS: { action: AssistAction; label: string }[] = [
  {
    action: "seoTitle",
    get label() {
      return t("assistMenu.seoTitle");
    },
  },
  {
    action: "seoDescription",
    get label() {
      return t("assistMenu.seoDescription");
    },
  },
];

/** Fields AI Assist writes. */
export const ASSISTED_TYPES: Partial<Record<FieldDef["type"], true>> = {
  string: true,
  text: true,
  markdown: true,
};

/**
 * AI Assist for one field: pick what to do, read the suggestion, and use it or not. The entry's
 * other text fields are the model's context; nothing is saved until the person does. Text
 * fields get the writing actions; `onTranslate` adds "Translate from <language>", which the
 * editor reviews field by field (rich text gets only that).
 */
export function AssistMenu(props: {
  model: ModelDef;
  field: FieldDef;
  value: unknown;
  /** The entry's text values by field apiId, for context. */
  values: () => Record<string, unknown>;
  locale: string;
  onUse: (value: string) => void;
  /** The language translation starts from, e.g. "English", with `onTranslate`. */
  translateFrom?: string | undefined;
  onTranslate?: (() => void) | undefined;
}) {
  const workspace = useWorkspace();
  const suggest = useConvexAction(api.assist.suggest);
  const [open, setOpen] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [suggestion, setSuggestion] = createSignal<string | null>(null);
  const [error, setError] = createSignal<AppError | null>(null);
  const backToMenu = () => {
    setSuggestion(null);
    setError(null);
  };
  const current = () => (typeof props.value === "string" ? props.value : "");
  const actions = () =>
    ASSISTED_TYPES[props.field.type]
      ? [
          ...(current().trim()
            ? FILLED
            : [{ action: "write" as const, label: t("assistMenu.writeIt") }]),
          ...ALWAYS,
        ]
      : [];

  const run = async (action: AssistAction) => {
    backToMenu();
    setBusy(true);
    const context = Object.fromEntries(
      props.model.fields
        .filter((field) => field.apiId !== props.field.apiId)
        .flatMap((field) => {
          const value = props.values()[field.apiId];
          return typeof value === "string" && value.trim() ? [[field.displayName, value]] : [];
        }),
    );
    try {
      const text = await suggest({
        environmentId: workspace().environment._id,
        modelApiId: props.model.apiId,
        fieldApiId: props.field.apiId,
        action,
        value: current(),
        context,
        language:
          workspace().environment.locales.find((locale) => locale.code === props.locale)
            ?.displayName ?? props.locale,
        // Brand kit: the locale's overrides apply.
        locale: props.locale,
      });
      setSuggestion(text);
    } catch (cause) {
      setError(toAppError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Popover
      open={open()}
      onOpenChange={(next) => {
        if (next) backToMenu();
        setOpen(next);
      }}
    >
      {/* Shown while the field is hovered or focused (the editor's `group/field`), or open. */}
      <PopoverTrigger
        data-variant="ghost"
        data-size="sm"
        data-icon-only=""
        class="opacity-0 transition-opacity group-focus-within/field:opacity-100 group-hover/field:opacity-100 focus-visible:opacity-100 data-[open]:opacity-100"
        aria-label={t("assistMenu.aiAssistFor", { displayName: props.field.displayName })}
        title={t("assistMenu.aiAssist")}
      >
        <Icon name="sparkles" class="size-3.5" />
      </PopoverTrigger>
      <PopoverContent class="flex w-80 flex-col gap-2.5 p-2 text-start">
        <PopoverTitle class="flex items-center gap-2 px-1.5 pt-1 text-[0.8125rem] font-semibold">
          <Icon name="sparkles" class="size-3.5 text-brand" />
          <Trans
            message="assistMenu.aiAssist2"
            values={{ displayName: props.field.displayName }}
            tags={{
              span: (children) => <span class="truncate font-normal text-muted">{children}</span>,
            }}
          />
        </PopoverTitle>
        <Switch>
          <Match when={busy()}>
            <p class="flex items-center gap-2 px-1.5 py-2 text-sm text-muted" role="status">
              <SpinnerIcon class="size-3.5 text-brand" />
              {t("assistMenu.writing")}
            </p>
          </Match>
          <Match when={error()}>
            {(failure) => (
              <>
                {/* AI budgets (components/usage): a used-up budget says when it resets. */}
                <AiLimitNotice error={failure()} class="mx-1.5" />
                <div class="flex justify-end">
                  <Button variant="outline" size="sm" onClick={backToMenu}>
                    {t("assistMenu.back")}
                  </Button>
                </div>
              </>
            )}
          </Match>
          <Match when={suggestion()}>
            {(text) => (
              <>
                <p class="m-0 max-h-60 overflow-y-auto rounded-md bg-canvas p-2.5 text-sm whitespace-pre-wrap ring-1 ring-line ring-inset">
                  {text()}
                </p>
                {/* Brand kit: what the suggestion doesn't follow (components/brand). */}
                <SuggestionBrandIssues text={text()} markdown={props.field.type === "markdown"} />
                <div class="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={backToMenu}>
                    {t("assistMenu.back")}
                  </Button>
                  <Button
                    variant="solid"
                    size="sm"
                    onClick={() => {
                      props.onUse(text());
                      setOpen(false);
                    }}
                  >
                    {t("assistMenu.useIt")}
                  </Button>
                </div>
              </>
            )}
          </Match>
          <Match when>
            <div class="flex flex-col">
              <Show when={props.onTranslate}>
                {(translate) => (
                  <>
                    <button
                      type="button"
                      class="flex items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm transition-colors hover:bg-canvas"
                      onClick={() => {
                        setOpen(false);
                        translate()();
                      }}
                    >
                      <Icon name="globe" class="size-3.5 text-muted" />
                      {t("assistMenu.translateFrom", { translateFrom: props.translateFrom })}
                    </button>
                    <Show when={actions().length > 0}>
                      <span aria-hidden="true" class="mx-2 my-1 h-px bg-line" />
                    </Show>
                  </>
                )}
              </Show>
              <For each={actions()}>
                {(item) => (
                  <button
                    type="button"
                    class="rounded-md px-2 py-1.5 text-start text-sm transition-colors hover:bg-canvas"
                    onClick={() => void run(item.action)}
                  >
                    {item.label}
                  </button>
                )}
              </For>
            </div>
          </Match>
        </Switch>
      </PopoverContent>
    </Popover>
  );
}
