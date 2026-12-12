import { createHttpClient } from "@tessera-cms/client";
import { cookies, draftMode } from "next/headers";
import { localPath, PREVIEW_COOKIE } from "~/lib/site";

/**
 * Starts a preview: `/api/draft?token={token}&to=/{locale}/blog/{slug}` is the preview URL
 * template of the Studio. It checks the token against Tessera, turns Next's draft mode on and
 * keeps the token in an httpOnly cookie for the visit's reads (lib/tessera.ts).
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const token = searchParams.get("token");
  const url = process.env.TESSERA_URL;
  if (!token || !url) return new Response("A preview link needs a token", { status: 400 });
  try {
    await createHttpClient({ url, token, fetchOptions: { cache: "no-store" } }).request(
      "{ __typename }",
    );
  } catch {
    return new Response("This preview link is invalid or has expired", { status: 401 });
  }
  (await draftMode()).enable();
  // Like Next's own draft cookie: sent inside the Studio's preview frame on another site.
  const secure = process.env.NODE_ENV === "production";
  (await cookies()).set(PREVIEW_COOKIE, token, {
    httpOnly: true,
    path: "/",
    secure,
    sameSite: secure ? "none" : "lax",
  });
  return new Response(null, {
    status: 307,
    headers: { Location: localPath(searchParams.get("to")) },
  });
}
