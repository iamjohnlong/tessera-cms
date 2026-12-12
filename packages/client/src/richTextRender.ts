import {
  COMPONENT_EMBED_TYPES,
  componentItemOf,
  isSafeLinkHref,
  type RichTextNode,
} from "@tessera-cms/core";

/**
 * The framework-neutral half of the React and Solid `RichText` components (docs/RICH-TEXT.md):
 * the content they take, the renderers that override parts of it, and one walk over the
 * document that both run through their own element factory. Output matches `richTextToHtml`:
 * escaped text, only safe links, unknown nodes' children, embeds from the field's `references`,
 * `assets` and `components`.
 */

/** An embedded asset as a rich text field's `assets` returns it (`id url` at least). */
export interface RichTextAssetData {
  id: string;
  url: string;
  mimeType?: string | null;
  fileName?: string | null;
  alt?: string | null;
  width?: number | null;
  height?: number | null;
  /** Resized candidates for `srcset` (the asset's `srcSet`). */
  srcSet?: string | null;
}

/**
 * An embedded component item as a rich text field's `components` returns it: its GraphQL
 * `__typename` (the component's apiId), its `id` when selected, and the fields selected.
 */
export interface RichTextComponentData {
  __typename: string;
  id?: string | null;
}

/**
 * A rich text field's value as queried: `json`, plus `references`, `assets` and `components`
 * when the field embeds those. With REST `populate`, the embeds sit in the nodes instead
 * (`attrs.entry`, `attrs.asset`, `attrs.data`); those are read when the lists are absent.
 */
export interface RichTextContent<
  TEntry extends { id: string } = { id: string },
  TAsset extends RichTextAssetData = RichTextAssetData,
  TComponent extends RichTextComponentData = RichTextComponentData,
> {
  json: RichTextNode | null | undefined;
  references?: readonly TEntry[] | null;
  assets?: readonly TAsset[] | null;
  components?: readonly TComponent[] | null;
}

/** Props of a node renderer: the node and its rendered children. */
export interface NodeProps<TElement> {
  node: RichTextNode;
  children: TElement;
}

/** Props of a mark renderer: the mark and the text (with inner marks) it wraps. */
export interface MarkProps<TElement> {
  mark: { type: string; attrs?: Record<string, unknown> };
  children: TElement;
}

/** Props of an asset embed renderer: the asset, and this use's alt text and caption. */
export interface AssetProps<TAsset> {
  asset: TAsset;
  /** The embed's alt text, else the asset's; "" when neither has one. */
  alt: string;
  caption: string | null;
  node: RichTextNode;
}

/** Props of a component embed renderer: the item, typed by its `__typename`. */
export interface ComponentProps<TItem> {
  item: TItem;
  /** Inside a line of text (`inlineComponentEmbed`) rather than a block. */
  inline: boolean;
  node: RichTextNode;
}

/** Props of an entry embed renderer: the embedded entry. */
export interface EntryProps<TEntry> {
  entry: TEntry;
  node: RichTextNode;
}

/**
 * What to render differently, as the framework's function components returning `TOut`: nodes
 * by type (`paragraph`, `heading`, `table`…), marks by type (`bold`, `link`…), embedded
 * entries and assets, and embedded components by `__typename` (`component` for the rest).
 * Without one, a component renders as `<div data-component data-id data-props>` like
 * `richTextToHtml`, and an entry embed renders nothing.
 */
export interface RichTextRenderers<
  TOut,
  TEntry = { id: string },
  TAsset = RichTextAssetData,
  TComponent extends RichTextComponentData = RichTextComponentData,
> {
  nodes?: Partial<Record<string, (props: NodeProps<TOut>) => TOut>>;
  marks?: Partial<Record<string, (props: MarkProps<TOut>) => TOut>>;
  entry?: (props: EntryProps<TEntry>) => TOut;
  asset?: (props: AssetProps<TAsset>) => TOut;
  components?: {
    [K in TComponent["__typename"]]?: (
      props: ComponentProps<Extract<TComponent, { __typename: K }>>,
    ) => TOut;
  };
  component?: (props: ComponentProps<TComponent>) => TOut;
}

/** A renderer as the walk calls it: each gets the props its kind takes. */
export type AnyRenderer = (props: never) => unknown;

/** The renderers as the walk reads them, whatever their props' types. */
export interface WalkRenderers {
  nodes?: Partial<Record<string, AnyRenderer>>;
  marks?: Partial<Record<string, AnyRenderer>>;
  entry?: AnyRenderer;
  asset?: AnyRenderer;
  components?: Partial<Record<string, AnyRenderer>>;
  component?: AnyRenderer;
}

/** How a framework makes output: elements with HTML attribute names, and components. */
export interface ElementFactory<TElement> {
  element: (
    tag: string,
    attrs: Record<string, string | number | undefined>,
    children: TElement[],
    key: number,
  ) => TElement;
  component: (render: AnyRenderer, props: object, key: number) => TElement;
  text: (text: string) => TElement;
}

const BLOCK_TAGS: Record<string, string> = {
  paragraph: "p",
  blockquote: "blockquote",
  bulletList: "ul",
  listItem: "li",
  tableRow: "tr",
  horizontalRule: "hr",
  hardBreak: "br",
};

const MARK_TAGS: Record<string, string> = {
  bold: "strong",
  italic: "em",
  underline: "u",
  strike: "s",
  code: "code",
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : null);

/** The embeds' data per node: matched by id (or, without ids, by order) or read from attrs. */
function resolveEmbeds(
  content: RichTextContent<{ id: string }, RichTextAssetData, RichTextComponentData>,
) {
  const items = new Map<RichTextNode, RichTextComponentData>();
  const list = content.components ?? null;
  let index = 0;
  const visit = (node: RichTextNode) => {
    if (COMPONENT_EMBED_TYPES[node.type]) {
      const id = typeof node.attrs?.id === "string" ? node.attrs.id : null;
      const byId = id && list ? list.find((item) => item.id === id) : undefined;
      const item =
        byId ?? (list && !list.some((candidate) => candidate.id) ? list[index] : undefined);
      index += 1;
      if (item) items.set(node, item);
      else if (!list) {
        // REST: the item is in the node; its fields go next to `__typename` like GraphQL's.
        const stored = componentItemOf(node.attrs);
        if (stored)
          items.set(node, { ...stored.data, __typename: stored.component, id: stored.id ?? null });
      }
    }
    for (const child of node.content ?? []) visit(child);
  };
  if (content.json) visit(content.json);
  return {
    component: (node: RichTextNode) => items.get(node) ?? null,
    asset: (node: RichTextNode): RichTextAssetData | null => {
      const id = node.attrs?.assetId;
      const inline = node.attrs?.asset;
      return (
        content.assets?.find((asset) => asset.id === id) ??
        (isObject(inline) && typeof inline.url === "string" && typeof inline.id === "string"
          ? { ...inline, id: inline.id, url: inline.url }
          : null)
      );
    },
    entry: (node: RichTextNode): { id: string } | null => {
      const id = node.attrs?.entryId;
      const inline = node.attrs?.entry;
      return (
        content.references?.find((entry) => entry.id === id) ??
        (isObject(inline) && typeof inline.id === "string" ? { ...inline, id: inline.id } : null)
      );
    },
  };
}

/**
 * Renders a rich text value through `factory`. `renderers` override nodes, marks and embeds;
 * everything else follows `richTextToHtml`.
 */
export function renderRichText<TElement>(
  content:
    | RichTextContent<{ id: string }, RichTextAssetData, RichTextComponentData>
    | null
    | undefined,
  renderers: WalkRenderers,
  factory: ElementFactory<TElement>,
): TElement[] {
  if (!content?.json) return [];
  const embeds = resolveEmbeds(content);
  let keys = 0;
  const { element, component, text: textNode } = factory;

  const withMarks = (node: RichTextNode): TElement => {
    let output = textNode(node.text ?? "");
    for (const mark of node.marks ?? []) {
      const custom = renderers.marks?.[mark.type];
      if (custom) {
        output = component(custom, { mark, children: output }, keys++);
        continue;
      }
      const tag = MARK_TAGS[mark.type];
      if (tag) output = element(tag, {}, [output], keys++);
      else if (mark.type === "link") {
        const href = typeof mark.attrs?.href === "string" ? mark.attrs.href.trim() : "";
        if (isSafeLinkHref(href)) output = element("a", { href }, [output], keys++);
      }
    }
    return output;
  };

  const assetElement = (node: RichTextNode, asset: RichTextAssetData): TElement | null => {
    const alt = text(node.attrs?.alt) ?? asset.alt ?? "";
    const caption = text(node.attrs?.caption);
    if (renderers.asset) return component(renderers.asset, { asset, alt, caption, node }, keys++);
    if (!isSafeLinkHref(asset.url)) return null;
    const image = asset.mimeType ? asset.mimeType.startsWith("image/") : asset.width != null;
    const body = image
      ? element(
          "img",
          {
            src: asset.url,
            alt,
            srcset: asset.srcSet ?? undefined,
            sizes: asset.srcSet ? "(min-width: 48rem) 48rem, 100vw" : undefined,
            width: asset.width && asset.height ? asset.width : undefined,
            height: asset.width && asset.height ? asset.height : undefined,
            loading: "lazy",
            decoding: "async",
          },
          [],
          keys++,
        )
      : element(
          "a",
          { href: asset.url },
          [textNode(caption ?? asset.fileName ?? asset.url)],
          keys++,
        );
    const children =
      image && caption ? [body, element("figcaption", {}, [textNode(caption)], keys++)] : [body];
    return element("figure", { "data-asset-id": asset.id }, children, keys++);
  };

  const componentElement = (node: RichTextNode, item: RichTextComponentData): TElement => {
    const inline = COMPONENT_EMBED_TYPES[node.type] === "inline";
    const custom = renderers.components?.[item.__typename] ?? renderers.component;
    if (custom) return component(custom, { item, inline, node }, keys++);
    const { __typename, id, ...data } = item;
    return element(
      inline ? "span" : "div",
      {
        "data-component": __typename,
        "data-id": id ?? undefined,
        "data-props": JSON.stringify(data),
      },
      [],
      keys++,
    );
  };

  const render = (node: RichTextNode): TElement | null => {
    if (node.type === "text") return withMarks(node);
    const custom = renderers.nodes?.[node.type];
    const children = (node.content ?? []).flatMap((child) => {
      const rendered = render(child);
      return rendered === null ? [] : [rendered];
    });
    if (custom) return component(custom, { node, children }, keys++);
    const attrs = node.attrs ?? {};
    switch (node.type) {
      case "doc":
        return element("div", {}, children, keys++);
      case "heading": {
        const level = Math.min(Math.max(Number(attrs.level) || 2, 1), 6);
        return element(`h${level}`, {}, children, keys++);
      }
      case "orderedList": {
        const start = Number(attrs.start ?? 1);
        return element(
          "ol",
          { start: Number.isInteger(start) && start !== 1 ? start : undefined },
          children,
          keys++,
        );
      }
      case "codeBlock": {
        const language = attrs.language;
        const cls =
          typeof language === "string" && /^[\w+#-]+$/.test(language)
            ? `language-${language}`
            : undefined;
        return element("pre", {}, [element("code", { class: cls }, children, keys++)], keys++);
      }
      case "table":
        return element("table", {}, [element("tbody", {}, children, keys++)], keys++);
      case "tableHeader":
      case "tableCell": {
        const span = (value: unknown) => (Number(value ?? 1) > 1 ? Number(value) : undefined);
        return element(
          node.type === "tableHeader" ? "th" : "td",
          { colspan: span(attrs.colspan), rowspan: span(attrs.rowspan) },
          children,
          keys++,
        );
      }
      case "embed": {
        const entry = embeds.entry(node);
        return entry && renderers.entry
          ? component(renderers.entry, { entry, node }, keys++)
          : null;
      }
      case "assetEmbed": {
        const asset = embeds.asset(node);
        return asset ? assetElement(node, asset) : null;
      }
      case "componentEmbed":
      case "inlineComponentEmbed": {
        const item = embeds.component(node);
        return item ? componentElement(node, item) : null;
      }
      default: {
        const tag = BLOCK_TAGS[node.type];
        if (tag) return element(tag, {}, children, keys++);
        // Unknown nodes render their children, as the HTML renderer does.
        return children.length === 1 && children[0] !== undefined
          ? children[0]
          : element("span", {}, children, keys++);
      }
    }
  };
  // The document's blocks, without a wrapper: the caller places them.
  return (content.json.content ?? []).flatMap((node) => {
    const rendered = render(node);
    return rendered === null ? [] : [rendered];
  });
}
