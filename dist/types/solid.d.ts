/**
 * Solid rich text rendering (docs/RICH-TEXT.md): `<RichText content={post().body} />` renders
 * a rich text field as queried (`json`, with `references`, `assets` and `components` when the
 * field embeds them) in a `div`, each part overridable and following `content` as it changes
 * (live queries):
 *
 * ```tsx
 * <RichText
 *   class="prose"
 *   content={post().body}
 *   renderers={{ components: { Callout: (props) => <aside>{props.item.title}</aside> } }}
 * />
 * ```
 *
 * Built for Solid 2 (`solid-js` and `@solidjs/web` are optional peer dependencies); it renders
 * on the server and in the browser.
 */
import { type JSX } from "@solidjs/web";
import { type RichTextAssetData, type RichTextComponentData, type RichTextContent, type RichTextRenderers } from "./richTextRender.js";
export type { AssetProps, ComponentProps, EntryProps, MarkProps, NodeProps, RichTextAssetData, RichTextComponentData, RichTextContent, } from "./richTextRender.js";
/** Renderers for the Solid `RichText`: components by node, mark and embed. */
export type SolidRichTextRenderers<TEntry = {
    id: string;
}, TAsset = RichTextAssetData, TComponent extends RichTextComponentData = RichTextComponentData> = RichTextRenderers<JSX.Element, TEntry, TAsset, TComponent>;
/** A rich text field's blocks in a `div` (`class` styles it). */
export declare function RichText<TEntry extends {
    id: string;
}, TAsset extends RichTextAssetData, TComponent extends RichTextComponentData>(props: {
    content: RichTextContent<TEntry, TAsset, TComponent> | null | undefined;
    renderers?: SolidRichTextRenderers<TEntry, TAsset, TComponent>;
    class?: string;
}): JSX.Element;
