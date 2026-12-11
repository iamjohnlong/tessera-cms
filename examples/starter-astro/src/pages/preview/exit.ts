import type { APIRoute } from "astro";
import { localPath, PREVIEW_COOKIE } from "~/lib/site";

/** Leaves preview mode and returns to `?to=`. */
export const GET: APIRoute = ({ url, cookies, redirect }) => {
  cookies.delete(PREVIEW_COOKIE, { path: "/" });
  return redirect(localPath(url.searchParams.get("to")));
};
