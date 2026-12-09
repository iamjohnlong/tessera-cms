/**
 * Studio theming (EXT-07): an install or a project can replace the product name, the logo and
 * the accent colour. One accent colour is turned into the light and dark theme's tokens, each
 * shifted in lightness (OKLCH, hue kept) until text on it and it on the page reach WCAG AA.
 */

export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
/** WCAG AA for normal text. */
export const MIN_CONTRAST = 4.5;
export const PRODUCT_NAME_MAX_LENGTH = 40;

/** The pages the accent is checked against: the light and the dark theme's surfaces. */
const LIGHT_SURFACE = "#ffffff";
const DARK_SURFACE = "#141416";
const DARK_FOREGROUND = "#0b0b14";

type Rgb = [number, number, number];

const toLinear = (channel: number) =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
const fromLinear = (channel: number) =>
  channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055;

function parseHex(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function toHex(rgb: Rgb): string {
  return `#${rgb
    .map((channel) =>
      Math.round(Math.min(1, Math.max(0, channel)) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** WCAG relative luminance. */
function luminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map(toLinear) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The WCAG contrast ratio of two colours, 1–21. */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/** sRGB → OKLCH (lightness 0–1, chroma, hue in radians). */
function toOklch(hex: string): [number, number, number] {
  const [r, g, b] = parseHex(hex).map(toLinear) as Rgb;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), Math.atan2(B, A)];
}

/** OKLCH → sRGB hex; chroma is reduced until the colour fits in sRGB. */
function fromOklch(L: number, C: number, h: number): string {
  for (let chroma = C; ; chroma *= 0.95) {
    const A = chroma * Math.cos(h);
    const B = chroma * Math.sin(h);
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
    const rgb: Rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
    if (rgb.every((channel) => channel >= -0.0001 && channel <= 1.0001) || chroma < 0.001) {
      return toHex(rgb.map(fromLinear) as Rgb);
    }
  }
}

/**
 * The colour closest to `hex` in lightness (same hue) with at least MIN_CONTRAST against
 * `against`, moving towards `direction` ("darker" or "lighter").
 */
function withContrast(hex: string, against: string, direction: "darker" | "lighter"): string {
  if (contrastRatio(hex, against) >= MIN_CONTRAST) return hex;
  const [L, C, h] = toOklch(hex);
  // Binary search on lightness between the colour and black/white.
  let [low, high] = direction === "darker" ? [0, L] : [L, 1];
  for (let step = 0; step < 24; step++) {
    const middle = (low + high) / 2;
    const passes = contrastRatio(fromOklch(middle, C, h), against) >= MIN_CONTRAST;
    if (direction === "darker") [low, high] = passes ? [middle, high] : [low, middle];
    else [low, high] = passes ? [low, middle] : [middle, high];
  }
  return fromOklch(direction === "darker" ? low : high, C, h);
}

export interface AccentTokens {
  primary: string;
  primaryForeground: string;
}

/** The accent's tokens for each theme, adjusted for contrast, and the contrast they reach. */
export interface AccentTheme {
  light: AccentTokens;
  dark: AccentTokens;
  contrast: { light: number; dark: number };
  /** Whether the colour was changed to reach the contrast. */
  adjusted: { light: boolean; dark: boolean };
}

/** Turns one accent colour (`#rrggbb`) into the light and dark theme's accent tokens. */
export function accentTheme(hex: string): AccentTheme {
  const color = hex.toLowerCase();
  // Light: white text on the accent and the accent on white both need contrast.
  const light = withContrast(color, LIGHT_SURFACE, "darker");
  // Dark: the accent as text on the dark surface, with near-black text on it.
  const dark = withContrast(color, DARK_SURFACE, "lighter");
  return {
    light: { primary: light, primaryForeground: "#ffffff" },
    dark: { primary: dark, primaryForeground: DARK_FOREGROUND },
    contrast: {
      light: contrastRatio(light, LIGHT_SURFACE),
      dark: contrastRatio(dark, DARK_SURFACE),
    },
    adjusted: { light: light !== color, dark: dark !== color },
  };
}

/**
 * The CSS that applies an accent: the Studio's tokens (packages/ui styles.css) for the light
 * and the dark theme.
 */
export function accentCss(hex: string): string {
  const { light, dark } = accentTheme(hex);
  const tokens = (tokens: AccentTokens, ring: number, soft: string) =>
    `--ui-primary:${tokens.primary};--ui-primary-foreground:${tokens.primaryForeground};--ui-ring:color-mix(in oklab,${tokens.primary} ${ring}%,transparent);--ui-ring-border:${tokens.primary};--tessera-brand-soft:${soft}`;
  return `:root{${tokens(light, 28, `color-mix(in oklab,${light.primary} 9%,#ffffff)`)}}[data-theme="dark"]{${tokens(dark, 35, `color-mix(in oklab,${dark.primary} 12%,transparent)`)}}`;
}

/** Mixes `top` over `bottom` with `alpha`, per sRGB channel, the way browsers composite. */
function mixHex(top: string, bottom: string, alpha: number): string {
  const [a, b] = [parseHex(top), parseHex(bottom)];
  return toHex(a.map((channel, index) => channel * alpha + (b[index] ?? 0) * (1 - alpha)) as Rgb);
}

/** The sign-in panel's colours for an accent (see `signInPanel`). */
export interface SignInPanelColors {
  /** The panel's dark base. */
  base: string;
  /** The glows' colour: the light theme's accent, which white text already contrasts with. */
  glow: string;
  /** The glows' strongest opacity, in the corners. */
  glowAlpha: number;
  /** White text's opacity for secondary text, the lowest that keeps contrast everywhere. */
  mutedAlpha: number;
  /** Contrast of secondary text on the brightest spot of the panel. */
  mutedContrast: number;
}

/** The faint white grid drawn over the sign-in panel. */
const PANEL_GRID_ALPHA = 0.06;

/**
 * The sign-in page's brand panel for an accent: a near-black base with accent glows, and the
 * secondary text opacity that keeps every text at MIN_CONTRAST on the panel's brightest spot (the
 * strongest glow under a grid line), whatever the colour.
 */
export function signInPanel(hex: string): SignInPanelColors {
  const base = "#09090b";
  const glow = accentTheme(hex).light.primary;
  const glowAlpha = 0.45;
  const brightest = mixHex("#ffffff", mixHex(glow, base, glowAlpha), PANEL_GRID_ALPHA);
  let mutedAlpha = 0.6;
  while (
    mutedAlpha < 1 &&
    contrastRatio(mixHex("#ffffff", brightest, mutedAlpha), brightest) < MIN_CONTRAST
  ) {
    mutedAlpha = Math.round((mutedAlpha + 0.05) * 100) / 100;
  }
  return {
    base,
    glow,
    glowAlpha,
    mutedAlpha,
    mutedContrast: contrastRatio(mixHex("#ffffff", brightest, mutedAlpha), brightest),
  };
}
