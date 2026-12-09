import { describe, expect, it, vi } from "vitest";
import { AppRequestError, connect } from "./client";
import { createHost, HostError, type HostHandlers } from "./host";
import { type AppContext, appEnvelope, parseHostMessage, type Transport } from "./protocol";

/** Two ends of an in-memory channel; messages are cloned and arrive asynchronously, like
 * postMessage. */
function channel(): [Transport, Transport] {
  const handlers: [Set<(data: unknown) => void>, Set<(data: unknown) => void>] = [
    new Set(),
    new Set(),
  ];
  const end = (mine: 0 | 1): Transport => ({
    post: (message) => {
      const copy = structuredClone(message);
      queueMicrotask(() => {
        for (const handler of handlers[mine === 0 ? 1 : 0]) handler(copy);
      });
    },
    listen: (handler) => {
      handlers[mine].add(handler);
      return () => handlers[mine].delete(handler);
    },
  });
  return [end(0), end(1)];
}

const baseContext: Omit<AppContext, "session"> = {
  app: { id: "hello", name: "Hello", installationId: "inst1", config: { maxStars: 5 } },
  location: { type: "field", path: "/field.html" },
  project: { slug: "demo", name: "Demo" },
  environment: { apiId: "main" },
  locale: "en",
  theme: "light",
  scopes: ["content:read", "content:update"],
  field: {
    apiId: "rating",
    displayName: "Rating",
    type: "int",
    list: false,
    required: false,
    localized: false,
    value: 2,
    errors: [],
    disabled: false,
  },
  entry: { id: "k17", modelApiId: "Post", data: { title: "Hello", rating: 2 } },
};

function setup(handlers: HostHandlers, context: Partial<Omit<AppContext, "session">> = {}) {
  const [appSide, hostSide] = channel();
  const host = createHost({
    transport: hostSide,
    context: () => ({ ...baseContext, ...context }),
    handlers,
  });
  return { host, appSide, hostSide };
}

describe("app ↔ host", () => {
  it("handshakes, then answers requests", async () => {
    const setValue = vi.fn();
    const { host, appSide } = setup({
      "field.setValue": ({ value }) => {
        setValue(value);
        return null;
      },
      "dialog.open": ({ path, params }) => ({ result: { path, echoed: params ?? null } }),
      "entry.getData": () => ({ data: { title: "Fresh" } }),
    });
    const sdk = await connect({ transport: appSide });
    expect(host.connected()).toBe(true);
    expect(sdk.context.app.installationId).toBe("inst1");
    expect(sdk.config).toEqual({ maxStars: 5 });
    expect(sdk.field?.value()).toBe(2);

    await sdk.field?.setValue(4);
    expect(setValue).toHaveBeenCalledWith(4);
    expect(sdk.field?.value()).toBe(4);
    await expect(sdk.dialog.open("/pick.html", { params: { n: 1 } })).resolves.toEqual({
      path: "/pick.html",
      echoed: { n: 1 },
    });
    await expect(sdk.entry?.getData()).resolves.toEqual({ title: "Fresh" });
    expect(sdk.entry?.data()).toEqual({ title: "Fresh" });
    sdk.destroy();
  });

  it("pushes events that keep the context current", async () => {
    const { host, appSide } = setup({});
    const sdk = await connect({ transport: appSide });
    const themes: string[] = [];
    sdk.on("theme", ({ theme }) => themes.push(theme));
    host.emit("theme", { theme: "dark" });
    host.emit("field.value", { value: 5 });
    host.emit("field.errors", { errors: ["Too high"] });
    host.emit("entry.data", { data: { title: "Edited" } });
    await vi.waitFor(() => expect(sdk.entry?.data()).toEqual({ title: "Edited" }));
    expect(themes).toEqual(["dark"]);
    expect(sdk.theme()).toBe("dark");
    expect(sdk.field?.value()).toBe(5);
    expect(sdk.field?.errors()).toEqual(["Too high"]);
  });

  it("refuses methods outside the app's scopes, without a handler, or with bad params", async () => {
    const setField = vi.fn(() => null);
    const { appSide } = setup(
      { "entry.setField": setField, "toast.show": () => null },
      { scopes: ["content:read"] },
    );
    const sdk = await connect({ transport: appSide });
    await expect(sdk.entry?.setField("title", "x")).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(setField).not.toHaveBeenCalled();
    await expect(sdk.pickAssets()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(sdk.navigate({ to: "page" })).rejects.toMatchObject({ code: "UNSUPPORTED" });
    await expect(sdk.toast("x".repeat(301))).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    await expect(sdk.toast("Saved")).resolves.toBeUndefined();
  });

  it("passes refusals through and hides other failures' details behind FAILED", async () => {
    const { appSide } = setup({
      "picker.entry": () => {
        throw new HostError("NOT_FOUND", "No such model");
      },
      "entry.getData": () => {
        throw new Error("boom");
      },
    });
    const sdk = await connect({ transport: appSide });
    const refused = sdk.pickEntries({ models: ["Nope"] });
    await expect(refused).rejects.toBeInstanceOf(AppRequestError);
    await expect(refused).rejects.toMatchObject({ code: "NOT_FOUND", message: "No such model" });
    await expect(sdk.entry?.getData()).rejects.toMatchObject({ code: "FAILED" });
  });

  it("ignores requests from another session", async () => {
    const getData = vi.fn(() => ({ data: {} }));
    const { appSide } = setup({ "entry.getData": getData });
    const sdk = await connect({ transport: appSide });
    const answers: string[] = [];
    appSide.listen((data) => {
      const message = parseHostMessage(data);
      if (message?.type === "response") answers.push(message.id);
    });
    appSide.post(
      appEnvelope({
        type: "request",
        session: "ffffffff-ffff-4fff-8fff-ffffffffffff",
        id: "stranger",
        method: "entry.getData",
        params: {},
      }),
    );
    // Messages are handled in order: once the app's own request is answered, the stranger's
    // has been seen too.
    await sdk.entry?.getData();
    expect(getData).toHaveBeenCalledTimes(1);
    expect(answers).not.toContain("stranger");
  });

  it("uses the API session token for fetches, only for API paths", async () => {
    const session = vi.fn(() => ({
      url: "https://api.example.com",
      token: "tsr_secret",
      expiresAt: Date.now() + 3_600_000,
    }));
    const { appSide } = setup({ "api.session": session });
    const sdk = await connect({ transport: appSide });
    const fetch = vi.fn(async () => Response.json({ data: { ok: true } }));
    vi.stubGlobal("fetch", fetch);
    try {
      await expect(sdk.api.graphql("{ ok }")).resolves.toEqual({ ok: true });
      await sdk.api.fetch("/rest/v1/Post");
      expect(session).toHaveBeenCalledTimes(1);
      const [url, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit];
      expect(url.toString()).toBe("https://api.example.com/graphql");
      expect(new Headers(init.headers).get("Authorization")).toBe("Bearer tsr_secret");
      await expect(sdk.api.fetch("https://evil.example/steal")).rejects.toMatchObject({
        code: "INVALID_REQUEST",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("times out when no host answers", async () => {
    vi.useFakeTimers();
    try {
      const [appSide] = channel();
      const connecting = connect({ transport: appSide, timeoutMs: 5000 });
      vi.advanceTimersByTime(5000);
      await expect(connecting).rejects.toMatchObject({ code: "TIMEOUT" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers a reloaded frame with a fresh session, and drops the old one's requests", async () => {
    const getData = vi.fn(() => ({ data: {} }));
    const { appSide } = setup({ "entry.getData": getData });
    const first = await connect({ transport: appSide });
    const second = await connect({ transport: appSide });
    expect(second.context.session).not.toBe(first.context.session);
    const stale = first.entry?.getData();
    await second.entry?.getData();
    expect(getData).toHaveBeenCalledTimes(1);
    first.destroy();
    await expect(stale).rejects.toMatchObject({ code: "CLOSED" });
  });
});
