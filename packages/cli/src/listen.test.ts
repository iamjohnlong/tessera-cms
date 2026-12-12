import { verifyWebhook } from "@tessera-cms/core";
import { describe, expect, it, vi } from "vitest";
import { forwardDelivery } from "./listen";

describe("tessera listen", () => {
  const secret = "whsec_listen_test_secret";
  const delivery = { _id: "d1", event: "entry.publish", body: '{"type":"entry.publish"}' };

  it("forwards deliveries signed with the session's secret", async () => {
    let request: Request | undefined;
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      request = new Request(url, init);
      return new Response(null, { status: 204 });
    });
    const outcome = await forwardDelivery(
      "http://localhost:3001/hook",
      secret,
      delivery,
      fetchImpl,
    );
    expect(outcome).toMatchObject({ ok: true, responseStatus: 204 });
    expect(request?.headers.get("Tessera-Event")).toBe("entry.publish");
    expect(request?.headers.get("Tessera-Delivery")).toBe("d1");
    const body = (await request?.text()) ?? "";
    expect(body).toBe(delivery.body);
    expect(await verifyWebhook({ secret, headers: request?.headers ?? {}, body })).toBe(true);
  });

  it("reports answers that aren't 2xx and unreachable URLs as failures", async () => {
    const failing = vi.fn(async () => new Response("nope", { status: 500 }));
    expect(
      await forwardDelivery("http://localhost:3001/hook", secret, delivery, failing),
    ).toMatchObject({ ok: false, responseStatus: 500, responseText: "nope" });
    const down = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    expect(
      await forwardDelivery("http://localhost:3001/hook", secret, delivery, down),
    ).toMatchObject({
      ok: false,
      responseText: "Couldn't reach http://localhost:3001/hook: fetch failed",
    });
  });
});
