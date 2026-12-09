import { describe, expect, it } from "vitest";
import { type AppConfigField, findLocation, parseConfig, parseManifest } from "./manifest";
import {
  APP_SOURCE,
  appEnvelope,
  HOST_SOURCE,
  hostEnvelope,
  isJsonValue,
  PROTOCOL_VERSION,
  parseAppMessage,
  parseContext,
  parseEvent,
  parseHostMessage,
  parseParams,
} from "./protocol";

const session = "5c1d2e3f-4a5b-4c6d-8e7f-901a2b3c4d5e";
const context = {
  session,
  app: { id: "hello", name: "Hello", installationId: "k17abc", config: { maxStars: 5 } },
  location: { type: "field", path: "/field.html" },
  project: { slug: "demo", name: "Demo" },
  environment: { apiId: "main" },
  locale: "en",
  theme: "dark",
  scopes: ["content:read", "content:update"],
  field: {
    apiId: "rating",
    displayName: "Rating",
    type: "int",
    list: false,
    required: false,
    localized: false,
    value: 3,
    errors: [],
    disabled: false,
  },
  entry: { id: null, modelApiId: "Post", data: { rating: 3 } },
};

describe("messages", () => {
  it("round-trips app and host messages through their envelopes", () => {
    const ready = { type: "ready", nonce: "abc123" } as const;
    expect(parseAppMessage(appEnvelope(ready))).toEqual(ready);
    const request = {
      type: "request",
      session,
      id: "r1",
      method: "field.setValue",
      params: { value: 4 },
    } as const;
    expect(parseAppMessage(appEnvelope(request))).toEqual(request);
    const init = { type: "init", nonce: "abc123", context } as const;
    expect(parseHostMessage(hostEnvelope(init as never))).toEqual(init);
    const failure = {
      type: "response",
      session,
      id: "r1",
      ok: false,
      error: { code: "FORBIDDEN", message: "No" },
    } as const;
    expect(parseHostMessage(hostEnvelope(failure))).toEqual(failure);
  });

  it("drops messages from another source, version or shape", () => {
    const ready = { type: "ready", nonce: "abc123" };
    expect(
      parseAppMessage({ ...ready, source: HOST_SOURCE, version: PROTOCOL_VERSION }),
    ).toBeNull();
    expect(parseAppMessage({ ...ready, source: APP_SOURCE, version: 2 })).toBeNull();
    expect(parseAppMessage({ ...ready, source: APP_SOURCE, version: 1, nonce: "a b" })).toBeNull();
    expect(
      parseAppMessage(
        appEnvelope({ type: "request", session, id: "r1", method: "eval" as never, params: {} }),
      ),
    ).toBeNull();
    expect(
      parseAppMessage(appEnvelope({ type: "request", session: "short", id: "r1" } as never)),
    ).toBeNull();
    expect(
      parseHostMessage(hostEnvelope({ type: "init", nonce: "n1", context: {} } as never)),
    ).toBe(null);
    expect(parseHostMessage({ type: "event", session, event: "theme" })).toBeNull();
  });

  it("accepts only plain JSON values", () => {
    expect(isJsonValue({ a: [1, "two", null, { b: true }] })).toBe(true);
    expect(isJsonValue(Number.NaN)).toBe(false);
    expect(isJsonValue(new Date())).toBe(false);
    expect(isJsonValue({ run: () => 1 })).toBe(false);
    expect(isJsonValue(undefined)).toBe(false);
    let deep: unknown = 1;
    for (let i = 0; i < 40; i++) deep = [deep];
    expect(isJsonValue(deep)).toBe(false);
  });

  it("checks each method's params", () => {
    expect(parseParams("frame.resize", { height: 120.4 })).toEqual({ height: 120 });
    expect(parseParams("frame.resize", { height: -1 })).toBeNull();
    expect(parseParams("entry.setField", { field: "title", value: "Hi" })).toEqual({
      field: "title",
      value: "Hi",
    });
    expect(parseParams("entry.setField", { field: "__proto__", value: 1 })).toBeNull();
    expect(parseParams("dialog.open", { path: "/pick.html", size: "large" })).toEqual({
      path: "/pick.html",
      size: "large",
    });
    // A dialog loads a page of the app: never another origin or scheme.
    expect(parseParams("dialog.open", { path: "https://evil.example/" })).toBeNull();
    expect(parseParams("dialog.open", { path: "//evil.example/" })).toBeNull();
    expect(parseParams("dialog.open", { path: "javascript:alert(1)" })).toBeNull();
    expect(parseParams("toast.show", { message: "Saved", tone: "loud" })).toBeNull();
    expect(parseParams("picker.entry", { models: ["Post"], multiple: true })).toEqual({
      models: ["Post"],
      multiple: true,
    });
    expect(parseParams("navigate", { to: "entry", modelApiId: "Post", entryId: "k17" })).toEqual({
      to: "entry",
      modelApiId: "Post",
      entryId: "k17",
    });
    expect(parseParams("navigate", { to: "url", url: "https://x" })).toBeNull();
    expect(parseParams("api.session", { token: "x" })).toBeNull();
  });

  it("checks contexts and event payloads", () => {
    expect(parseContext(context)).toEqual(context);
    expect(parseContext({ ...context, scopes: ["content:read", "admin"] })).toBeNull();
    expect(parseContext({ ...context, theme: "sepia" })).toBeNull();
    expect(parseContext({ ...context, field: { ...context.field, value: () => 1 } })).toBeNull();
    expect(parseEvent("theme", { theme: "light" })).toEqual({ theme: "light" });
    expect(parseEvent("locale", { locale: "de-AT" })).toEqual({ locale: "de-AT" });
    expect(parseEvent("locale", { locale: "<script>" })).toBeNull();
    expect(parseEvent("field.errors", { errors: ["Too long"] })).toEqual({ errors: ["Too long"] });
  });
});

describe("manifests", () => {
  const manifest = {
    id: "hello",
    name: "Hello",
    permissions: ["content:read", "content:update"],
    locations: [
      { type: "field", path: "/field.html", fieldTypes: ["int"] },
      { type: "fieldCell", path: "/cell.html" },
      { type: "sidebar", path: "sidebar.html", title: "Word count" },
    ],
    config: [{ key: "maxStars", label: "Stars", type: "number", default: 5 }],
  };

  it("resolves the base URL from the manifest's URL", () => {
    const result = parseManifest(manifest, "http://localhost:3004/apps/manifest.json");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.baseUrl).toBe("http://localhost:3004/apps/");
    expect(findLocation(result.value, "sidebar")?.title).toBe("Word count");
  });

  it("reports every problem", () => {
    const result = parseManifest(
      {
        ...manifest,
        id: "Hello App",
        permissions: ["content:read", "root"],
        locations: [
          { type: "field", path: "https://evil.example/x", fieldTypes: [] },
          { type: "sidebar", path: "/a.html" },
          { type: "sidebar", path: "/b.html", title: "Again" },
          { type: "fieldCell", path: "/cell.html" },
        ],
      },
      "https://apps.example.com/manifest.json",
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^id /),
        expect.stringMatching(/^permissions /),
        "locations[0].path must be a path on the app's origin",
        "locations[0].fieldTypes must list the field types it edits",
        "locations[1].title must be text of up to 60 characters",
        "locations[2]: an app has one sidebar location",
      ]),
    );
  });

  it("checks config values and fills defaults", () => {
    const fields: AppConfigField[] = [
      { key: "maxStars", label: "Stars", type: "number", default: 5 },
      {
        key: "accent",
        label: "Accent",
        type: "select",
        required: true,
        options: [{ value: "amber", label: "Amber" }],
      },
    ];
    expect(parseConfig(fields, { accent: "amber" })).toEqual({
      ok: true,
      value: { maxStars: 5, accent: "amber" },
    });
    expect(parseConfig(fields, { accent: "pink", extra: 1 })).toEqual({
      ok: false,
      errors: ['"extra" isn\'t a setting', "Accent must be one of the choices"],
    });
    expect(parseConfig(fields, {})).toEqual({ ok: false, errors: ["Accent is required"] });
  });
});
