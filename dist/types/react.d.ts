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
import { type ReactNode } from "react";
import { type RichTextAssetData, type RichTextComponentData, type RichTextContent, type RichTextRenderers } from "./richTextRender.js";
export type { AssetProps, ComponentProps, EntryProps, MarkProps, NodeProps, RichTextAssetData, RichTextComponentData, RichTextContent, } from "./richTextRender.js";
/** Renderers for the React `RichText`: function components by node, mark and embed. */
export type ReactRichTextRenderers<TEntry = {
    id: string;
}, TAsset = RichTextAssetData, TComponent extends RichTextComponentData = RichTextComponentData> = RichTextRenderers<ReactNode, TEntry, TAsset, TComponent>;
/** A rich text field's blocks in a `div` (`className` styles it). */
export declare function RichText<TEntry extends {
    id: string;
}, TAsset extends RichTextAssetData, TComponent extends RichTextComponentData>(props: {
    content: RichTextContent<TEntry, TAsset, TComponent> | null | undefined;
    renderers?: ReactRichTextRenderers<TEntry, TAsset, TComponent>;
    className?: string;
}): ReactNode;
