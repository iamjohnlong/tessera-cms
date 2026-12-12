import { accentCss } from "@tessera-cms/core";
import { createSignal } from "solid-js";

/**
 * Studio theming (EXT-07, docs/THEMING.md): the product name, logo, favicon and accent colour
 * of the install, or of the open project. `BrandingSync` (components/branding) applies the theme
 * to the document; the last one applied is cached per scope in localStorage, and `BRAND_SCRIPT`
 * applies it in the document head before the first paint, so reloads don't flash the default.
 */

export interface StudioTheme {
  productName: string | null;
  accentColor: string | null;
  logoUrl: string | null;
  faviconUrl: string | null;
}

export const DEFAULT_PRODUCT_NAME = "Tessera";
const DEFAULT_TITLE = "Tessera Studio";
const DEFAULT_FAVICON = "/favicon.ico";
const BRAND_KEY = "tessera:brand";
const STYLE_ID = "tessera-brand";

export const DEFAULT_THEME: StudioTheme = {
  productName: null,
  accentColor: null,
  logoUrl: null,
  faviconUrl: null,
};

/** What the head script needs per scope: `i` the install, `p:<slug>` a project. */
interface CachedTheme {
  css?: string;
  icon?: string;
  name?: string;
}

/**
 * Runs in the document head: applies the cached theme of the install, or of the project in the
 * URL, before anything paints.
 */
export const BRAND_SCRIPT = `try{var c=JSON.parse(localStorage.getItem("${BRAND_KEY}")||"{}"),m=location.pathname.match(/^\\/projects\\/([^/]+)/),b=(m&&c["p:"+decodeURIComponent(m[1])])||c.i;if(b){if(b.css){var s=document.createElement("style");s.id="${STYLE_ID}";s.textContent=b.css;document.head.appendChild(s)}if(b.icon){var l=document.querySelector('link[rel="icon"]');if(l)l.href=b.icon}if(b.name)document.title=b.name}}catch(e){}`;

const [theme, setTheme] = createSignal<StudioTheme>(DEFAULT_THEME);
/** Unsaved changes shown while editing a theme in settings; null when not previewing. */
const [preview, setPreview] = createSignal<Partial<StudioTheme> | null>(null);

/** The theme in effect, with any preview on top. */
export const studioTheme = (): StudioTheme => ({ ...theme(), ...(preview() ?? {}) });
export const productName = () => studioTheme().productName ?? DEFAULT_PRODUCT_NAME;
export { preview as themePreview, setPreview as previewTheme, setTheme as setStudioTheme };

/**
 * Applies a theme to the document: the accent's CSS variables, the favicon and the title.
 * Unless it's a preview, it's also cached for `scope` (`i` or `p:<slug>`) for the next load.
 */
export function applyTheme(next: StudioTheme, scope: string | null): void {
  const css = next.accentColor ? accentCss(next.accentColor) : "";
  let style = document.getElementById(STYLE_ID);
  if (css && !style) {
    style = document.createElement("style");
    style.id = STYLE_ID;
    document.head.append(style);
  }
  if (style) style.textContent = css;
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (icon) icon.href = next.faviconUrl ?? DEFAULT_FAVICON;
  document.title = next.productName ?? DEFAULT_TITLE;
  if (scope === null) return;
  try {
    const cache: Record<string, CachedTheme> = JSON.parse(localStorage.getItem(BRAND_KEY) ?? "{}");
    const entry: CachedTheme = {
      ...(css ? { css } : {}),
      ...(next.faviconUrl ? { icon: next.faviconUrl } : {}),
      ...(next.productName ? { name: next.productName } : {}),
    };
    if (Object.keys(entry).length > 0) cache[scope] = entry;
    else delete cache[scope];
    localStorage.setItem(BRAND_KEY, JSON.stringify(cache));
  } catch {
    // Storage full or blocked: the next load starts from the default, then catches up.
  }
}
