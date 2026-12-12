import type { RichTextNode } from "@tessera-cms/core";
import {
  type RichTextAssetData,
  type RichTextComponentData,
  type RichTextContent,
  renderRichText,
} from "./richTextRender";

/**
 * A rich text field as a plain tree (docs/RICH-TEXT.md), for frameworks whose components can't
 * be built by a function call (Svelte, Astro): render it with one small recursive component.
 * Elements, attributes and safety rules are those of `richTextToHtml` and the React, Solid and
 * Vue `RichText` components; embedded entries and components come as their own nodes, with
 * their data, for your components to draw.
 */

export type RichTextTreeNode<
  TEntry = { id: string },
  TComponent extends RichTextComponentData = RichTextComponentData,
> =
  | { kind: "text"; text: string }
  | {
      kind: "element";
      tag: string;
      /** HTML attributes, by their HTML names (`class`, `colspan`, `srcset`). */
      attrs: Record<string, string | number>;
      children: RichTextTreeNode<TEntry, TComponent>[];
    }
  /** An embedded entry, from the field's `references`. */
  | { kind: "entry"; entry: TEntry; node: RichTextNode }
  /** An embedded component, from the field's `components`; `inline` inside a line of text. */
  | { kind: "component"; item: TComponent; inline: boolean; node: RichTextNode };

export type {
  RichTextAssetData,
  RichTextComponentData,
  RichTextContent,
} from "./richTextRender";

/** The blocks of a rich text field as queried (`json`, with its embeds' lists), as a tree. */
export function richTextTree<
  TEntry extends { id: string },
  TAsset extends RichTextAssetData,
  TComponent extends RichTextComponentData,
>(
  content: RichTextContent<TEntry, TAsset, TComponent> | null | undefined,
): RichTextTreeNode<TEntry, TComponent>[] {
  type Node = RichTextTreeNode<TEntry, TComponent>;
  return renderRichText<Node>(
    content,
    {
      // The walk passes these the entry and the item it matched in `content`.
      entry: (props: { entry: TEntry; node: RichTextNode }): Node => ({ kind: "entry", ...props }),
      component: (props: { item: TComponent; inline: boolean; node: RichTextNode }): Node => ({
        kind: "component",
        ...props,
      }),
    },
    {
      element: (tag, attrs, children) => {
        const defined: Record<string, string | number> = {};
        for (const [name, value] of Object.entries(attrs)) {
          if (value !== undefined) defined[name] = value;
        }
        return { kind: "element", tag, attrs: defined, children };
      },
      component: (render, props) => (render as unknown as (props: object) => Node)(props),
      text: (text) => ({ kind: "text", text }),
    },
  );
}
