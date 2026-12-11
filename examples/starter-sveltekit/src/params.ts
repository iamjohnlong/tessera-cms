import { defineParams } from "@sveltejs/kit/params";
import { localeOf } from "#lib/site.ts";

/** `[locale=locale]` matches the site's locales only, typed as `Locale`. */
export const params = defineParams({
  locale: (param) => localeOf(param) ?? undefined,
});
