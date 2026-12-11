import { localPath, PREVIEW_COOKIE } from "#shared/site";

/** Leaves preview mode and returns to `?to=`. */
export default defineEventHandler((event) => {
  deleteCookie(event, PREVIEW_COOKIE, { path: "/" });
  const { to } = getQuery(event);
  return sendRedirect(event, localPath(typeof to === "string" ? to : null), 307);
});
