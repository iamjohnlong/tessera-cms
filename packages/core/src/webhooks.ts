/**
 * Webhooks: the events Tessera sends, and how their requests are signed. A request carries
 * `Tessera-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>" with the secret>`,
 * so receivers can check it came from Tessera and is recent. `verifyWebhook` does that check.
 */

export const WEBHOOK_EVENTS = [
  "entry.create",
  "entry.update",
  "entry.publish",
  "entry.unpublish",
  "entry.delete",
  "entry.transition",
  /** An entry's variant was published to, or removed from, a stage, or deleted (PERS-01). */
  "variant.publish",
  "variant.unpublish",
  "variant.delete",
  "asset.create",
  /** An asset's file was replaced, keeping its id and URL (docs/ASSETS.md). */
  "asset.replace",
  "asset.delete",
  /** An environment alias was promoted or rolled back to another environment (ENV-02). */
  "environment.promote",
  /** A task was created, or marked done (COL-04, docs/COLLABORATION.md). */
  "task.create",
  "task.complete",
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export const SIGNATURE_HEADER = "Tessera-Signature";

const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");

async function hmacHex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

/** The `Tessera-Signature` header value for `body` sent at `timestamp` (Unix seconds). */
export async function signWebhook(
  secret: string,
  timestamp: number,
  body: string,
): Promise<string> {
  return `t=${timestamp},v1=${await hmacHex(secret, `${timestamp}.${body}`)}`;
}

/** Compares in time that doesn't depend on where the strings differ. */
function equalStrings(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

/** Request headers as a fetch `Headers` or a Node-style record (any case, maybe repeated). */
export type WebhookHeaders =
  | { get(name: string): string | null }
  | Record<string, string | string[] | undefined>;

/** The `Tessera-Signature` header out of `headers`, whatever their shape. */
function signatureOf(headers: WebhookHeaders): string | undefined {
  if (typeof headers.get === "function") return headers.get(SIGNATURE_HEADER) ?? undefined;
  const name = SIGNATURE_HEADER.toLowerCase();
  const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1];
  return Array.isArray(entry) ? entry[0] : typeof entry === "string" ? entry : undefined;
}

/**
 * Whether a webhook request is genuine: its signature matches the raw `body` and the secret,
 * and it was signed within `toleranceSeconds` (5 minutes by default) of now, so old requests
 * can't be replayed. Pass the body exactly as received, before parsing it, and either the
 * `Tessera-Signature` header's value (`signature`) or all the request's `headers`.
 */
export async function verifyWebhook(
  options: {
    secret: string;
    body: string;
    toleranceSeconds?: number;
    now?: number;
  } & (
    | { signature: string | null | undefined; headers?: undefined }
    | { headers: WebhookHeaders; signature?: undefined }
  ),
): Promise<boolean> {
  const header = options.headers ? signatureOf(options.headers) : options.signature;
  const parts = new Map(
    (header ?? "").split(",").map((part) => {
      const [key = "", ...value] = part.trim().split("=");
      return [key, value.join("=")] as const;
    }),
  );
  const timestamp = Number(parts.get("t"));
  const signature = parts.get("v1");
  if (!Number.isInteger(timestamp) || !signature) return false;
  const now = Math.floor((options.now ?? Date.now()) / 1000);
  if (Math.abs(now - timestamp) > (options.toleranceSeconds ?? 300)) return false;
  return equalStrings(signature, await hmacHex(options.secret, `${timestamp}.${options.body}`));
}
