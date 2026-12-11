import type { CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { jsonLanguage, jsonParseLinter } from "@codemirror/lang-json";
import { linter } from "@codemirror/lint";
import type { Extension } from "@codemirror/state";
import { type EditorView, hoverTooltip } from "@codemirror/view";
import { getSchema, offsetToPos } from "cm6-graphql";
import { Kind, parse } from "graphql";
import { getHoverInformation } from "graphql-language-service";
import { t } from "~/i18n";

/** CodeMirror extensions of the playground's editors, beyond cm6-graphql's own. */

/**
 * Hover docs for the GraphQL editor: the type, arguments, description and deprecation of the
 * field, argument, type or enum value under the pointer, from the editor's schema.
 */
export const graphqlHover: Extension = hoverTooltip((view, pos) => {
  const schema = getSchema(view.state);
  if (!schema) return null;
  const info = getHoverInformation(
    schema,
    view.state.doc.toString(),
    offsetToPos(view.state.doc, pos),
    undefined,
    { useMarkdown: false },
  );
  const text = (Array.isArray(info) ? info : [info])
    .map((part) => (typeof part === "string" ? part : part.value))
    .join("\n")
    .trim();
  if (!text) return null;
  const word = view.state.wordAt(pos);
  return {
    pos: word?.from ?? pos,
    end: word?.to ?? pos,
    above: true,
    create: () => {
      const [signature = "", ...rest] = text.split("\n");
      const dom = document.createElement("div");
      dom.className = "max-w-md px-3 py-2 text-xs leading-relaxed";
      const code = dom.appendChild(document.createElement("code"));
      code.className = "block font-mono break-words";
      code.textContent = signature;
      const description = rest.join("\n").trim();
      if (description) {
        const body = dom.appendChild(document.createElement("p"));
        body.className = "m-0 mt-1.5 whitespace-pre-wrap opacity-80";
        body.textContent = description;
      }
      return { dom };
    },
  };
});

const jsonLint = linter((view: EditorView) =>
  // An empty editor means "none", not a syntax error.
  view.state.doc.toString().trim() ? jsonParseLinter()(view) : [],
);

/** A completion source offering `"name": ` for each of `names()` where a JSON key starts. */
const keyCompletions =
  (names: () => { label: string; detail?: string }[]) =>
  (context: CompletionContext): CompletionResult | null => {
    const typed = context.matchBefore(/"[\w$-]*/);
    if (!typed && !context.explicit) return null;
    const quoted = typed !== null;
    return {
      from: typed?.from ?? context.pos,
      options: names().map(({ label, detail }) => ({
        label: quoted ? `"${label}` : `"${label}"`,
        apply: `"${label}": `,
        ...(detail ? { detail } : {}),
        type: "property",
      })),
      validFor: /^"[\w$-]*$/,
    };
  };

/** The variables editor: JSON errors, and completion of the query's declared variables. */
export function variablesExtensions(query: () => string): Extension[] {
  const declared = () => {
    try {
      return parse(query()).definitions.flatMap((definition) =>
        definition.kind === Kind.OPERATION_DEFINITION
          ? (definition.variableDefinitions ?? []).map((variable) => ({
              label: variable.variable.name.value,
              detail: query().slice(variable.type.loc?.start, variable.type.loc?.end),
            }))
          : [],
      );
    } catch {
      return [];
    }
  };
  return [jsonLint, jsonLanguage.data.of({ autocomplete: keyCompletions(declared) })];
}

const KNOWN_HEADERS = [
  {
    get label() {
      return t("playgroundEditors.tesseraLocales");
    },
    get detail() {
      return t("playgroundEditors.localeChainEGDeEn");
    },
  },
  {
    get label() {
      return t("playgroundEditors.xTesseraStega");
    },
    get detail() {
      return t("playgroundEditors.text1StegaEncodeTextFields");
    },
  },
  {
    get label() {
      return t("playgroundEditors.xTesseraSourceMap");
    },
    get detail() {
      return t("playgroundEditors.text1AddAContentSourceMap");
    },
  },
  {
    get label() {
      return t("playgroundEditors.xTesseraProject");
    },
    get detail() {
      return t("playgroundEditors.projectSlugWithoutAToken");
    },
  },
  {
    get label() {
      return t("playgroundEditors.xTesseraEnvironment");
    },
    get detail() {
      return t("playgroundEditors.environmentWithoutAToken");
    },
  },
  {
    get label() {
      return t("playgroundEditors.ifNoneMatch");
    },
    get detail() {
      return t("playgroundEditors.anEtagAnswers304WhenUnchanged");
    },
  },
];

/** The headers editor: JSON errors, and completion of the API's own headers. */
export const headersExtensions: Extension[] = [
  jsonLint,
  jsonLanguage.data.of({ autocomplete: keyCompletions(() => KNOWN_HEADERS) }),
];
