import { type Infer } from "convex/values";
/**
 * Photo metadata (AST-02, docs/ASSETS.md): reading EXIF (camera, lens, exposure, when the photo
 * was taken, where) from an image's first bytes, and removing the location (GPS) from a file
 * without changing its length, so a large file is rewritten only where its metadata sits.
 *
 * EXIF is a TIFF structure. Its container differs per format: a JPEG APP1 segment, a PNG `eXIf`
 * chunk, a WebP `EXIF` chunk, an `Exif` item of HEIC/AVIF, or the whole file for TIFF.
 * Removing GPS empties the GPS directory in place (its entries and values become zeros, the
 * directory then has no entries) and blanks GPS values in a JPEG's XMP packet.
 */
export declare const assetGpsV: import("convex/values").VObject<{
    altitude?: number | undefined;
    lat: number;
    lng: number;
}, {
    lat: import("convex/values").VFloat64<number, "required">;
    lng: import("convex/values").VFloat64<number, "required">;
    /** Meters above sea level. */
    altitude: import("convex/values").VFloat64<number | undefined, "optional">;
}, "required", "altitude" | "lat" | "lng">;
export declare const assetExifV: import("convex/values").VObject<{
    exposureTime?: number | undefined;
    fNumber?: number | undefined;
    focalLength?: number | undefined;
    gps?: {
        altitude?: number | undefined;
        lat: number;
        lng: number;
    } | undefined;
    gpsInFile?: boolean | undefined;
    gpsRemoved?: boolean | undefined;
    iso?: number | undefined;
    lens?: string | undefined;
    make?: string | undefined;
    model?: string | undefined;
    orientation?: number | undefined;
    takenAt?: string | undefined;
}, {
    make: import("convex/values").VString<string | undefined, "optional">;
    model: import("convex/values").VString<string | undefined, "optional">;
    lens: import("convex/values").VString<string | undefined, "optional">;
    /**
     * When the photo was taken, ISO 8601: with the camera's UTC offset when it recorded one
     * (`2026-05-01T13:45:10+02:00`), else the camera's local time (`2026-05-01T13:45:10`).
     */
    takenAt: import("convex/values").VString<string | undefined, "optional">;
    /** Seconds. */
    exposureTime: import("convex/values").VFloat64<number | undefined, "optional">;
    fNumber: import("convex/values").VFloat64<number | undefined, "optional">;
    iso: import("convex/values").VFloat64<number | undefined, "optional">;
    /** Millimeters. */
    focalLength: import("convex/values").VFloat64<number | undefined, "optional">;
    /** EXIF orientation, 1–8. */
    orientation: import("convex/values").VFloat64<number | undefined, "optional">;
    /** Where it was taken; absent when the file has no location or it was removed. */
    gps: import("convex/values").VObject<{
        altitude?: number | undefined;
        lat: number;
        lng: number;
    } | undefined, {
        lat: import("convex/values").VFloat64<number, "required">;
        lng: import("convex/values").VFloat64<number, "required">;
        /** Meters above sea level. */
        altitude: import("convex/values").VFloat64<number | undefined, "optional">;
    }, "optional", "altitude" | "lat" | "lng">;
    /** The location was removed from the file on upload. */
    gpsRemoved: import("convex/values").VBoolean<boolean | undefined, "optional">;
    /** The file still holds a location that couldn't be removed (it isn't recorded here). */
    gpsInFile: import("convex/values").VBoolean<boolean | undefined, "optional">;
}, "required", "exposureTime" | "fNumber" | "focalLength" | "gps" | "gps.altitude" | "gps.lat" | "gps.lng" | "gpsInFile" | "gpsRemoved" | "iso" | "lens" | "make" | "model" | "orientation" | "takenAt">;
export type AssetExif = Infer<typeof assetExifV>;
/** Where a file's EXIF (TIFF) block is, possibly beyond the bytes at hand. */
export interface ExifLocation {
    container: "jpeg" | "png" | "webp" | "heif" | "tiff";
    /** Offset of the TIFF header (`II*\0` or `MM\0*`). */
    start: number;
    /** End of the block (exclusive). May exceed the bytes given; read that many to reach it. */
    end: number;
    /** PNG: the chunk's offset, whose CRC changes with its data. */
    chunk?: number;
}
/** Where the EXIF block of an image is, from its first bytes; null when it has none. */
export declare function locateExif(bytes: Uint8Array): ExifLocation | null;
/**
 * The photo metadata in an image's first bytes; null when there is none or it lies beyond them.
 * Parsing is defensive: a broken directory gives fewer fields, never an error.
 */
export declare function readExif(bytes: Uint8Array): AssetExif | null;
export type GpsStripResult = 
/** No location in the file. */
{
    status: "none";
}
/** `bytes` is the file's start with the location removed, the same length as before. */
 | {
    status: "removed";
    bytes: Uint8Array;
}
/** The file has a location (or may have) beyond the bytes given: give `needBytes`. */
 | {
    status: "incomplete";
    needBytes: number;
};
/**
 * Removes the location from an image's first bytes, in place in a copy: the GPS directory's
 * values and entries become zeros (it then lists nothing) and XMP GPS values become spaces. The
 * result has the same length, so the rest of the file follows unchanged.
 */
export declare function stripGps(bytes: Uint8Array): GpsStripResult;
