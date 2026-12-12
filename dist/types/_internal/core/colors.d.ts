/**
 * Color fields (FT-10): stored as `#rrggbb` or `#rrggbbaa`; the GraphQL and REST APIs read them
 * in three forms at once (docs/CONTENT-API.md). Writes take the hex string, or a color object
 * as the APIs return it (its `hex` is used), so a read value can be written back.
 */
export interface ColorRgba {
    r: number;
    g: number;
    b: number;
    /** 0 to 1. */
    a: number;
}
export interface ColorValue {
    /** Lowercase `#rrggbb`, or `#rrggbbaa` when not fully opaque. */
    hex: string;
    rgba: ColorRgba;
    /** `rgb(30 41 59)`, or `rgb(30 41 59 / 0.5)` with transparency: CSS Color 4 syntax. */
    css: string;
}
/** A stored color in every output form; null when it isn't a hex color. */
export declare function colorValue(stored: unknown): ColorValue | null;
/** A written color value as stored: a color object becomes its `hex`; anything else is as given. */
export declare function colorInput(value: unknown): unknown;
