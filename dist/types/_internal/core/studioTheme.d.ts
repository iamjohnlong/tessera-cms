/**
 * Studio theming (EXT-07): an install or a project can replace the product name, the logo and
 * the accent colour. One accent colour is turned into the light and dark theme's tokens, each
 * shifted in lightness (OKLCH, hue kept) until text on it and it on the page reach WCAG AA.
 */
export declare const HEX_COLOR: RegExp;
/** WCAG AA for normal text. */
export declare const MIN_CONTRAST = 4.5;
export declare const PRODUCT_NAME_MAX_LENGTH = 40;
/** The WCAG contrast ratio of two colours, 1–21. */
export declare function contrastRatio(a: string, b: string): number;
export interface AccentTokens {
    primary: string;
    primaryForeground: string;
}
/** The accent's tokens for each theme, adjusted for contrast, and the contrast they reach. */
export interface AccentTheme {
    light: AccentTokens;
    dark: AccentTokens;
    contrast: {
        light: number;
        dark: number;
    };
    /** Whether the colour was changed to reach the contrast. */
    adjusted: {
        light: boolean;
        dark: boolean;
    };
}
/** Turns one accent colour (`#rrggbb`) into the light and dark theme's accent tokens. */
export declare function accentTheme(hex: string): AccentTheme;
/**
 * The CSS that applies an accent: the Studio's tokens (packages/ui styles.css) for the light
 * and the dark theme.
 */
export declare function accentCss(hex: string): string;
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
/**
 * The sign-in page's brand panel for an accent: a near-black base with accent glows, and the
 * secondary text opacity that keeps every text at MIN_CONTRAST on the panel's brightest spot (the
 * strongest glow under a grid line), whatever the colour.
 */
export declare function signInPanel(hex: string): SignInPanelColors;
