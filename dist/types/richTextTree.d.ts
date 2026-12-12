import type { RichTextNode } from "./_internal/core/index.js";
import { type RichTextAssetData, type RichTextComponentData, type RichTextContent } from "./richTextRender.js";
/**
 * A rich text field as a plain tree (docs/RICH-TEXT.md), for frameworks whose components can't
 * be built by a function call (Svelte, Astro): render it with one small recursive component.
 * Elements, attributes and safety rules are those of `richTextToHtml` and the React, Solid and
 * Vue `RichText` components; embedded entries and components come as their own nodes, with
 * their data, for your components to draw.
 */
export type RichTextTreeNode<TEntry = {
    id: string;
}, TComponent extends RichTextComponentData = RichTextComponentData> = {
    kind: "text";
    text: string;
} | {
    kind: "element";
    tag: string;
    /** HTML attributes, by their HTML names (`class`, `colspan`, `srcset`). */
    attrs: Record<string, string | number>;
    children: RichTextTreeNode<TEntry, TComponent>[];
}
/** An embedded entry, from the field's `references`. */
 | {
    kind: "entry";
    entry: TEntry;
    node: RichTextNode;
}
/** An embedded component, from the field's `components`; `inline` inside a line of text. */
 | {
    kind: "component";
    item: TComponent;
    inline: boolean;
    node: RichTextNode;
};
export type { RichTextAssetData, RichTextComponentData, RichTextContent, } from "./richTextRender.js";
/** The blocks of a rich text field as queried (`json`, with its embeds' lists), as a tree. */
export declare function richTextTree<TEntry extends {
    id: string;
}, TAsset extends RichTextAssetData, TComponent extends RichTextComponentData>(content: RichTextContent<TEntry, TAsset, TComponent> | null | undefined): RichTextTreeNode<TEntry, TComponent>[];
