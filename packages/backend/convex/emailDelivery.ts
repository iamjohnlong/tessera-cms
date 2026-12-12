import { SIGNATURE_HEADER, signWebhook } from "@tessera-cms/core";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { emailMessageV } from "./lib/email";

/** Retries of a webhook email that didn't get a 2xx: 30 s, 1, 2, 4 minutes. */
const MAX_ATTEMPTS = 5;

/**
 * The webhook email transport (lib/email.ts): POSTs the email as JSON to `EMAIL_WEBHOOK_URL`,
 * signed with `EMAIL_WEBHOOK_SECRET` like Tessera's webhooks (`Tessera-Signature`, verified with
 * `verifyWebhook` from @tessera-cms/core), so a relay of your own can hand it to SMTP or any
 * provider. Retries with backoff until it gets a 2xx.
 */
export const postWebhook = internalAction({
  args: { message: emailMessageV, attempt: v.number() },
  returns: v.null(),
  handler: async (ctx, { message, attempt }): Promise<null> => {
    const url = process.env.EMAIL_WEBHOOK_URL;
    if (!url) return null;
    const body = JSON.stringify({ type: "email.send", ...message });
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    const secret = process.env.EMAIL_WEBHOOK_SECRET;
    if (secret) {
      headers[SIGNATURE_HEADER] = await signWebhook(secret, Math.floor(Date.now() / 1000), body);
    }
    let problem: string | null;
    try {
      const response = await fetch(url, { method: "POST", headers, body });
      problem = response.ok ? null : `HTTP ${response.status}`;
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
    if (problem === null) return null;
    if (attempt + 1 < MAX_ATTEMPTS) {
      await ctx.scheduler.runAfter(30_000 * 2 ** attempt, internal.emailDelivery.postWebhook, {
        message,
        attempt: attempt + 1,
      });
    } else {
      console.error(`Email webhook gave up after ${MAX_ATTEMPTS} attempts: ${problem}`);
    }
    return null;
  },
});
