import { error, redirect } from "@sveltejs/kit";
import { createHttpClient } from "@tessera-cms/client";
import { localPath, PREVIEW_COOKIE } from "#lib/site.ts";
import { tesseraUrl } from "#lib/tessera.server.ts";
import { dev } from "$app/env";
import type { RequestHandler } from "./$types";

/**
 * Starts a preview: `/preview?token={token}&to=/{locale}/blog/{slug}` is the preview URL
 * template of the Studio. It checks the token against Tessera and keeps it in an httpOnly
 * cookie, which `hooks.server.ts` hands to every `load` of the visit.
 */
export const GET: RequestHandler = async ({ url, cookies, fetch }) => {
  const token = url.searchParams.get("token");
  if (!token) error(400, "A preview link needs a token");
  try {
    await createHttpClient({ url: tesseraUrl(), token, fetch }).request("{ __typename }");
  } catch {
    error(401, "This preview link is invalid or has expired");
  }
  // `SameSite=None` in production: the Studio frames the site from another origin.
  cookies.set(PREVIEW_COOKIE, token, {
    httpOnly: true,
    path: "/",
    secure: !dev,
    sameSite: dev ? "lax" : "none",
  });
  redirect(307, localPath(url.searchParams.get("to")));
};
