/**
 * The postMessage protocol between a preview (the overlay, in the Studio's preview iframe) and
 * the Studio. Every message is a plain object tagged with its sender and the protocol version.
 *
 * 1. The overlay posts `ready` to its parent window, once per Studio origin it trusts.
 * 2. The Studio checks that `ready` came from its own preview frame and that frame's origin, then
 *    answers `hello` with a fresh `session` and what it's editing.
 * 3. From then on the overlay accepts messages only from that origin with that session, and
 *    sends `focus` and `block` with the session; the Studio accepts them only from its frame.
 *
 * Both sides validate every message with the parsers below and drop anything else.
 */
export declare const PROTOCOL_VERSION = 1;
export declare const PREVIEW_SOURCE = "tessera-preview";
export declare const STUDIO_SOURCE = "tessera-studio";
/** A field of an entry, as the bridge names it. */
export interface FieldTarget {
    entry: string;
    /**
     * `title`, `seo.metaTitle`, `blocks[2].heading`, or a block itself: `blocks[2]`; a block may be
     * named by its item id instead: `blocks[id=cmp_x1y2z3].heading`.
     */
    path: string;
}
/**
 * A change to a list of blocks (a component list field) of the entry the Studio is editing.
 * Move and remove may name the block's component (`type`) as the preview shows it, so the Studio
 * can refuse a position that no longer holds that block.
 */
export type BlockOp = {
    kind: "move";
    entry: string;
    field: string;
    from: number;
    to: number;
    type?: string;
} | {
    kind: "remove";
    entry: string;
    field: string;
    index: number;
    type?: string;
} | {
    kind: "insert";
    entry: string;
    field: string;
    index: number;
    component: string;
};
/** A block type a list takes. */
export interface BlockType {
    apiId: string;
    displayName: string;
}
/** What the Studio is editing, sent with `hello` (and again when it changes). */
export interface EditingContext {
    entry: string;
    model: string;
    locale: string;
    /** The entry's top-level block lists: field apiId → the block types it takes. */
    blockFields: Record<string, BlockType[]>;
    /** Field names for hover labels: `<path without indices>` → display name, e.g. `blocks.heading`. */
    labels: Record<string, string>;
}
export type PreviewMessage = {
    type: "ready";
    url: string;
} | {
    type: "focus";
    session: string;
    target: FieldTarget & {
        model: string;
        locale: string;
    };
} | {
    type: "block";
    session: string;
    op: BlockOp;
};
export type StudioMessage = {
    type: "hello";
    session: string;
    context: EditingContext;
} | {
    type: "highlight";
    session: string;
    target: FieldTarget | null;
};
type Envelope<T> = T & {
    source: string;
    version: number;
};
/**
 * A field path: `title`, `seo.metaTitle`, `blocks[2].heading`, `blocks[2]`. A block is named by
 * its position or, as content source maps name it, by its item id: `blocks[id=cmp_x1y2z3]`.
 */
export declare const isFieldPath: (value: unknown) => value is string;
/** A message from a preview, or null when `data` isn't a valid one. */
export declare function parsePreviewMessage(data: unknown): PreviewMessage | null;
/** A message from the Studio, or null when `data` isn't a valid one. */
export declare function parseStudioMessage(data: unknown): StudioMessage | null;
/** `message` in its envelope, ready for postMessage. */
export declare const previewEnvelope: (message: PreviewMessage) => Envelope<PreviewMessage>;
export declare const studioEnvelope: (message: StudioMessage) => Envelope<StudioMessage>;
/**
 * The path's list positions and item ids dropped, for labels: `blocks[2].heading` and
 * `blocks[id=cmp_x1y2z3].heading` → `blocks.heading`.
 */
export declare const labelKey: (path: string) => string;
export {};
