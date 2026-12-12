import { json } from "@codemirror/lang-json";
import type { Extension } from "@codemirror/state";
import { Button, Icon, IconButton } from "@tessera-cms/ui";
import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteLabel,
  AutocompleteList,
} from "@ui-sdk/solid/autocomplete";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { createMemo, For, Show } from "solid-js";
import { CodeEditor } from "~/components/CodeEditor";
import { t } from "~/i18n";
import { headersExtensions } from "./editors";
import { REST_METHODS, type RestRequest } from "./model";

/** A path the API serves, with what it does and the query parameters it takes. */
export interface RestSuggestion {
  method: string;
  path: string;
  summary: string;
  params?: string[];
}

const METHOD_TONES: Record<string, string> = {
  GET: "text-emerald-700 dark:text-emerald-300",
  POST: "text-indigo-700 dark:text-indigo-300",
  PUT: "text-amber-700 dark:text-amber-300",
  PATCH: "text-amber-700 dark:text-amber-300",
  DELETE: "text-red-700 dark:text-red-400",
};

const INPUT_CLASS =
  "h-8 w-full min-w-0 rounded-md border border-line bg-surface px-2 font-mono text-xs outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-brand";

/** Whether an OpenAPI path template like `/Posts/{id}` covers a typed path like `/Posts/abc`. */
const covers = (template: string, path: string) =>
  new RegExp(
    `^${template.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{[^}]+\}/g, "[^/]+")}$`,
  ).test(path.replace(/\/+$/, "") || "/");

/**
 * The REST consoles' request form: method, path with the API's own paths as suggestions (the
 * environment's OpenAPI document for the Content API), query parameters, headers and body.
 */
export function RestConsole(props: {
  /** Shown before the path, like `/rest/v1`. */
  base: string;
  rest: RestRequest;
  onChange: (rest: RestRequest) => void;
  headers: string;
  onHeaders: (headers: string) => void;
  suggestions: RestSuggestion[];
  /** Why there are no suggestions yet, if so. */
  suggestionsNote?: string | undefined;
  onRun: () => boolean;
  /** The playground's key bindings (run, prettify, save), for the editors here. */
  shortcuts: Extension;
}) {
  const set = (patch: Partial<RestRequest>) => props.onChange({ ...props.rest, ...patch });
  const matched = createMemo(() =>
    props.suggestions.find(
      (suggestion) =>
        suggestion.method === props.rest.method && covers(suggestion.path, props.rest.path),
    ),
  );
  const unusedParams = () =>
    (matched()?.params ?? []).filter(
      (name) => !props.rest.params.some((pair) => pair.name === name),
    );
  const setParam = (index: number, patch: { name?: string; value?: string }) =>
    set({
      params: props.rest.params.map((pair, at) => (at === index ? { ...pair, ...patch } : pair)),
    });

  return (
    <div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div class="flex shrink-0 flex-col gap-3 p-3">
        <div class="flex min-w-0 items-end gap-2">
          <div class="w-24 shrink-0">
            <Select<string>
              value={props.rest.method}
              onValueChange={(next) => typeof next === "string" && set({ method: next })}
            >
              <SelectTrigger
                aria-label={t("restConsole.method")}
                class={`h-8 w-full gap-1 px-2 font-mono text-xs font-semibold ${METHOD_TONES[props.rest.method] ?? ""}`}
              >
                <SelectValue />
                <Icon name="chevronDown" class="ms-auto size-3 shrink-0 text-muted" />
              </SelectTrigger>
              <SelectContent>
                <For each={REST_METHODS}>
                  {(method) => <SelectItem value={method}>{method}</SelectItem>}
                </For>
              </SelectContent>
            </Select>
          </div>
          <Autocomplete
            value={props.rest.path}
            onValueChange={(value, details) => {
              // A chosen suggestion is "METHOD /path": it sets both.
              const [method, path] = details.item ? String(details.item.value).split(" ") : [];
              if (method && path) set({ method, path });
              else set({ path: value });
            }}
            onSubmit={() => props.onRun()}
          >
            <div class="flex min-w-0 flex-1 flex-col">
              <AutocompleteLabel class="sr-only">{t("common.path")}</AutocompleteLabel>
              <div class="flex min-w-0 items-center rounded-md border border-line bg-surface focus-within:ring-2 focus-within:ring-brand">
                <span class="shrink-0 ps-2 font-mono text-xs text-muted" aria-hidden="true">
                  {props.base}
                </span>
                <AutocompleteInput
                  placeholder="/"
                  spellcheck={false}
                  class="h-8 min-w-0 flex-1 border-0 bg-transparent px-1 font-mono text-xs outline-none"
                />
              </div>
            </div>
            <AutocompleteContent class="max-h-72 w-[min(32rem,calc(100vw-2rem))] overflow-y-auto">
              <AutocompleteList>
                <For each={props.suggestions}>
                  {(suggestion) => (
                    <AutocompleteItem
                      value={`${suggestion.method} ${suggestion.path}`}
                      label={suggestion.path}
                      class="flex min-w-0 items-baseline gap-2"
                    >
                      <span
                        class={`w-12 shrink-0 font-mono text-[11px] font-semibold ${METHOD_TONES[suggestion.method] ?? ""}`}
                      >
                        {suggestion.method}
                      </span>
                      <span class="shrink-0 font-mono text-xs">{suggestion.path}</span>
                      <span class="min-w-0 truncate text-xs text-muted">{suggestion.summary}</span>
                    </AutocompleteItem>
                  )}
                </For>
              </AutocompleteList>
            </AutocompleteContent>
          </Autocomplete>
        </div>
        <Show when={props.suggestionsNote ?? matched()?.summary}>
          {(note) => <p class="m-0 text-xs text-muted">{note()}</p>}
        </Show>

        <fieldset class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend class="mb-1.5 p-0 text-xs font-semibold tracking-wide text-muted uppercase">
            {t("restConsole.queryParameters")}
          </legend>
          <For each={props.rest.params} keyed={false}>
            {(pair, index) => (
              <div class="flex min-w-0 items-center gap-1.5">
                <input
                  aria-label={t("restConsole.parameterName")}
                  value={pair().name}
                  onInput={(event) => setParam(index, { name: event.currentTarget.value })}
                  placeholder="name"
                  spellcheck={false}
                  class={`${INPUT_CLASS} max-w-40`}
                />
                <input
                  aria-label={t("restConsole.valueOf", {
                    name: pair().name || t("restConsole.theParameter"),
                  })}
                  value={pair().value}
                  onInput={(event) => setParam(index, { value: event.currentTarget.value })}
                  placeholder="value"
                  spellcheck={false}
                  class={INPUT_CLASS}
                />
                <IconButton
                  icon="x"
                  label={t("restConsole.remove", {
                    name: pair().name || t("restConsole.theParameter"),
                  })}
                  variant="ghost"
                  size="sm"
                  onClick={() => set({ params: props.rest.params.filter((_, at) => at !== index) })}
                />
              </div>
            )}
          </For>
          <div class="flex min-w-0 flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => set({ params: [...props.rest.params, { name: "", value: "" }] })}
            >
              <Icon name="plus" />
              {t("restConsole.addParameter")}
            </Button>
            <For each={unusedParams()}>
              {(name) => (
                <button
                  type="button"
                  class="rounded-md border border-dashed border-line px-1.5 py-0.5 font-mono text-[11px] text-muted outline-none hover:border-solid hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
                  aria-label={t("restConsole.addTheParameter", { name })}
                  onClick={() => set({ params: [...props.rest.params, { name, value: "" }] })}
                >
                  {name}
                </button>
              )}
            </For>
          </div>
        </fieldset>
      </div>

      <section
        aria-label={t("common.headers")}
        class="flex min-h-32 shrink-0 flex-col border-t border-line"
      >
        <h3 class="m-0 px-3 pt-2 text-xs font-semibold tracking-wide text-muted uppercase">
          {t("common.headers")}
        </h3>
        <CodeEditor
          label={t("common.headers")}
          class="min-h-24 flex-1"
          value={props.headers}
          onChange={props.onHeaders}
          extensions={[props.shortcuts, json(), ...headersExtensions]}
        />
      </section>
      <Show when={props.rest.method !== "GET"}>
        <section
          aria-label={t("common.body")}
          class="flex min-h-48 flex-1 flex-col border-t border-line"
        >
          <h3 class="m-0 px-3 pt-2 text-xs font-semibold tracking-wide text-muted uppercase">
            {t("common.body")}
          </h3>
          <CodeEditor
            label={t("common.body")}
            class="min-h-40 flex-1"
            value={props.rest.body}
            onChange={(body) => set({ body })}
            extensions={[props.shortcuts, json()]}
          />
        </section>
      </Show>
    </div>
  );
}
