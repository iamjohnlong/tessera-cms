import type { HttpRouter } from "convex/server";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { type ActionCtx, httpAction } from "../_generated/server";
import { SIGNED_ASSET_PATH } from "./assetUrls";
import { contentDisposition, SAFE_FILE_HEADERS } from "./fileHeaders";
import { envNumber, tooMany } from "./rateLimits";
import { clientIp } from "./tokenIp";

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

/**
 * An image whose location check (AST-02) hasn't finished: 404 with a short `Retry-After`; one
 * whose check failed: a plain 404. Its file isn't served until the check clears it.
 */
const withheld = (failed: boolean) =>
  new Response(failed ? "This file isn't available" : "This file is being processed", {
    status: 404,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      ...(failed ? {} : { "Retry-After": "2" }),
    },
  });

/**
 * Counts the bytes served on the usage dashboard and takes the request from the client IP's
 * asset bucket, in one mutation (convex/usage.ts `recordBandwidth`). A 429 response once the
 * client's limit is used up, else null.
 */
async function meter(
  ctx: ActionCtx,
  request: Request,
  file: { projectId: Id<"projects">; bytes: number; exact: boolean },
): Promise<Response | null> {
  const limited = await ctx.runMutation(internal.usage.recordBandwidth, {
    ...file,
    ip: (await clientIp(ctx, request)) ?? "unknown",
    perMinute: envNumber("TESSERA_RATE_LIMIT_ASSETS", 600),
  });
  return limited ? tooMany(limited.retryAfterMs) : null;
}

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
        // An original over the transform limits, refused (TESSERA_TRANSFORM_OVERSIZE=refuse).
        if (file.kind === "refused") return text(422, file.message);
        if (file.kind === "withheld") return withheld(file.failed);
        // Says why a transform gives the original (AST-03, docs/ASSETS.md).
        const note: Record<string, string> = file.note
          ? { "X-Tessera-Transform": `original; ${file.note}` }
          : {};
        if (file.kind === "redirect") {
          // R2 files: the bucket serves them; metered at the file's size (0 for imgproxy).
          const limited = await meter(ctx, request, {
            projectId: file.projectId,
            bytes: file.size,
            exact: false,
          });
          if (limited) return limited;
          return new Response(null, {
            status: 302,
            headers: { Location: file.url, "Cache-Control": "private, no-store", ...note },
          });
        }
        const blob = await ctx.storage.get(file.storageId);
        if (!blob) return text(404, "The file is gone");
        // Usage dashboard (convex/usage.ts): streamed here, so the bytes are exact.
        const limited = await meter(ctx, request, {
          projectId: file.projectId,
          bytes: blob.size,
          exact: true,
        });
        if (limited) return limited;
        return new Response(blob, {
          headers: {
            // Unsafe types go out as downloads (lib/fileHeaders.ts); nosniff and the sandbox
            // CSP keep a navigated-to file from running script. `<img>` still shows SVGs.
            "Content-Type": file.mimeType,
            "Content-Length": String(blob.size),
            "Content-Disposition": contentDisposition(file.mimeType, file.fileName),
            ...SAFE_FILE_HEADERS,
            "Cache-Control": "private, no-store",
            "X-Robots-Tag": "noindex",
            "Access-Control-Allow-Origin": "*",
            ...note,
          },
        });
      }
      const assetId = url.pathname.slice("/assets/".length).split("/")[0] ?? "";
      const file = await ctx.runQuery(internal.assetFiles.publicFile, { assetId });
      if (!file) return text(404, "No such asset");
      if (file.kind === "withheld") return withheld(file.failed);
      // Served by storage after the redirect: estimated at the file's size.
      const limited = await meter(ctx, request, {
        projectId: file.projectId,
        bytes: file.size,
        exact: false,
      });
      if (limited) return limited;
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
