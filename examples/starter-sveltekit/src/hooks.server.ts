import type { Handle } from "@sveltejs/kit/hooks";
import { PREVIEW_COOKIE } from "#lib/site.ts";

/** Preview mode is a cookie holding the visit's preview token (set by `/preview`). */
export const handle: Handle = ({ event, resolve }) => {
  event.locals.preview = event.cookies.get(PREVIEW_COOKIE) ?? null;
  return resolve(event, {
    transformPageChunk: ({ html }) => html.replace("%lang%", event.params.locale ?? "en"),
  });
};
