import { defineMiddleware } from "astro:middleware";
import { PREVIEW_COOKIE } from "./lib/site";

/** Preview mode is a cookie holding the visit's preview token (set by `/preview`). */
export const onRequest = defineMiddleware((context, next) => {
  context.locals.preview = context.cookies.get(PREVIEW_COOKIE)?.value ?? null;
  return next();
});
