import { TESSERA_URL } from "astro:env/server";
import { createHttpClient } from "@tessera-cms/client";
import type { APIRoute } from "astro";
import { localPath, PREVIEW_COOKIE } from "~/lib/site";

/**
 * Starts a preview: `/preview?token={token}&to=/{locale}/blog/{slug}` is the preview URL
 * template of the Studio. It checks the token against Tessera and keeps it in an httpOnly
 * cookie, which the middleware hands to every page of the visit.
 */
export const GET: APIRoute = async ({ url, cookies, redirect }) => {
  const token = url.searchParams.get("token");
  if (!token) return new Response("A preview link needs a token", { status: 400 });
  try {
    await createHttpClient({ url: TESSERA_URL, token }).request("{ __typename }");
  } catch {
    return new Response("This preview link is invalid or has expired", { status: 401 });
  }
  // `SameSite=None` in production: the Studio frames the site from another origin.
  cookies.set(PREVIEW_COOKIE, token, {
    httpOnly: true,
    path: "/",
    secure: import.meta.env.PROD,
    sameSite: import.meta.env.PROD ? "none" : "lax",
  });
  return redirect(localPath(url.searchParams.get("to")));
};
