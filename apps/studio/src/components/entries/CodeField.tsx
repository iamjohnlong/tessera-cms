import { StreamLanguage, type StreamParser } from "@codemirror/language";
import { Compartment, type Extension } from "@codemirror/state";
import { placeholder } from "@codemirror/view";
import type { JSX } from "@solidjs/web";
import type { FieldDef } from "@tessera-cms/core";
import { CodeEditor } from "~/components/CodeEditor";
import { FieldFooter, FieldHeading, FieldName } from "./FieldInput";

/** A legacy CodeMirror mode as a language extension. */
const stream = (parser: StreamParser<unknown>) => StreamLanguage.define(parser);

/**
 * Highlighting per code language (FT-19). Each one loads when a field in that language is first
 * edited, so the dynamic imports pick the module at runtime, by the field's language.
 */
const LANGUAGES: Record<string, () => Promise<Extension>> = {
  javascript: async () => (await import("@codemirror/lang-javascript")).javascript(),
  jsx: async () => (await import("@codemirror/lang-javascript")).javascript({ jsx: true }),
  typescript: async () =>
    (await import("@codemirror/lang-javascript")).javascript({ typescript: true }),
  tsx: async () =>
    (await import("@codemirror/lang-javascript")).javascript({ jsx: true, typescript: true }),
  json: async () => (await import("@codemirror/lang-json")).json(),
  css: async () => (await import("@codemirror/lang-css")).css(),
  html: async () => (await import("@codemirror/lang-html")).html(),
  markdown: async () => (await import("@codemirror/lang-markdown")).markdown(),
  python: async () => (await import("@codemirror/lang-python")).python(),
  sql: async () => (await import("@codemirror/lang-sql")).sql(),
  yaml: async () => (await import("@codemirror/lang-yaml")).yaml(),
  graphql: async () => (await import("cm6-graphql")).graphqlLanguageSupport(),
  bash: async () => stream((await import("@codemirror/legacy-modes/mode/shell")).shell),
  c: async () => stream((await import("@codemirror/legacy-modes/mode/clike")).c),
  cpp: async () => stream((await import("@codemirror/legacy-modes/mode/clike")).cpp),
  csharp: async () => stream((await import("@codemirror/legacy-modes/mode/clike")).csharp),
  java: async () => stream((await import("@codemirror/legacy-modes/mode/clike")).java),
  kotlin: async () => stream((await import("@codemirror/legacy-modes/mode/clike")).kotlin),
  go: async () => stream((await import("@codemirror/legacy-modes/mode/go")).go),
  ruby: async () => stream((await import("@codemirror/legacy-modes/mode/ruby")).ruby),
  rust: async () => stream((await import("@codemirror/legacy-modes/mode/rust")).rust),
  swift: async () => stream((await import("@codemirror/legacy-modes/mode/swift")).swift),
  toml: async () => stream((await import("@codemirror/legacy-modes/mode/toml")).toml),
  dockerfile: async () =>
    stream((await import("@codemirror/legacy-modes/mode/dockerfile")).dockerFile),
};

/**
 * A code field (FT-19): the shared CodeEditor, highlighting the field's language once it has
 * loaded, under the field's label row. The value is the source text.
 */
export function CodeField(props: {
  field: FieldDef;
  path: string;
  value: string;
  onValueChange: (value: string) => void;
  locale: string;
  addon?: JSX.Element;
  inherited?: boolean | undefined;
  error?: string | undefined;
}) {
  const language = new Compartment();
  const code = () => props.field.config?.codeLanguage ?? "plaintext";
  return (
    <div class="flex min-w-0 flex-col gap-1.5">
      <FieldHeading
        field={props.field}
        locale={props.locale}
        inherited={props.inherited}
        addon={props.addon}
        label={
          <span class="flex items-center gap-2 text-sm font-medium">
            <FieldName field={props.field} />
            <span class="rounded bg-canvas px-1.5 py-px font-mono text-[11px] font-normal text-muted ring-1 ring-line ring-inset">
              {code()}
            </span>
          </span>
        }
      />
      <div
        class={`overflow-clip rounded-lg border bg-surface shadow-xs focus-within:border-[var(--ui-ring-border)] focus-within:ring-3 focus-within:ring-[var(--ui-ring)] ${
          props.error ? "border-red-400 dark:border-red-500/60" : "border-line"
        }`}
      >
        <CodeEditor
          label={props.field.displayName}
          class="max-h-[28rem] min-h-28"
          value={props.value}
          onChange={props.onValueChange}
          extensions={[
            language.of([]),
            ...(props.field.placeholder ? [placeholder(props.field.placeholder)] : []),
          ]}
          onView={(view) => {
            const load = LANGUAGES[code()];
            if (load)
              void load().then((extension) =>
                view.dispatch({ effects: language.reconfigure(extension) }),
              );
          }}
        />
      </div>
      <FieldFooter id={props.path} description={props.field.description} error={props.error} />
    </div>
  );
}
