import type { HttpRouter } from "convex/server";
import { internal } from "../_generated/api";
import { httpAction } from "../_generated/server";
import { SIGNED_ASSET_PATH } from "./assetUrls";

/**
 * Asset file routes (docs/ASSETS.md):
 * - `GET /assets/{assetId}/{fileName}`: a public asset's current file (a redirect to storage),
 *   cacheable, with `Surrogate-Key: a:{assetId}` so a replacement can purge it;
 * - `GET /assets/signed/{assetId}/{fileName}?exp=…&sig=…[&t=…]`: any asset's file while the
 *   signature holds, streamed and never cached publicly; a transform redirects to imgproxy.
 */

const text = (status: number, body: string) =>
  new Response(body, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });

export function registerAssetRoutes(http: HttpRouter) {
  http.route({
    pathPrefix: "/assets/",
    method: "GET",
    handler: httpAction(async (ctx, request) => {
      const url = new URL(request.url);
      if (url.pathname.startsWith(SIGNED_ASSET_PATH)) {
        const assetId = url.pathname.slice(SIGNED_ASSET_PATH.length).split("/")[0] ?? "";
        const file = await ctx.runQuery(internal.assetFiles.signedFile, {
          assetId,
          expires: url.searchParams.get("exp") ?? "",
          sig: url.searchParams.get("sig") ?? "",
          transform: url.searchParams.get("t") ?? "",
          now: Date.now(),
        });
        if (!file) return text(403, "This link has expired or isn't valid");
        if (file.kind === "redirect") {
          return new Response(null, {
            status: 302,
            headers: { Location: file.url, "Cache-Control": "private, no-store" },
          });
        }
        const blob = await ctx.storage.get(file.storageId);
        if (!blob) return text(404, "The file is gone");
        // Usage dashboard (convex/usage.ts): streamed here, so the bytes are exact.
        await ctx.runMutation(internal.usage.recordBandwidth, {
          projectId: file.projectId,
          bytes: blob.size,
          exact: true,
        });
        return new Response(blob, {
          headers: {
            "Content-Type": file.mimeType,
            "Content-Length": String(blob.size),
            "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
            "Cache-Control": "private, no-store",
            "X-Robots-Tag": "noindex",
            "Access-Control-Allow-Origin": "*",
          },
        });
      }
      const assetId = url.pathname.slice("/assets/".length).split("/")[0] ?? "";
      const file = await ctx.runQuery(internal.assetFiles.publicFile, { assetId });
      if (!file) return text(404, "No such asset");
      // Served by storage after the redirect: estimated at the file's size.
      await ctx.runMutation(internal.usage.recordBandwidth, {
        projectId: file.projectId,
        bytes: file.size,
        exact: false,
      });
      return new Response(null, {
        status: 302,
        headers: {
          Location: file.url,
          "Cache-Control": "public, max-age=300",
          "Surrogate-Key": `a:${assetId}`,
          "Access-Control-Allow-Origin": "*",
        },
      });
    }),
  });
}
