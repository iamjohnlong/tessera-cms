import { localeOf } from "#shared/site";

/** `/[locale]/…` exists for the site's locales only. */
export default defineNuxtRouteMiddleware((to) => {
  if (typeof to.params.locale === "string" && !localeOf(to.params.locale)) {
    return abortNavigation(createError({ statusCode: 404, statusMessage: "Not found" }));
  }
});
