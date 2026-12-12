import { verifyWebhook } from "@tessera-cms/client";
import { revalidateTag } from "next/cache";

/**
 * The receiver of a Tessera webhook (Studio → Settings → Webhooks; events: publish, unpublish
 * and delete of entries, and asset changes). An event lists the surrogate keys of the cached
 * reads it makes stale (`cacheTags`, docs/WEBHOOKS.md): the same keys `lib/tessera.ts` tagged
 * its cached copies with, so only pages that read the changed content are rendered again.
 */
export async function POST(request: Request) {
  const secret = process.env.TESSERA_WEBHOOK_SECRET;
  if (!secret) return Response.json({ error: "TESSERA_WEBHOOK_SECRET isn't set" }, { status: 500 });
  // The signature covers the body exactly as it was sent.
  const body = await request.text();
  if (!(await verifyWebhook({ secret, body, headers: request.headers }))) {
    return Response.json({ error: "Invalid signature" }, { status: 401 });
  }
  const event: { cacheTags?: string[] } = JSON.parse(body);
  const tags = event.cacheTags ?? [];
  // The next request waits for fresh content instead of getting the stale copy once more.
  for (const tag of tags) revalidateTag(tag, { expire: 0 });
  return Response.json({ revalidated: tags });
}
