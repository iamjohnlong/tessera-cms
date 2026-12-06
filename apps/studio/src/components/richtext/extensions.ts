import { type Editor, Extension, mergeAttributes, Node, type Range } from "@tiptap/core";
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";

/** What an embed card shows about its entry. */
export interface EmbedSummary {
  title: string;
  model: string;
  stages: readonly string[];
}

export interface EmbedOptions {
  /** Looks up the card's text; null when the entry is gone. */
  describe: (entryId: string) => Promise<EmbedSummary | null>;
  /** Opens the entry for editing. */
  open: (entryId: string) => void;
}

/**
 * An embedded entry: a block node holding only the entry's id (`{ type: "embed", attrs:
 * { entryId } }`), shown as a card with the entry's title and model. The API resolves it
 * through the field's `references`.
 */
export const Embed = Node.create<EmbedOptions>({
  name: "embed",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return { describe: async () => null, open: () => undefined };
  },

  addAttributes() {
    return {
      entryId: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-entry-id"),
        renderHTML: (attributes) => ({ "data-entry-id": attributes.entryId }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-tessera-embed]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes({ "data-tessera-embed": "" }, HTMLAttributes)];
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      const entryId = String(node.attrs.entryId ?? "");
      const dom = document.createElement("div");
      dom.setAttribute("data-tessera-embed", "");
      dom.contentEditable = "false";
      dom.className =
        "my-3 flex items-center gap-3 rounded-lg border border-line bg-slate-50 px-3 py-2 text-sm dark:bg-slate-900";

      const icon = document.createElement("span");
      icon.setAttribute("aria-hidden", "true");
      icon.className =
        "flex size-8 shrink-0 items-center justify-center rounded-md bg-indigo-100 text-xs font-semibold text-indigo-700";
      icon.textContent = "⧉";
      const text = document.createElement("span");
      text.className = "flex min-w-0 flex-1 flex-col";
      const title = document.createElement("span");
      title.className = "truncate font-medium";
      title.textContent = "Loading…";
      const meta = document.createElement("span");
      meta.className = "text-xs text-muted";
      meta.textContent = "Embedded entry";
      text.append(title, meta);

      const button = (label: string, onClick: () => void) => {
        const element = document.createElement("button");
        element.type = "button";
        element.textContent = label;
        element.className =
          "rounded-md border border-line bg-white px-2 py-1 text-xs hover:bg-slate-100 dark:bg-slate-950";
        element.addEventListener("click", onClick);
        return element;
      };
      const open = button("Edit", () => this.options.open(entryId));
      const remove = button("Remove", () => {
        const pos = getPos();
        if (typeof pos === "number") {
          editor
            .chain()
            .focus()
            .deleteRange({ from: pos, to: pos + node.nodeSize })
            .run();
        }
      });
      dom.append(icon, text, open, remove);

      void this.options.describe(entryId).then((summary) => {
        title.textContent = summary ? summary.title : "Missing entry";
        meta.textContent = summary
          ? `${summary.model} · ${summary.stages.join(", ")}`
          : `The entry ${entryId} no longer exists`;
        open.hidden = summary === null;
      });
      return { dom };
    };
  },
});

/** One command of the "/" menu. */
export interface SlashItem {
  title: string;
  description: string;
  keywords: string;
  run: (editor: Editor, range: Range) => void;
}

/** What the "/" menu shows; null while it's closed. */
export interface SlashMenuState {
  items: SlashItem[];
  index: number;
  rect: DOMRect | null;
  choose: (item: SlashItem) => void;
}

/**
 * Typing "/" at the start of a word opens a menu of blocks to insert, filtered by what follows.
 * The menu itself is rendered by the editor component through `onChange`.
 */
export function slashCommands(options: {
  items: () => SlashItem[];
  onChange: (state: SlashMenuState | null) => void;
}) {
  let state: SlashMenuState | null = null;
  const publish = (next: SlashMenuState | null) => {
    state = next;
    options.onChange(next);
  };
  const toState = (
    props: SuggestionProps<SlashItem, SlashItem>,
    index: number,
  ): SlashMenuState => ({
    items: props.items,
    index,
    rect: props.clientRect?.() ?? null,
    choose: (item) => props.command(item),
  });

  return Extension.create({
    name: "slashCommands",
    addProseMirrorPlugins() {
      return [
        Suggestion<SlashItem, SlashItem>({
          editor: this.editor,
          char: "/",
          startOfLine: false,
          allowedPrefixes: [" "],
          items: ({ query }) => {
            const needle = query.toLowerCase();
            return options
              .items()
              .filter((item) => `${item.title} ${item.keywords}`.toLowerCase().includes(needle))
              .slice(0, 12);
          },
          command: ({ editor, range, props }) => props.run(editor, range),
          render: () => ({
            onStart: (props) => publish(toState(props, 0)),
            onUpdate: (props) => publish(toState(props, 0)),
            onKeyDown: ({ event }: SuggestionKeyDownProps) => {
              if (!state) return false;
              const count = state.items.length;
              if (event.key === "Escape") {
                publish(null);
                return true;
              }
              if (count === 0) return false;
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                const step = event.key === "ArrowDown" ? 1 : -1;
                publish({ ...state, index: (state.index + step + count) % count });
                return true;
              }
              if (event.key === "Enter") {
                const item = state.items[state.index];
                if (item) state.choose(item);
                return true;
              }
              return false;
            },
            onExit: () => publish(null),
          }),
        }),
      ];
    },
  });
}
