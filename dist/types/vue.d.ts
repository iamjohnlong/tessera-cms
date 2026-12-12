/**
 * Vue rich text rendering (docs/RICH-TEXT.md): `<RichText :content="post.body" />` renders a
 * rich text field as queried (`json`, with `references`, `assets` and `components` when the
 * field embeds them) in a `div`, each part overridable with a component (an SFC, or a function
 * returning vnodes) that gets the part's props:
 *
 * ```vue
 * <RichText class="prose" :content="post.body" :renderers="{ components: { Callout } }" />
 * ```
 *
 * Vue 3.3+ is an optional peer dependency of `@tessera-cms/client`; it renders on the server and in
 * the browser.
 */
import { type VNodeChild } from "vue";
import { type AssetProps, type ComponentProps, type EntryProps, type MarkProps, type NodeProps, type RichTextAssetData, type RichTextComponentData, type RichTextContent } from "./richTextRender.js";
export type { AssetProps, ComponentProps, EntryProps, MarkProps, NodeProps, RichTextAssetData, RichTextComponentData, RichTextContent, } from "./richTextRender.js";
/**
 * A renderer: a function of the part's props, or a component (an SFC) that declares the ones
 * it takes. Components are constructors to TypeScript, so a function's props stay inferred.
 */
export type VueRenderer<TProps> = ((props: TProps) => VNodeChild) | (new (...args: any[]) => any);
/** Renderers for the Vue `RichText`: components by node, mark and embed. */
export interface VueRichTextRenderers<TEntry = {
    id: string;
}, TAsset = RichTextAssetData, TComponent extends RichTextComponentData = RichTextComponentData> {
    nodes?: Partial<Record<string, VueRenderer<NodeProps<VNodeChild>>>>;
    marks?: Partial<Record<string, VueRenderer<MarkProps<VNodeChild>>>>;
    entry?: VueRenderer<EntryProps<TEntry>>;
    asset?: VueRenderer<AssetProps<TAsset>>;
    components?: {
        [K in TComponent["__typename"]]?: VueRenderer<ComponentProps<Extract<TComponent, {
            __typename: K;
        }>>>;
    };
    component?: VueRenderer<ComponentProps<TComponent>>;
}
/** A rich text field's blocks in a `div` (`class` styles it). */
export declare const RichText: new <TEntry extends {
    id: string;
}, TAsset extends RichTextAssetData, TComponent extends RichTextComponentData>(props: {
    content: RichTextContent<TEntry, TAsset, TComponent> | null | undefined;
    renderers?: VueRichTextRenderers<TEntry, TAsset, TComponent>;
} & {} & import("vue").VNodeProps & import("vue").AllowedComponentProps & import("vue").ComponentCustomProps) => import("vue").CreateComponentPublicInstanceWithMixins<{
    content: RichTextContent<TEntry, TAsset, TComponent> | null | undefined;
    renderers?: VueRichTextRenderers<TEntry, TAsset, TComponent>;
} & {}, {}, {}, {}, {}, import("vue").ComponentOptionsMixin, import("vue").ComponentOptionsMixin, {}, import("vue").PublicProps, {}, false, {}, {}, {}, {}, string, {}, any, import("vue").ComponentProvideOptions, {
    P: {};
    B: {};
    D: {};
    C: {};
    M: {};
    Defaults: {};
}, {
    content: RichTextContent<TEntry, TAsset, TComponent> | null | undefined;
    renderers?: VueRichTextRenderers<TEntry, TAsset, TComponent>;
} & {}, {}, {}, {}, {}, {}>;
