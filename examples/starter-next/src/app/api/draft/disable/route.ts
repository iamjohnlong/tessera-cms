import { cookies, draftMode } from "next/headers";
import { localPath, PREVIEW_COOKIE } from "~/lib/site";

/** Leaves preview mode and returns to `?to=`. */
export async function GET(request: Request) {
  (await draftMode()).disable();
  (await cookies()).delete(PREVIEW_COOKIE);
  return new Response(null, {
    status: 307,
    headers: { Location: localPath(new URL(request.url).searchParams.get("to")) },
  });
}
