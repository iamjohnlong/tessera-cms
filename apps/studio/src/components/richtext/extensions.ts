import { type Editor, Extension, mergeAttributes, Node, type Range } from "@tiptap/core";
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from "@tiptap/suggestion";
import { t } from "~/i18n";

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

/** Attributes of the Lucide icons node views draw (node views are plain DOM). */
export const SVG_ATTRIBUTES = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  "stroke-width": "2",
  "stroke-linecap": "round",
  "stroke-linejoin": "round",
  class: "size-4",
};

const FILE_ICON_PATHS = [
  "M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z",
  "M14 2v4a2 2 0 0 0 2 2h4",
  "M10 9H8",
  "M16 13H8",
  "M16 17H8",
];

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
        "my-3 flex items-center gap-3 rounded-lg border border-line bg-surface py-2 pe-2 ps-2.5 text-sm shadow-xs transition-colors hover:border-zinc-300 dark:hover:border-zinc-600";

      // The shared icon set's `fileText`, drawn here because node views are plain DOM.
      const icon = document.createElement("span");
      icon.setAttribute("aria-hidden", "true");
      icon.className =
        "flex size-9 shrink-0 items-center justify-center rounded-md bg-brand-soft text-brand";
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      for (const [name, value] of Object.entries(SVG_ATTRIBUTES)) svg.setAttribute(name, value);
      for (const d of FILE_ICON_PATHS) {
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", d);
        svg.append(path);
      }
      icon.append(svg);
      const text = document.createElement("span");
      text.className = "flex min-w-0 flex-1 flex-col gap-0.5";
      const title = document.createElement("span");
      title.className = "truncate font-medium";
      title.textContent = t("common.loading");
      const meta = document.createElement("span");
      meta.className = "flex items-center gap-1.5 text-xs text-muted";
      const dot = document.createElement("span");
      dot.setAttribute("aria-hidden", "true");
      dot.className = "size-1.5 shrink-0 rounded-full bg-zinc-400";
      const metaText = document.createElement("span");
      metaText.className = "truncate";
      metaText.textContent = t("extensions.embeddedEntry");
      meta.append(dot, metaText);
      text.append(title, meta);

      const button = (label: string, onClick: () => void) => {
        const element = document.createElement("button");
        element.type = "button";
        element.textContent = label;
        element.className =
          "shrink-0 rounded-md px-2 py-1 text-xs font-medium text-muted transition-colors hover:bg-canvas hover:text-ink";
        element.addEventListener("click", onClick);
        return element;
      };
      const open = button(t("common.edit"), () => this.options.open(entryId));
      const remove = button(t("common.remove"), () => {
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
        const published = summary?.stages.includes("PUBLISHED") ?? false;
        title.textContent = summary ? summary.title : t("extensions.missingEntry");
        metaText.textContent = summary
          ? `${summary.model} · ${published ? t("common.published") : t("extensions.draft")}`
          : t("extensions.theEntryNoLongerExists", { entryId });
        dot.className = `size-1.5 shrink-0 rounded-full ${
          summary === null ? "bg-red-500" : published ? "bg-emerald-500" : "bg-zinc-400"
        }`;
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
