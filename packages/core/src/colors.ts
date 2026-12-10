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

const HEX = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i;

/** A stored color in every output form; null when it isn't a hex color. */
export function colorValue(stored: unknown): ColorValue | null {
  if (typeof stored !== "string") return null;
  const match = HEX.exec(stored);
  if (!match?.[1]) return null;
  const rgb = match[1].toLowerCase();
  const channel = (index: number) => Number.parseInt(rgb.slice(index, index + 2), 16);
  const alpha = match[2] ? Number.parseInt(match[2], 16) / 255 : 1;
  const a = Math.round(alpha * 1000) / 1000;
  const rgba = { r: channel(0), g: channel(2), b: channel(4), a };
  return {
    hex: a === 1 ? `#${rgb}` : `#${rgb}${match[2]?.toLowerCase()}`,
    rgba,
    css: `rgb(${rgba.r} ${rgba.g} ${rgba.b}${a === 1 ? "" : ` / ${a}`})`,
  };
}

/** A written color value as stored: a color object becomes its `hex`; anything else is as given. */
export function colorInput(value: unknown): unknown {
  return typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "hex" in value &&
    typeof value.hex === "string"
    ? value.hex
    : value;
}
