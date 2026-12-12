/**
 * React rich text rendering (docs/RICH-TEXT.md): `<RichText content={post.body} />` renders a
 * rich text field as queried (`json`, with `references`, `assets` and `components` when the
 * field embeds them), each part overridable:
 *
 * ```tsx
 * <RichText
 *   content={post.body}
 *   renderers={{
 *     components: { Callout: ({ item }) => <aside>{item.title}</aside> },
 *     marks: { link: ({ mark, children }) => <Link href={String(mark.attrs?.href)}>{children}</Link> },
 *   }}
 * />
 * ```
 *
 * React is an optional peer dependency of `@tessera-cms/client`.
 */
import { createElement, type FunctionComponent, type ReactNode } from "react";
import {
  type RichTextAssetData,
  type RichTextComponentData,
  type RichTextContent,
  type RichTextRenderers,
  renderRichText,
} from "./richTextRender";

export type {
  AssetProps,
  ComponentProps,
  EntryProps,
  MarkProps,
  NodeProps,
  RichTextAssetData,
  RichTextComponentData,
  RichTextContent,
} from "./richTextRender";

/** Renderers for the React `RichText`: function components by node, mark and embed. */
export type ReactRichTextRenderers<
  TEntry = { id: string },
  TAsset = RichTextAssetData,
  TComponent extends RichTextComponentData = RichTextComponentData,
> = RichTextRenderers<ReactNode, TEntry, TAsset, TComponent>;

/** HTML attribute names that React spells differently. */
const REACT_NAMES: Record<string, string> = {
  class: "className",
  colspan: "colSpan",
  rowspan: "rowSpan",
  srcset: "srcSet",
};

/** A rich text field's blocks in a `div` (`className` styles it). */
export function RichText<
  TEntry extends { id: string },
  TAsset extends RichTextAssetData,
  TComponent extends RichTextComponentData,
>(props: {
  content: RichTextContent<TEntry, TAsset, TComponent> | null | undefined;
  renderers?: ReactRichTextRenderers<TEntry, TAsset, TComponent>;
  className?: string;
}): ReactNode {
  const blocks = renderRichText<ReactNode>(props.content, props.renderers ?? {}, {
    element: (tag, attrs, children, key) => {
      const named: Record<string, unknown> = { key };
      for (const [name, value] of Object.entries(attrs)) {
        if (value !== undefined) named[REACT_NAMES[name] ?? name] = value;
      }
      return createElement(tag, named, ...children);
    },
    // The walk passes each renderer the props of its kind (richTextRender.ts).
    component: (render, rendererProps, key) =>
      createElement(render as unknown as FunctionComponent<object>, { ...rendererProps, key }),
    text: (text) => text,
  });
  return createElement("div", { className: props.className }, ...blocks);
}
