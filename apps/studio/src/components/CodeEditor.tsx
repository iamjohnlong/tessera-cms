import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { basicSetup } from "codemirror";
import { createEffect, onSettled, untrack } from "solid-js";

/**
 * The editor's chrome, drawn from the Studio's theme variables so it follows light and dark
 * without reconfiguring. Syntax colours come from the `--cm-*` variables set on the host.
 */
const theme = EditorView.theme({
  "&": {
    height: "100%",
    fontSize: "13px",
    backgroundColor: "transparent",
    color: "var(--ui-foreground)",
  },
  ".cm-scroller": {
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
    lineHeight: "1.6",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-content": { caretColor: "var(--ui-foreground)", paddingBlock: "8px" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--ui-foreground)" },
  ".cm-gutters": {
    backgroundColor: "transparent",
    color: "var(--ui-muted-foreground)",
    border: "none",
    opacity: "0.7",
  },
  ".cm-lineNumbers .cm-gutterElement": { paddingInline: "12px 8px", minWidth: "36px" },
  ".cm-foldGutter .cm-gutterElement": { paddingInline: "2px" },
  ".cm-activeLine": { backgroundColor: "var(--cm-active-line)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--ui-foreground)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection":
    { backgroundColor: "var(--cm-selection) !important" },
  ".cm-matchingBracket, &.cm-focused .cm-matchingBracket": {
    backgroundColor: "var(--cm-selection)",
    outline: "none",
  },
  ".cm-selectionMatch": { backgroundColor: "var(--cm-selection)" },
  ".cm-searchMatch": { backgroundColor: "var(--cm-search)", outline: "none" },
  ".cm-tooltip": {
    border: "1px solid var(--ui-border)",
    borderRadius: "8px",
    backgroundColor: "var(--ui-background)",
    color: "var(--ui-foreground)",
    boxShadow: "var(--ui-shadow)",
    overflow: "hidden",
  },
  ".cm-tooltip-autocomplete > ul > li": { padding: "3px 8px" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--tessera-brand-soft)",
    color: "var(--ui-foreground)",
  },
  ".cm-completionDetail": { color: "var(--ui-muted-foreground)" },
  ".cm-panels": {
    backgroundColor: "var(--ui-background)",
    color: "var(--ui-foreground)",
    borderColor: "var(--ui-border)",
  },
  ".cm-foldPlaceholder": {
    backgroundColor: "var(--ui-muted)",
    border: "none",
    color: "var(--ui-muted-foreground)",
  },
});

const highlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.definitionKeyword, tags.operatorKeyword], color: "var(--cm-keyword)" },
  { tag: [tags.string, tags.special(tags.string)], color: "var(--cm-string)" },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: "var(--cm-number)" },
  { tag: [tags.propertyName, tags.attributeName], color: "var(--cm-property)" },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "var(--cm-type)" },
  { tag: [tags.variableName, tags.special(tags.variableName)], color: "var(--cm-variable)" },
  {
    tag: [tags.definition(tags.variableName), tags.function(tags.variableName)],
    color: "var(--cm-type)",
  },
  {
    tag: [tags.comment, tags.lineComment, tags.blockComment],
    color: "var(--cm-comment)",
    fontStyle: "italic",
  },
  { tag: [tags.punctuation, tags.bracket, tags.separator], color: "var(--cm-punctuation)" },
  { tag: tags.invalid, color: "var(--ui-destructive)" },
]);

/** Syntax colours for light and dark, as variables the highlight style reads. */
export const CODE_PALETTE =
  "[--cm-keyword:#7c3aed] [--cm-string:#047857] [--cm-number:#c2410c] [--cm-property:#4338ca] [--cm-type:#0e7490] [--cm-variable:#be185d] [--cm-comment:#a1a1aa] [--cm-punctuation:#71717a] [--cm-active-line:rgb(24_24_27/0.03)] [--cm-selection:rgb(99_102_241/0.18)] [--cm-search:rgb(250_204_21/0.35)] dark:[--cm-keyword:#c4b5fd] dark:[--cm-string:#6ee7b7] dark:[--cm-number:#fdba74] dark:[--cm-property:#a5b4fc] dark:[--cm-type:#67e8f9] dark:[--cm-variable:#f9a8d4] dark:[--cm-comment:#71717a] dark:[--cm-punctuation:#a1a1aa] dark:[--cm-active-line:rgb(255_255_255/0.03)] dark:[--cm-selection:rgb(129_140_248/0.28)] dark:[--cm-search:rgb(250_204_21/0.25)]";

/**
 * A CodeMirror 6 editor, themed to follow the Studio's light and dark themes. `value` is
 * pushed into the editor when it changes from outside, and edits are reported through
 * `onChange`. `extensions` and `readOnly` are read once, at mount. It has no border of its
 * own: put it in a panel.
 */
export function CodeEditor(props: {
  label: string;
  value: string;
  onChange?: (value: string) => void;
  extensions?: Extension[];
  readOnly?: boolean;
  onView?: (view: EditorView) => void;
  class?: string;
}) {
  let host: HTMLDivElement | undefined;
  let view: EditorView | undefined;

  onSettled(() => {
    if (!host) return;
    const editor = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: untrack(() => props.value),
        extensions: [
          basicSetup,
          theme,
          syntaxHighlighting(highlight),
          ...(untrack(() => props.extensions) ?? []),
          EditorState.readOnly.of(untrack(() => props.readOnly) ?? false),
          EditorView.contentAttributes.of({ "aria-label": untrack(() => props.label) }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) props.onChange?.(update.state.doc.toString());
          }),
        ],
      }),
    });
    view = editor;
    props.onView?.(editor);
    return () => editor.destroy();
  });

  createEffect(
    () => props.value,
    (value) => {
      if (view && value !== view.state.doc.toString()) {
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
      }
    },
  );

  return (
    <div
      ref={(element) => {
        host = element;
      }}
      class={`overflow-hidden ${CODE_PALETTE} ${props.class ?? ""}`}
    />
  );
}
