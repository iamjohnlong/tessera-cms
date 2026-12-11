/**
 * The languages the Studio's interface ships in (docs/STUDIO-I18N.md). English is the source:
 * its messages are bundled, and every other language falls back to them key by key.
 */

export interface Language {
  /** The language's own name, as the Account page lists it. */
  name: string;
  dir: "ltr" | "rtl";
  /**
   * The `Intl` locale for dates, numbers and lists when the browser lists no regional variant
   * of the language. Arabic keeps Western digits, as the entry data and the API show them.
   */
  intl: string;
}

export const LANGUAGES = {
  en: { name: "English", dir: "ltr", intl: "en-US" },
  de: { name: "Deutsch", dir: "ltr", intl: "de-DE" },
  es: { name: "Español", dir: "ltr", intl: "es-ES" },
  ar: { name: "العربية", dir: "rtl", intl: "ar-u-nu-latn" },
} as const satisfies Record<string, Language>;

export type LanguageCode = keyof typeof LANGUAGES;

/** A user's choice: one language, or whatever the browser asks for. */
export type LanguageChoice = LanguageCode | "system";

export const LANGUAGE_KEY = "tessera:lang";

export function isLanguageCode(value: unknown): value is LanguageCode {
  return typeof value === "string" && Object.hasOwn(LANGUAGES, value);
}

/** The first of the browser's languages the Studio ships, else English. */
export function matchLanguage(preferred: readonly string[]): LanguageCode {
  for (const tag of preferred) {
    const primary = tag.toLowerCase().split("-")[0];
    if (isLanguageCode(primary)) return primary;
  }
  return "en";
}

/**
 * The `Intl` locale for a language: the browser's own regional variant of it when it lists one
 * (so `de-AT` and `en-GB` keep their date formats), else the language's default.
 */
export function intlLocale(code: LanguageCode, preferred: readonly string[]): string {
  const fallback: string = LANGUAGES[code].intl;
  const regional = preferred.find((tag) => tag.toLowerCase().split("-")[0] === code);
  if (!regional) return fallback;
  // Keep the language's Unicode extension (its numbering system) on the regional variant.
  const extension = fallback.split("-u-")[1];
  return extension ? `${regional.split("-u-")[0]}-u-${extension}` : regional;
}

/**
 * Runs in the document head, before the first paint: sets `<html lang dir>` from the saved
 * choice or the browser's languages, so the page never lays out in the wrong direction.
 */
export const LANGUAGE_SCRIPT = `try{var c=${JSON.stringify(Object.keys(LANGUAGES))},r=${JSON.stringify(
  Object.entries<Language>(LANGUAGES)
    .filter(([, language]) => language.dir === "rtl")
    .map(([code]) => code),
)},s=localStorage.getItem("${LANGUAGE_KEY}"),l=c.indexOf(s)>=0?s:null;if(!l){var n=navigator.languages||[navigator.language];for(var i=0;i<n.length&&!l;i++){var p=String(n[i]).toLowerCase().split("-")[0];if(c.indexOf(p)>=0)l=p}}l=l||"en";var d=document.documentElement;d.lang=l;d.dir=r.indexOf(l)>=0?"rtl":"ltr"}catch(e){}`;
