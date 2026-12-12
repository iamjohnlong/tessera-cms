/**
 * Rich text: ProseMirror JSON documents (`{ type: "doc", content: [...] }`), as the Studio's
 * Tiptap editor writes them. This module is the contract for what a document may contain, and
 * renders documents to HTML, Markdown and plain text. Renderers escape text and attributes, keep
 * only http(s), mailto and relative links, render unknown nodes' children and drop unknown marks.
 *
 * Embeds (docs/RICH-TEXT.md), each allowed by the field's config:
 * - `embed` `{ entryId }`: an entry of an allowed model (`allowedModelIds`);
 * - `assetEmbed` `{ assetId, alt?, caption? }`: a library asset (`allowAssetEmbeds`, with
 *   `allowedMimeTypes` limiting the file types);
 * - `componentEmbed` (a block) and `inlineComponentEmbed` (inline, inside a paragraph)
 *   `{ id, component, data }`: a component item of an allowed component (`allowedComponentIds`).
 *   Stored, `component` is the component model id and `data` is keyed by field id; at the API,
 *   the component apiId and data keyed by apiId, exactly like a component field's items.
 */
import type { FieldConfig } from "./schemaTypes.js";
export interface RichTextNode {
    type: string;
    text?: string;
    attrs?: Record<string, unknown>;
    marks?: {
        type: string;
        attrs?: Record<string, unknown>;
    }[];
    content?: RichTextNode[];
}
/** The kinds of embeds a field allows. */
export interface RichTextEmbedKinds {
    entries: boolean;
    assets: boolean;
    components: boolean;
}
/** What a rich text field may embed, from its config. */
export declare function richTextEmbedKinds(field: {
    config?: FieldConfig;
}): RichTextEmbedKinds;
/** Node types that embed a component item: a block, or inline inside text. */
export declare const COMPONENT_EMBED_TYPES: Record<string, "block" | "inline">;
/**
 * Reads a rich text document: the root is a `doc`, every node and mark is a known type with
 * valid attributes, and text nodes hold text. Embeds are allowed only of the kinds in `allow`
 * (`richTextEmbedKinds` of the field); without it, every kind (for reading stored documents).
 * Returns the document, or what's wrong with it.
 */
export declare function parseRichText(value: unknown, allow?: RichTextEmbedKinds): {
    document: RichTextNode;
} | {
    problem: string;
};
/** The entry ids a document embeds, in document order, each once. */
export declare function richTextEmbeds(document: RichTextNode): string[];
/** The asset ids a document embeds, in document order, each once. */
export declare function richTextAssetIds(document: RichTextNode): string[];
/**
 * A component item embedded in rich text: `{ id, component, data }` like a component field's
 * item (stored: component model id, data by field id; API: component apiId, data by apiId).
 */
export interface RichTextComponentItem {
    id?: string;
    component: string;
    data: Record<string, unknown>;
}
/** The component item of an embed node's attributes, or null when it doesn't hold one. */
export declare function componentItemOf(attrs: RichTextNode["attrs"]): RichTextComponentItem | null;
/**
 * The component items a document embeds, in document order (block and inline). Items inside
 * an item's own data (a component's rich text or component fields) aren't included.
 */
export declare function richTextComponents(document: RichTextNode): RichTextComponentItem[];
/**
 * A rich text value with every embedded component item replaced by `map(item)`: how stored
 * and API data convert, and how items get ids. Only nodes on the way to an embed are copied;
 * a value without component embeds comes back as it is. Works on unchecked values: anything
 * that isn't node-shaped is kept.
 */
export declare function mapRichTextComponents(value: unknown, map: (item: RichTextComponentItem) => RichTextComponentItem): unknown;
/**
 * The entry ids a field's value points at: a reference's targets, or the entries a rich text
 * field embeds. Lists contribute every item's ids. Invalid values contribute nothing.
 */
export declare function referencedEntryIds(field: {
    type: string;
    list: boolean;
}, value: unknown): string[];
/** Escapes text for HTML, e.g. in `renderEmbed` output. */
export declare const escapeHtml: (text: string) => string;
/**
 * Whether a link may point at `href`: http(s) and mailto addresses, and paths starting with
 * `/`, `#` or `?`. Anything else, such as `javascript:` or `data:`, could run script or load
 * content where the link is rendered.
 */
export declare function isSafeLinkHref(href: string): boolean;
/**
 * An embedded asset as the renderers need it: an item of a rich text field's `assets` in the
 * Content API (`id url mimeType fileName alt width height srcSet`).
 */
export interface RichTextAsset {
    id: string;
    url: string;
    mimeType?: string | null;
    fileName?: string | null;
    alt?: string | null;
    width?: number | null;
    height?: number | null;
    /** Resized candidates (`<url> 640w, …`), when the deployment resizes images (imgproxy). */
    srcSet?: string | null;
}
/** An asset embed node's attributes: the node's alt text and caption override the asset's. */
export interface RichTextAssetEmbed {
    assetId: string;
    alt: string | null;
    caption: string | null;
}
export interface RichTextRenderOptions {
    /** Output for an embedded entry, e.g. a card built from the field's `references`. */
    renderEmbed?: (entryId: string) => string;
    /** The embedded assets (the field's `assets`). Embeds of assets not listed are left out. */
    assets?: readonly RichTextAsset[];
    /** Output for an asset embed, instead of `assetEmbedHtml`. */
    renderAsset?: (embed: RichTextAssetEmbed, asset: RichTextAsset) => string;
    /**
     * Output for an embedded component item, block or `inline`, instead of
     * `componentEmbedHtml`. Return "" to leave it out.
     */
    renderComponent?: (item: RichTextComponentItem, inline: boolean) => string;
}
/**
 * The default HTML of an asset embed: a `figure` with an `img` for images (alt text, `srcset`
 * when the asset has resized candidates, its dimensions, lazy loading), a link to the file
 * otherwise, and the caption as `figcaption`.
 */
export declare function assetEmbedHtml(embed: RichTextAssetEmbed, asset: RichTextAsset): string;
/**
 * The default HTML of an embedded component item: an empty `div` (a `span` inline) carrying
 * the component's apiId, the item's id and its data as JSON, for a script or a framework
 * renderer to hydrate: `<div data-component="Callout" data-id="cmp_…" data-props="{…}"></div>`.
 */
export declare function componentEmbedHtml(item: RichTextComponentItem, inline: boolean): string;
export declare function richTextToHtml(document: RichTextNode | null | undefined, options?: RichTextRenderOptions): string;
/** Text content, blocks separated by blank lines: for excerpts, meta descriptions and search. */
export declare function richTextToPlainText(document: RichTextNode | null | undefined): string;
/** CommonMark with GitHub tables and strikethrough. Underline has no Markdown and is dropped. */
export declare function richTextToMarkdown(document: RichTextNode | null | undefined, options?: RichTextRenderOptions): string;
