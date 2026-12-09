import { json } from "@codemirror/lang-json";
import type { JSX } from "@solidjs/web";
import type { RemoteRequest } from "@tessera/core";
import { SelectField, TextField } from "@tessera/ui";
import { graphqlLanguageSupport } from "cm6-graphql";
import { For, Show } from "solid-js";
import { CodeEditor } from "~/components/CodeEditor";
import { toAppError } from "~/lib/errors";

/** The issues a VALIDATION_FAILED error lists (`details.issues`), else its message. */
export function issuesOf(error: unknown): string[] {
  const appError = toAppError(error);
  const details = appError.details;
  if (typeof details === "object" && details !== null && "issues" in details) {
    const issues: unknown = details.issues;
    if (Array.isArray(issues)) return issues.map(String);
  }
  return [appError.message];
}

/**
 * Shared parts of the remote content screens (docs/REMOTE-CONTENT.md): the request editor of a
 * remote field, an external type or a top-level field, a code panel and a JSON viewer.
 */

export type RemoteKind = "rest" | "graphql";

/** The object type names an SDL declares, in order (the settings drawer's type pickers). */
export const sdlTypeNames = (sdl: string): string[] =>
  [...sdl.matchAll(/^\s*type\s+([A-Za-z_]\w*)/gm)].flatMap((match) => (match[1] ? [match[1]] : []));

/** A request that starts a new remote field, external search or top-level field. */
export const starterRequest = (kind: RemoteKind, path: string, query: string): RemoteRequest =>
  kind === "rest" ? { method: "GET", path } : { query, variables: "{}" };

const CODE_SIZES = {
  sm: "[&_.cm-content]:min-h-16 [&_.cm-scroller]:max-h-56! [&_.cm-scroller]:overflow-y-auto!",
  lg: "[&_.cm-content]:min-h-72 [&_.cm-scroller]:max-h-[32rem]! [&_.cm-scroller]:overflow-y-auto!",
};

/** A labelled code editor in a bordered panel that grows with its text. */
export function CodeField(props: {
  label: string;
  description?: JSX.Element;
  value: string;
  onChange?: (value: string) => void;
  language: "json" | "graphql";
  readOnly?: boolean;
  size?: keyof typeof CODE_SIZES;
}) {
  return (
    <div class="flex min-w-0 flex-col gap-1.5">
      <span class="text-sm font-medium">{props.label}</span>
      <div class="overflow-hidden rounded-lg border border-line bg-surface shadow-xs focus-within:border-brand">
        <CodeEditor
          label={props.label}
          value={props.value}
          onChange={props.onChange}
          readOnly={props.readOnly}
          extensions={[props.language === "json" ? json() : graphqlLanguageSupport()]}
          class={CODE_SIZES[props.size ?? "sm"]}
        />
      </div>
      <Show when={props.description}>
        <p class="m-0 text-xs text-muted">{props.description}</p>
      </Show>
    </div>
  );
}

/**
 * Edits one request: REST method, path and body, or a GraphQL query and variables; then the
 * result path. `label` prefixes each control's name ("Search path") so several fit one form.
 */
export function RequestEditor(props: {
  kind: RemoteKind;
  value: RemoteRequest;
  onChange: (request: RemoteRequest) => void;
  label?: string;
  /** The placeholders this request can use, e.g. `{{doc.slug}}`. */
  hint?: JSX.Element;
}) {
  const name = (control: string) =>
    props.label ? `${props.label} ${control.toLowerCase()}` : control;
  // Empty templates are left out: the backend treats absent and empty alike.
  const set = (patch: Partial<RemoteRequest>) => {
    const next = { ...props.value, ...patch };
    props.onChange({
      ...(next.method ? { method: next.method } : {}),
      ...(next.path ? { path: next.path } : {}),
      ...(next.body ? { body: next.body } : {}),
      ...(next.query ? { query: next.query } : {}),
      ...(next.variables ? { variables: next.variables } : {}),
      ...(next.resultPath ? { resultPath: next.resultPath } : {}),
    });
  };
  return (
    <div class="flex min-w-0 flex-col gap-3">
      <Show
        when={props.kind === "rest"}
        fallback={
          <>
            <CodeField
              label={name("Query")}
              language="graphql"
              value={props.value.query ?? ""}
              onChange={(query) => set({ query })}
            />
            <CodeField
              label={name("Variables")}
              language="json"
              value={props.value.variables ?? ""}
              onChange={(variables) => set({ variables })}
              description='A JSON template. "{{doc.price}}" as a whole string keeps the value&apos;s type.'
            />
          </>
        }
      >
        <div class="grid grid-cols-[minmax(7.5rem,max-content)_minmax(0,1fr)] gap-3">
          <SelectField
            label={name("Method")}
            options={[
              { value: "GET", label: "GET" },
              { value: "POST", label: "POST" },
            ]}
            value={props.value.method ?? "GET"}
            onValueChange={(method) => set({ method: method === "POST" ? "POST" : "GET" })}
          />
          <TextField
            label={name("Path")}
            placeholder="/products/{{doc.sku}}"
            value={props.value.path ?? ""}
            onValueChange={(path) => set({ path })}
          />
        </div>
        <Show when={props.value.method === "POST"}>
          <CodeField
            label={name("Body")}
            language="json"
            value={props.value.body ?? ""}
            onChange={(body) => set({ body })}
          />
        </Show>
      </Show>
      <TextField
        label={name("Result path")}
        description="A dot path to the value, e.g. items or data.edges[].node; empty for the whole response."
        placeholder="The whole response"
        value={props.value.resultPath ?? ""}
        onValueChange={(resultPath) => set({ resultPath })}
      />
      <Show when={props.hint}>
        <div class="text-xs text-muted">{props.hint}</div>
      </Show>
    </div>
  );
}

/** Placeholders as small code chips, for request hints. */
export function PlaceholderList(props: { placeholders: readonly string[] }) {
  return (
    <span class="inline-flex flex-wrap items-center gap-1">
      <For each={props.placeholders}>
        {(placeholder) => (
          <code class="rounded bg-canvas px-1 py-px font-mono text-[11px] text-ink ring-1 ring-line ring-inset">
            {placeholder}
          </code>
        )}
      </For>
    </span>
  );
}

const MAX_ITEMS = 50;

/** The key/value pairs of an object or list, or null for a scalar. */
function entriesOf(value: unknown): [string, unknown][] | null {
  if (Array.isArray(value))
    return value.slice(0, MAX_ITEMS).map((item, index) => [`${index}`, item]);
  if (typeof value === "object" && value !== null) return Object.entries(value);
  return null;
}

function Scalar(props: { value: unknown }) {
  return (
    <Show
      when={typeof props.value === "string"}
      fallback={
        <span
          class={`font-mono ${props.value === null || props.value === undefined ? "text-muted" : "text-indigo-600 dark:text-indigo-300"}`}
        >
          {props.value === undefined ? "null" : JSON.stringify(props.value)}
        </span>
      }
    >
      <span class="break-words">{String(props.value)}</span>
    </Show>
  );
}

/**
 * Remote data as a compact key/value tree: nested objects and lists fold, the first level open.
 * Lists show their first 50 items.
 */
export function JsonTree(props: { value: unknown; depth?: number }) {
  const depth = () => props.depth ?? 0;
  return (
    <Show when={entriesOf(props.value)} fallback={<Scalar value={props.value} />}>
      {(items) => (
        <Show
          when={items().length > 0}
          fallback={
            <span class="font-mono text-muted">{Array.isArray(props.value) ? "[]" : "{}"}</span>
          }
        >
          <dl class="m-0 grid grid-cols-[minmax(5rem,max-content)_minmax(0,1fr)] gap-x-4 gap-y-1 text-xs">
            <For each={items()}>
              {([key, item]) => (
                <>
                  <dt class="max-w-48 truncate font-mono text-muted" title={key}>
                    {key}
                  </dt>
                  <dd class="m-0 min-w-0">
                    <Show when={entriesOf(item)} fallback={<Scalar value={item} />}>
                      {(nested) => (
                        <details open={depth() < 1} class="group/tree">
                          <summary class="cursor-pointer text-muted select-none hover:text-ink">
                            {Array.isArray(item)
                              ? `${item.length} ${item.length === 1 ? "item" : "items"}`
                              : `${nested().length} ${nested().length === 1 ? "field" : "fields"}`}
                          </summary>
                          <div class="mt-1 mb-1.5 border-l border-line pl-3">
                            <JsonTree value={item} depth={depth() + 1} />
                          </div>
                        </details>
                      )}
                    </Show>
                  </dd>
                </>
              )}
            </For>
          </dl>
        </Show>
      )}
    </Show>
  );
}

/** An outcome's JSON text (`previewField`, `testRequest`) as a tree; truncated text stays text. */
export function OutcomeData(props: { text: string | undefined }) {
  const parsed = (): { value: unknown } | null => {
    try {
      return { value: JSON.parse(props.text ?? "null") };
    } catch {
      return null;
    }
  };
  return (
    <Show
      when={parsed()}
      fallback={<pre class="m-0 font-mono text-xs whitespace-pre-wrap">{props.text}</pre>}
    >
      {(current) => <JsonTree value={current().value} />}
    </Show>
  );
}
