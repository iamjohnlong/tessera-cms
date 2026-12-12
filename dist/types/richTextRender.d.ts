import { type RichTextNode } from "./_internal/core/index.js";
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
export interface RichTextContent<TEntry extends {
    id: string;
} = {
    id: string;
}, TAsset extends RichTextAssetData = RichTextAssetData, TComponent extends RichTextComponentData = RichTextComponentData> {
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
    mark: {
        type: string;
        attrs?: Record<string, unknown>;
    };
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
export interface RichTextRenderers<TOut, TEntry = {
    id: string;
}, TAsset = RichTextAssetData, TComponent extends RichTextComponentData = RichTextComponentData> {
    nodes?: Partial<Record<string, (props: NodeProps<TOut>) => TOut>>;
    marks?: Partial<Record<string, (props: MarkProps<TOut>) => TOut>>;
    entry?: (props: EntryProps<TEntry>) => TOut;
    asset?: (props: AssetProps<TAsset>) => TOut;
    components?: {
        [K in TComponent["__typename"]]?: (props: ComponentProps<Extract<TComponent, {
            __typename: K;
        }>>) => TOut;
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
    element: (tag: string, attrs: Record<string, string | number | undefined>, children: TElement[], key: number) => TElement;
    component: (render: AnyRenderer, props: object, key: number) => TElement;
    text: (text: string) => TElement;
}
/**
 * Renders a rich text value through `factory`. `renderers` override nodes, marks and embeds;
 * everything else follows `richTextToHtml`.
 */
export declare function renderRichText<TElement>(content: RichTextContent<{
    id: string;
}, RichTextAssetData, RichTextComponentData> | null | undefined, renderers: WalkRenderers, factory: ElementFactory<TElement>): TElement[];
