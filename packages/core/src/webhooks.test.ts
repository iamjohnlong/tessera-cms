import { describe, expect, it } from "vitest";
import { signWebhook, verifyWebhook } from "./webhooks";

describe("webhook signatures", () => {
  const secret = "whsec_test";
  const body = '{"type":"entry.publish"}';
  const now = 1_800_000_000_000;
  const timestamp = now / 1000;

  it("verify what was signed, recently, with the same secret and body", async () => {
    const signature = await signWebhook(secret, timestamp, body);
    expect(signature).toMatch(/^t=1800000000,v1=[0-9a-f]{64}$/);
    expect(await verifyWebhook({ secret, signature, body, now })).toBe(true);
    expect(await verifyWebhook({ secret: "whsec_other", signature, body, now })).toBe(false);
    expect(await verifyWebhook({ secret, signature, body: `${body} `, now })).toBe(false);
    expect(await verifyWebhook({ secret, signature, body, now: now + 301_000 })).toBe(false);
    expect(await verifyWebhook({ secret, signature: "garbage", body, now })).toBe(false);
    expect(await verifyWebhook({ secret, signature: undefined, body, now })).toBe(false);
  });

  it("read the signature from fetch or Node-style headers", async () => {
    const signature = await signWebhook(secret, timestamp, body);
    const fetchHeaders = new Headers({ "tessera-signature": signature });
    expect(await verifyWebhook({ secret, headers: fetchHeaders, body, now })).toBe(true);
    expect(
      await verifyWebhook({ secret, headers: { "Tessera-Signature": [signature] }, body, now }),
    ).toBe(true);
    expect(await verifyWebhook({ secret, headers: {}, body, now })).toBe(false);
    // Signed six minutes ago: outside the default window, inside a wider one.
    const old = await signWebhook(secret, timestamp - 360, body);
    expect(await verifyWebhook({ secret, signature: old, body, now })).toBe(false);
    expect(await verifyWebhook({ secret, signature: old, body, now, toleranceSeconds: 600 })).toBe(
      true,
    );
  });
});
