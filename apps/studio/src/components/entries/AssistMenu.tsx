import { useConvexAction } from "@tessera/convex-solid";
import type { FieldDef, ModelDef } from "@tessera/core";
import { Button } from "@tessera/ui";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/solid/popover";
import { createSignal, For, Match, Switch } from "solid-js";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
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
  { action: "improve", label: "Improve" },
  { action: "shorten", label: "Shorten" },
  { action: "expand", label: "Expand" },
  { action: "fixGrammar", label: "Fix spelling and grammar" },
];
const ALWAYS: { action: AssistAction; label: string }[] = [
  { action: "seoTitle", label: "SEO title" },
  { action: "seoDescription", label: "SEO description" },
];

/** Fields AI Assist writes. */
export const ASSISTED_TYPES: Partial<Record<FieldDef["type"], true>> = {
  string: true,
  text: true,
  markdown: true,
};

/**
 * AI Assist for one text field: pick what to do, read the suggestion, and use it or not. The
 * entry's other text fields are the model's context; nothing is saved until the person does.
 */
export function AssistMenu(props: {
  model: ModelDef;
  field: FieldDef;
  value: unknown;
  /** The entry's text values by field apiId, for context. */
  values: () => Record<string, unknown>;
  locale: string;
  onUse: (value: string) => void;
}) {
  const workspace = useWorkspace();
  const suggest = useConvexAction(api.assist.suggest);
  const [open, setOpen] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [suggestion, setSuggestion] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const backToMenu = () => {
    setSuggestion(null);
    setError(null);
  };
  const current = () => (typeof props.value === "string" ? props.value : "");
  const actions = () => [
    ...(current().trim() ? FILLED : [{ action: "write" as const, label: "Write it" }]),
    ...ALWAYS,
  ];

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
      });
      setSuggestion(text);
    } catch (cause) {
      setError(toAppError(cause).message);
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
      <PopoverTrigger
        class="h-auto w-auto border-0 bg-transparent p-0 text-xs text-muted shadow-none hover:text-fg hover:underline"
        aria-label={`AI Assist for ${props.field.displayName}`}
      >
        ✦ AI
      </PopoverTrigger>
      <PopoverContent class="flex w-80 flex-col gap-2 p-3 text-left">
        <PopoverTitle class="text-sm font-semibold">
          AI Assist · {props.field.displayName}
        </PopoverTitle>
        <Switch>
          <Match when={busy()}>
            <p class="text-sm text-muted" role="status">
              Writing…
            </p>
          </Match>
          <Match when={error()}>
            {(message) => (
              <>
                <p class="text-sm text-red-600" role="alert">
                  {message()}
                </p>
                <Button variant="outline" onClick={backToMenu}>
                  Back
                </Button>
              </>
            )}
          </Match>
          <Match when={suggestion()}>
            {(text) => (
              <>
                <p class="rounded-md border border-line p-2 text-sm whitespace-pre-wrap">
                  {text()}
                </p>
                <div class="flex justify-end gap-2">
                  <Button variant="outline" onClick={backToMenu}>
                    Back
                  </Button>
                  <Button
                    variant="solid"
                    onClick={() => {
                      props.onUse(text());
                      setOpen(false);
                    }}
                  >
                    Use it
                  </Button>
                </div>
              </>
            )}
          </Match>
          <Match when>
            <div class="flex flex-col">
              <For each={actions()}>
                {(item) => (
                  <button
                    type="button"
                    class="rounded px-2 py-1.5 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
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
