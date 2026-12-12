import { type BrandIssue, type BrandLinter, blockText, type RichTextNode } from "@tessera-cms/core";
import { type Editor, Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

/**
 * Brand kit lint markers in the rich text editor: each issue the brand linter finds is underlined
 * (wavy red for banned terms, wavy amber for other terms and marks, dotted amber under long
 * sentences and headings), with its message on hover. The marks are
 * decorations, never part of the document. `linter` is read on every change; call
 * `refreshBrandLint` when it changes (another kit or locale). The Brand card selects an issue's
 * text by sending the editor a `tessera:brand-select` event with `{ block, from, to }`.
 */

export interface BrandLintOptions {
  linter: () => BrandLinter | null;
  /** The field's path, so the Brand card can find this editor (`data-brand-path`). */
  path: string;
}

export const BRAND_SELECT_EVENT = "tessera:brand-select";

const key = new PluginKey<DecorationSet>("brandLint");

const UNDERLINE = "underline decoration-from-font underline-offset-[3px]";

/**
 * The underline of an issue: wavy, red for errors and amber for warnings; dotted amber for the
 * checks of a whole sentence or heading, so the words inside them can still show their own.
 */
export function brandMarkClass(issue: Pick<BrandIssue, "rule" | "severity">): string {
  if (issue.rule === "sentenceLength" || issue.rule === "headingCase") {
    return `${UNDERLINE} decoration-amber-500/70 decoration-dotted`;
  }
  return `${UNDERLINE} decoration-wavy ${
    issue.severity === "error" ? "decoration-red-500" : "decoration-amber-500"
  }`;
}

/**
 * The document's textblocks as the brand linter counts them (lib `textblocks` in core): code
 * blocks are skipped, and blocks without text don't count.
 */
function forEachTextblock(
  doc: ProseMirrorNode,
  visit: (node: ProseMirrorNode, pos: number, index: number) => void,
) {
  let index = 0;
  doc.descendants((node, pos) => {
    if (node.type.name === "codeBlock") return false;
    if (!node.isTextblock) return true;
    let counted = false;
    node.forEach((child) => {
      if (child.isText || child.type.name === "hardBreak") counted = true;
    });
    if (counted) visit(node, pos, index++);
    return false;
  });
}

function decorate(doc: ProseMirrorNode, linter: BrandLinter | null): DecorationSet {
  if (!linter || linter.empty) return DecorationSet.empty;
  const decorations: Decoration[] = [];
  forEachTextblock(doc, (node, pos) => {
    // The JSON form is what the linter (and the Brand card's offsets) read.
    const json: RichTextNode = node.toJSON();
    const issues = linter.text(blockText(json), { heading: node.type.name === "heading" });
    for (const issue of issues) {
      decorations.push(
        Decoration.inline(pos + 1 + issue.from, pos + 1 + issue.to, {
          class: brandMarkClass(issue),
          title: issue.suggestion ? `${issue.message} → ${issue.suggestion}` : issue.message,
          "data-brand-rule": issue.rule,
        }),
      );
    }
  });
  return DecorationSet.create(doc, decorations);
}

export const BrandLint = Extension.create<BrandLintOptions>({
  name: "brandLint",

  addOptions() {
    return { linter: () => null, path: "" };
  },

  addProseMirrorPlugins() {
    const options = this.options;
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_, state) => decorate(state.doc, options.linter()),
          apply: (tr, previous, _, state) =>
            tr.docChanged || tr.getMeta(key) ? decorate(state.doc, options.linter()) : previous,
        },
        props: {
          decorations: (state) => key.getState(state),
          attributes: { "data-brand-path": options.path },
          handleDOMEvents: {
            [BRAND_SELECT_EVENT]: (view, event) => {
              if (!(event instanceof CustomEvent)) return false;
              const { block, from, to } = event.detail;
              forEachTextblock(view.state.doc, (_, pos, index) => {
                if (index !== block) return;
                const selection = TextSelection.create(
                  view.state.doc,
                  pos + 1 + from,
                  pos + 1 + to,
                );
                view.dispatch(view.state.tr.setSelection(selection).scrollIntoView());
                view.focus();
              });
              return true;
            },
          },
        },
      }),
    ];
  },
});

/** Re-runs the linter, after it changed. */
export function refreshBrandLint(editor: Editor) {
  editor.view.dispatch(editor.state.tr.setMeta(key, true));
}
