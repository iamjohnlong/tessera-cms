import { redirect } from "@sveltejs/kit";
import { localPath, PREVIEW_COOKIE } from "#lib/site.ts";
import type { RequestHandler } from "./$types";

/** Leaves preview mode and returns to `?to=`. */
export const GET: RequestHandler = ({ url, cookies }) => {
  cookies.delete(PREVIEW_COOKIE, { path: "/" });
  redirect(307, localPath(url.searchParams.get("to")));
};
