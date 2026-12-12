/**
 * Assets: uploaded files. This module holds what the backend, the Studio and the APIs share: how
 * MIME types are matched and grouped, and reading an image's size from its bytes.
 */
/** `type/subtype` or `type/*`, lowercase. */
export declare const MIME_PATTERN: RegExp;
/** Whether `mimeType` is allowed by `patterns` (no patterns: anything is). */
export declare function mimeAllowed(patterns: readonly string[] | undefined, mimeType: string): boolean;
export declare const ASSET_KINDS: readonly ["image", "video", "audio", "document", "other"];
export type AssetKind = (typeof ASSET_KINDS)[number];
/** The group a MIME type belongs to, for filtering the library. */
export declare function assetKind(mimeType: string): AssetKind;
export interface ImageSize {
    width: number;
    height: number;
}
/**
 * An image's width and height from its first bytes, for PNG, JPEG (honoring EXIF rotation),
 * GIF, WebP, AVIF/HEIC and SVG; null for anything else or a truncated header.
 */
export declare function imageSize(bytes: Uint8Array): ImageSize | null;
export declare const assetKindV: import("convex/values").VUnion<"audio" | "document" | "image" | "other" | "video", [import("convex/values").VLiteral<"image", "required">, import("convex/values").VLiteral<"video", "required">, import("convex/values").VLiteral<"audio", "required">, import("convex/values").VLiteral<"document", "required">, import("convex/values").VLiteral<"other", "required">], "required", never>;
export declare const focalPointV: import("convex/values").VObject<{
    x: number;
    y: number;
}, {
    x: import("convex/values").VFloat64<number, "required">;
    y: import("convex/values").VFloat64<number, "required">;
}, "required", "x" | "y">;
