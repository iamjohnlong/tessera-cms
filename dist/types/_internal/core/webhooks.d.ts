/**
 * Webhooks: the events Tessera sends, and how their requests are signed. A request carries
 * `Tessera-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>" with the secret>`,
 * so receivers can check it came from Tessera and is recent. `verifyWebhook` does that check.
 */
export declare const WEBHOOK_EVENTS: readonly ["entry.create", "entry.update", "entry.publish", "entry.unpublish", "entry.delete", "entry.transition", 
/** An entry's variant was published to, or removed from, a stage, or deleted (PERS-01). */
"variant.publish", "variant.unpublish", "variant.delete", "asset.create", 
/** An asset's file was replaced, keeping its id and URL (docs/ASSETS.md). */
"asset.replace", "asset.delete", 
/** An environment alias was promoted or rolled back to another environment (ENV-02). */
"environment.promote", 
/** A task was created, or marked done (COL-04, docs/COLLABORATION.md). */
"task.create", "task.complete"];
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];
export declare const SIGNATURE_HEADER = "Tessera-Signature";
/** The `Tessera-Signature` header value for `body` sent at `timestamp` (Unix seconds). */
export declare function signWebhook(secret: string, timestamp: number, body: string): Promise<string>;
/** Request headers as a fetch `Headers` or a Node-style record (any case, maybe repeated). */
export type WebhookHeaders = {
    get(name: string): string | null;
} | Record<string, string | string[] | undefined>;
/**
 * Whether a webhook request is genuine: its signature matches the raw `body` and the secret,
 * and it was signed within `toleranceSeconds` (5 minutes by default) of now, so old requests
 * can't be replayed. Pass the body exactly as received, before parsing it, and either the
 * `Tessera-Signature` header's value (`signature`) or all the request's `headers`.
 */
export declare function verifyWebhook(options: {
    secret: string;
    body: string;
    toleranceSeconds?: number;
    now?: number;
} & ({
    signature: string | null | undefined;
    headers?: undefined;
} | {
    headers: WebhookHeaders;
    signature?: undefined;
})): Promise<boolean>;
