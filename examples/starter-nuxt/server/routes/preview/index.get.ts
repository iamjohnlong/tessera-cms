import { createHttpClient } from "@tessera-cms/client";
import { localPath, PREVIEW_COOKIE } from "#shared/site";

/**
 * Starts a preview: `/preview?token={token}&to=/{locale}/blog/{slug}` is the preview URL
 * template of the Studio. It checks the token against Tessera and keeps it in an httpOnly
 * cookie for the visit's reads.
 */
export default defineEventHandler(async (event) => {
  const query = getQuery(event);
  const token = typeof query.token === "string" ? query.token : "";
  if (!token) throw createError({ statusCode: 400, statusMessage: "A preview link needs a token" });
  try {
    await createHttpClient({ url: tesseraConfig().url, token }).request("{ __typename }");
  } catch {
    throw createError({
      statusCode: 401,
      statusMessage: "This preview link is invalid or expired",
    });
  }
  // `SameSite=None` in production: the Studio frames the site from another origin.
  setCookie(event, PREVIEW_COOKIE, token, {
    httpOnly: true,
    path: "/",
    secure: !import.meta.dev,
    sameSite: import.meta.dev ? "lax" : "none",
  });
  return sendRedirect(event, localPath(typeof query.to === "string" ? query.to : null), 307);
});
