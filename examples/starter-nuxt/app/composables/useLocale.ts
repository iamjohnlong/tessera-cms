import { type Locale, localeOf } from "#shared/site";

/** The route's locale (`/[locale]/…`; the middleware already refused any other). */
export function useLocale(): ComputedRef<Locale> {
  const route = useRoute();
  return computed(() => localeOf(String(route.params.locale)) ?? "en");
}

/** The fallback chain for a locale: German falls back to English. */
export const localeChain = (locale: Locale): Locale[] =>
  locale === "en" ? ["en"] : [locale, "en"];
