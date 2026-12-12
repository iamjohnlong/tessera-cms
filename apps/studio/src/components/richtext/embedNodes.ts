import { newId } from "@tessera-cms/core";
import { type Editor, Extension, mergeAttributes, Node } from "@tiptap/core";
import { Fragment, type Node as ProseMirrorNode, Slice } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { t } from "~/i18n";
import { SVG_ATTRIBUTES } from "./extensions";

/**
 * Asset and component embeds in the rich text editor (docs/RICH-TEXT.md). Both are atoms shown
 * as cards (plain DOM node views, like the entry embed in extensions.ts):
 * - `assetEmbed` `{ assetId, alt, caption }`: a library file, alt text and caption set per use;
 * - `componentEmbed` (a block) and `inlineComponentEmbed` (inline) `{ id, component, data }`:
 *   a component item, API data (component apiId, data by field apiId), edited in a dialog.
 */

/** What an asset card shows; null when the asset is gone. */
export interface AssetCard {
  fileName: string;
  url: string | null;
  image: boolean;
}

export interface AssetEmbedOptions {
  describe: (assetId: string) => Promise<AssetCard | null>;
  /** Opens the alt text and caption editor for the node at `pos`. */
  edit: (pos: number) => void;
}

export interface ComponentEmbedOptions {
  /** The component's name and the item's one-line summary; null for unknown components. */
  describe: (
    component: string,
    data: Record<string, unknown>,
  ) => {
    name: string;
    summary: string;
  } | null;
  /** Opens the component editor for the node at `pos`. */
  edit: (pos: number) => void;
}

const IMAGE_ICON = [
  "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z",
  "M9 7a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z",
  "m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21",
];
const BLOCK_ICON = [
  "M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z",
  "m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65",
  "m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65",
];

/** An `svg` icon from Lucide paths, for node views, which are plain DOM. */
function svgIcon(paths: readonly string[]): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [name, value] of Object.entries(SVG_ATTRIBUTES)) svg.setAttribute(name, value);
  for (const d of paths) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

/** A card like the entry embed's: a leading tile, two lines of text, Edit and Remove. */
function card(args: {
  label: string;
  editor: Editor;
  node: ProseMirrorNode;
  getPos: () => number | undefined;
  onEdit: () => void;
  tile: HTMLElement;
}) {
  const dom = document.createElement("div");
  dom.contentEditable = "false";
  dom.className =
    "my-3 flex items-center gap-3 rounded-lg border border-line bg-surface py-2 pe-2 ps-2.5 text-sm shadow-xs transition-colors hover:border-zinc-300 data-invalid:border-red-400 dark:hover:border-zinc-600 dark:data-invalid:border-red-500/60";
  const text = document.createElement("span");
  text.className = "flex min-w-0 flex-1 flex-col gap-0.5";
  // The editor adds the item's validation errors here (RichTextEditor.tsx).
  text.setAttribute("data-embed-text", "");
  const title = document.createElement("span");
  title.className = "truncate font-medium";
  const meta = document.createElement("span");
  meta.className = "truncate text-xs text-muted";
  meta.textContent = args.label;
  text.append(title, meta);
  const button = (label: string, onClick: () => void) => {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = label;
    element.setAttribute("aria-label", `${label} ${args.label.toLowerCase()}`);
    element.className =
      "shrink-0 rounded-md px-2 py-1 text-xs font-medium text-muted transition-colors hover:bg-canvas hover:text-ink";
    element.addEventListener("click", onClick);
    return element;
  };
  const edit = button(t("common.edit"), args.onEdit);
  const remove = button(t("common.remove"), () => {
    const pos = args.getPos();
    if (typeof pos === "number") {
      args.editor
        .chain()
        .focus()
        .deleteRange({ from: pos, to: pos + args.node.nodeSize })
        .run();
    }
  });
  dom.append(args.tile, text, edit, remove);
  return { dom, title, meta, edit };
}

const tileClass =
  "flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-brand-soft text-brand";

export const AssetEmbed = Node.create<AssetEmbedOptions>({
  name: "assetEmbed",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return { describe: async () => null, edit: () => undefined };
  },

  addAttributes() {
    return {
      assetId: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-asset-id"),
        renderHTML: (attributes) => ({ "data-asset-id": attributes.assetId }),
      },
      alt: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-alt"),
        renderHTML: (attributes) => (attributes.alt ? { "data-alt": attributes.alt } : {}),
      },
      caption: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-caption"),
        renderHTML: (attributes) =>
          attributes.caption ? { "data-caption": attributes.caption } : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: "figure[data-tessera-asset]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["figure", mergeAttributes({ "data-tessera-asset": "" }, HTMLAttributes)];
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      const assetId = String(node.attrs.assetId ?? "");
      const tile = document.createElement("span");
      tile.setAttribute("aria-hidden", "true");
      tile.className = tileClass;
      tile.append(svgIcon(IMAGE_ICON));
      const view = card({
        label: t("embedNodes.embeddedAsset"),
        editor,
        node,
        getPos,
        tile,
        onEdit: () => {
          const pos = getPos();
          if (typeof pos === "number") this.options.edit(pos);
        },
      });
      view.dom.setAttribute("data-tessera-asset", "");
      view.title.textContent = t("common.loading");
      const caption = typeof node.attrs.caption === "string" ? node.attrs.caption : "";
      const alt = typeof node.attrs.alt === "string" ? node.attrs.alt : "";
      this.options.describe(assetId).then(
        (found) => {
          view.title.textContent = found ? found.fileName : t("embedNodes.missingAsset");
          view.meta.textContent = found
            ? caption || (alt ? t("embedNodes.alt", { alt }) : t("embedNodes.noCaption"))
            : t("embedNodes.theAssetIsNoLongerIn", { assetId });
          if (found?.image && found.url) {
            const img = document.createElement("img");
            img.src = found.url;
            img.alt = "";
            img.className = "size-full object-cover";
            tile.replaceChildren(img);
          }
        },
        (error: unknown) => {
          view.title.textContent = t("embedNodes.couldntLoadTheAsset");
          view.meta.textContent = error instanceof Error ? error.message : String(error);
        },
      );
      return { dom: view.dom };
    };
  },
});

/** The component item attributes both component nodes share, kept as JSON in HTML. */
const componentAttributes = () => ({
  id: {
    default: null,
    parseHTML: (element: HTMLElement) => element.getAttribute("data-id"),
    renderHTML: (attributes: Record<string, unknown>) =>
      attributes.id ? { "data-id": attributes.id } : {},
  },
  component: {
    default: null,
    parseHTML: (element: HTMLElement) => element.getAttribute("data-component"),
    renderHTML: (attributes: Record<string, unknown>) => ({
      "data-component": attributes.component,
    }),
  },
  data: {
    default: {},
    parseHTML: (element: HTMLElement) => {
      try {
        const data: unknown = JSON.parse(element.getAttribute("data-props") ?? "{}");
        return typeof data === "object" && data !== null && !Array.isArray(data) ? data : {};
      } catch {
        return {};
      }
    },
    renderHTML: (attributes: Record<string, unknown>) => ({
      "data-props": JSON.stringify(attributes.data ?? {}),
    }),
  },
});

const dataOf = (node: ProseMirrorNode): Record<string, unknown> =>
  typeof node.attrs.data === "object" && node.attrs.data !== null
    ? Object.fromEntries(Object.entries(node.attrs.data))
    : {};

export const ComponentEmbed = Node.create<ComponentEmbedOptions>({
  name: "componentEmbed",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return { describe: () => null, edit: () => undefined };
  },

  addAttributes: componentAttributes,

  parseHTML() {
    return [{ tag: "div[data-component]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", HTMLAttributes];
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      const tile = document.createElement("span");
      tile.setAttribute("aria-hidden", "true");
      tile.className = tileClass;
      tile.append(svgIcon(BLOCK_ICON));
      const found = this.options.describe(String(node.attrs.component), dataOf(node));
      const view = card({
        label: found ? t("embedNodes.component", { name: found.name }) : t("common.component"),
        editor,
        node,
        getPos,
        tile,
        onEdit: () => {
          const pos = getPos();
          if (typeof pos === "number") this.options.edit(pos);
        },
      });
      view.dom.setAttribute("data-component", String(node.attrs.component));
      view.title.textContent = found
        ? found.summary || t("embedNodes.empty", { name: found.name })
        : t("embedNodes.unknownComponent", { component: String(node.attrs.component) });
      view.edit.hidden = !found;
      return { dom: view.dom };
    };
  },
});

export const InlineComponentEmbed = Node.create<ComponentEmbedOptions>({
  name: "inlineComponentEmbed",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addOptions() {
    return { describe: () => null, edit: () => undefined };
  },

  addAttributes: componentAttributes,

  parseHTML() {
    return [{ tag: "span[data-component]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["span", HTMLAttributes];
  },

  addNodeView() {
    return ({ node, getPos }) => {
      const found = this.options.describe(String(node.attrs.component), dataOf(node));
      const dom = document.createElement("button");
      dom.type = "button";
      dom.contentEditable = "false";
      dom.setAttribute("data-component", String(node.attrs.component));
      dom.className =
        "mx-0.5 inline-flex max-w-60 items-center gap-1 rounded-md border border-line bg-brand-soft px-1.5 align-baseline text-xs font-medium text-brand data-invalid:border-red-400 data-invalid:text-red-700 dark:data-invalid:text-red-300";
      const name = found ? found.name : String(node.attrs.component);
      dom.textContent = found?.summary ? `${name}: ${found.summary}` : name;
      dom.setAttribute("aria-label", `Edit ${name} component`);
      dom.addEventListener("click", () => {
        const pos = getPos();
        if (typeof pos === "number") this.options.edit(pos);
      });
      return { dom };
    };
  },
});

/**
 * Paste handling for component embeds: a pasted item gets a new id (ids are unique within an
 * entry, so a copy can't keep its source's), and items of components this field doesn't allow
 * are dropped. Assets and components a field doesn't embed at all aren't in its editor's schema,
 * so the parser leaves them out already.
 */
export function componentPaste(allowed: () => readonly string[]) {
  const mapFragment = (fragment: Fragment): Fragment => {
    const nodes: ProseMirrorNode[] = [];
    fragment.forEach((node) => {
      if (node.type.name === "componentEmbed" || node.type.name === "inlineComponentEmbed") {
        if (allowed().includes(String(node.attrs.component))) {
          nodes.push(node.type.create({ ...node.attrs, id: newId("cmp") }));
        }
        return;
      }
      nodes.push(node.copy(mapFragment(node.content)));
    });
    return Fragment.fromArray(nodes);
  };
  return Extension.create({
    name: "componentPaste",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key: new PluginKey("componentPaste"),
          props: {
            transformPasted: (slice) =>
              new Slice(mapFragment(slice.content), slice.openStart, slice.openEnd),
          },
        }),
      ];
    },
  });
}
