import type { HttpRouter } from "convex/server";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { bodyOf, handler } from "./transferHttp";

/**
 * `POST /management/v1/webhooks/listen`: starts a `tessera listen` session (convex/
 * webhookListeners.ts) and answers where to subscribe for its deliveries and how to sign them.
 */
export function registerWebhookListenerRoutes(http: HttpRouter): void {
  http.route({
    path: "/management/v1/webhooks/listen",
    method: "POST",
    handler: handler(async (ctx, token, request) => {
      const body = await bodyOf(
        request,
        v.object({
          forward: v.string(),
          events: v.optional(v.array(v.string())),
          models: v.optional(v.array(v.string())),
          webhook: v.optional(v.string()),
        }),
        "{ forward, events?, models?, webhook? }",
      );
      return await ctx.runMutation(internal.webhookListeners.start, { token, ...body });
    }),
  });
}
