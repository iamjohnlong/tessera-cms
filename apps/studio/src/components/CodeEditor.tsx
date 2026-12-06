import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { createEffect, onSettled, untrack } from "solid-js";

const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "13px" },
  ".cm-scroller": { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" },
  "&.cm-focused": { outline: "none" },
});

/**
 * A CodeMirror 6 editor. `value` is pushed into the editor when it changes from outside, and
 * edits are reported through `onChange`. `extensions` and `readOnly` are read once, at mount.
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
      class={`overflow-hidden rounded-md border border-line bg-surface ${props.class ?? ""}`}
    />
  );
}
