/**
 * Image transforms through imgproxy (https://imgproxy.net): resize, crop around a focal point,
 * convert, compress, scale for high-density screens and blur, with signed URLs so nobody else
 * can ask the server for arbitrary sizes.
 */
export declare const IMAGE_FITS: readonly ["cover", "contain", "stretch"];
export declare const IMAGE_FORMATS: readonly ["webp", "avif", "jpg", "png"];
export interface ImageTransform {
    width?: number | undefined;
    height?: number | undefined;
    /** cover: fill the box and crop (around the focal point); contain: fit inside; stretch. */
    fit?: (typeof IMAGE_FITS)[number] | undefined;
    format?: (typeof IMAGE_FORMATS)[number] | undefined;
    /** 1–100. */
    quality?: number | undefined;
    /** Device pixel ratio, 1–4: multiplies width and height. */
    dpr?: number | undefined;
    /** Gaussian blur sigma, 0.1–100. */
    blur?: number | undefined;
}
export interface FocalPoint {
    /** 0 (left) to 1 (right). */
    x: number;
    /** 0 (top) to 1 (bottom). */
    y: number;
}
export interface ImgproxyConfig {
    /** Where imgproxy runs, e.g. `https://img.example.com`. */
    baseUrl: string;
    /** Hex-encoded key and salt, as set on imgproxy (`IMGPROXY_KEY`, `IMGPROXY_SALT`). */
    key: string;
    salt: string;
}
/** Why a transform can't be used, or null. */
export declare function checkTransform(transform: ImageTransform): string | null;
/** The path imgproxy processes: options, then the base64url-encoded source and the format. */
export declare function imgproxyPath(sourceUrl: string, transform: ImageTransform, focalPoint?: FocalPoint | null): string;
/** The full imgproxy URL for `path`, signed with the key and salt. */
export declare function signImgproxyPath(config: ImgproxyConfig, path: string): Promise<string>;
/** The largest originals image transforms take (AST-03); 0 turns a limit off. */
export interface TransformSourceLimits {
    /** Width × height, in millions of pixels. */
    maxMegapixels: number;
    /** File size in bytes. */
    maxBytes: number;
}
/**
 * Why an original is too large to transform, or null. Decoding a huge image costs the image
 * server memory and time for every size asked of it, so originals over the limits are served as
 * they are or refused (the deployment decides, docs/ASSETS.md). An image whose size isn't known
 * yet is judged by its bytes only.
 */
export declare function transformSourceProblem(source: {
    width?: number | undefined;
    height?: number | undefined;
    size: number;
}, limits: TransformSourceLimits): string | null;
