import { describe, expect, it } from "vitest";
import {
  labelKey,
  PREVIEW_SOURCE,
  PROTOCOL_VERSION,
  parsePreviewMessage,
  parseStudioMessage,
  previewEnvelope,
  STUDIO_SOURCE,
  studioEnvelope,
} from "./protocol";

const session = "0f8e2c1a-6b7d-4e3f-9a21-5c4d3b2a1f0e";
const context = {
  entry: "k17abc",
  model: "Page",
  locale: "en",
  blockFields: { blocks: [{ apiId: "Hero", displayName: "Hero" }] },
  labels: { title: "Title", "blocks.heading": "Heading" },
};

describe("bridge messages", () => {
  it("round-trips every message through its envelope", () => {
    const preview = [
      { type: "ready", url: "http://localhost:3001/about" },
      {
        type: "focus",
        session,
        target: { entry: "k17abc", path: "blocks[1].heading", model: "Page", locale: "de" },
      },
      {
        type: "block",
        session,
        op: { kind: "move", entry: "k17abc", field: "blocks", from: 1, to: 2 },
      },
      {
        type: "block",
        session,
        op: { kind: "remove", entry: "k17abc", field: "blocks", index: 0, type: "Hero" },
      },
      {
        type: "block",
        session,
        op: { kind: "insert", entry: "k17abc", field: "blocks", index: 3, component: "Quote" },
      },
    ] as const;
    for (const message of preview) {
      expect(parsePreviewMessage(previewEnvelope(message))).toEqual(message);
    }
    const studio = [
      { type: "hello", session, context },
      { type: "highlight", session, target: { entry: "k17abc", path: "excerpt" } },
      { type: "highlight", session, target: null },
    ] as const;
    for (const message of studio) {
      expect(parseStudioMessage(studioEnvelope(message))).toEqual(message);
    }
  });

  it("rejects messages from the other side, other versions and other tools", () => {
    const ready = { type: "ready", url: "http://x" };
    expect(parsePreviewMessage({ ...ready, source: STUDIO_SOURCE, version: 1 })).toBeNull();
    expect(parsePreviewMessage({ ...ready, source: PREVIEW_SOURCE, version: 2 })).toBeNull();
    expect(parsePreviewMessage(ready)).toBeNull();
    expect(parsePreviewMessage("ready")).toBeNull();
    expect(parsePreviewMessage(null)).toBeNull();
    expect(
      parseStudioMessage({ type: "hello", session, context, source: PREVIEW_SOURCE, version: 1 }),
    ).toBeNull();
  });

  it("requires a session after the handshake", () => {
    const op = { kind: "remove", entry: "k17abc", field: "blocks", index: 0 };
    const base = { source: PREVIEW_SOURCE, version: PROTOCOL_VERSION, type: "block", op };
    expect(parsePreviewMessage(base)).toBeNull();
    expect(parsePreviewMessage({ ...base, session: "short" })).toBeNull();
    expect(
      parseStudioMessage({
        source: STUDIO_SOURCE,
        version: PROTOCOL_VERSION,
        type: "highlight",
        target: null,
      }),
    ).toBeNull();
  });

  it("rejects malformed targets and block operations", () => {
    const focus = (target: unknown) =>
      parsePreviewMessage(previewEnvelope({ type: "focus", session, target } as never));
    expect(focus({ entry: "k17abc", path: "title", model: "Post", locale: "en" })).not.toBeNull();
    expect(
      focus({ entry: "k17abc", path: "title;alert(1)", model: "Post", locale: "en" }),
    ).toBeNull();
    expect(focus({ entry: "k17abc", path: "blocks[x]", model: "Post", locale: "en" })).toBeNull();
    expect(
      focus({ entry: "k17abc", path: "blocks[id=cmp_a1].cta.label", model: "Post", locale: "en" }),
    ).not.toBeNull();
    expect(
      focus({ entry: "k17abc", path: "blocks[id=a]b].x", model: "Post", locale: "en" }),
    ).toBeNull();
    expect(focus({ entry: "../x", path: "title", model: "Post", locale: "en" })).toBeNull();
    expect(focus({ entry: "k17abc", path: "title", model: "Post", locale: "EN" })).toBeNull();
    expect(focus({ entry: "k17abc", path: "title", model: "1Post", locale: "en" })).toBeNull();

    const block = (op: unknown) =>
      parsePreviewMessage(previewEnvelope({ type: "block", session, op } as never));
    const entry = "k17abc";
    expect(block({ kind: "move", entry, field: "blocks", from: 1, to: 1 })).toBeNull();
    expect(block({ kind: "move", entry, field: "blocks", from: -1, to: 0 })).toBeNull();
    expect(block({ kind: "remove", entry, field: "blocks", index: 1.5 })).toBeNull();
    expect(block({ kind: "insert", entry, field: "blocks", index: 0 })).toBeNull();
    expect(block({ kind: "swap", entry, field: "blocks", index: 0 })).toBeNull();
    expect(block({ kind: "remove", entry, field: "blocks.x", index: 0 })).toBeNull();
    expect(block({ kind: "remove", entry, field: "blocks", index: 0, type: "1x" })).toBeNull();
    expect(block({ kind: "move", entry, field: "blocks", from: 0, to: 1, type: 3 })).toBeNull();
  });

  it("rejects a hello whose context is malformed", () => {
    const hello = (value: unknown) =>
      parseStudioMessage(studioEnvelope({ type: "hello", session, context: value } as never));
    expect(hello({ ...context, blockFields: { blocks: [{ apiId: 3 }] } })).toBeNull();
    expect(hello({ ...context, blockFields: { "bad key": [] } })).toBeNull();
    expect(hello({ ...context, labels: null })).toBeNull();
    expect(hello({ ...context, entry: undefined })).toBeNull();
  });

  it("drops indices and item ids from label keys", () => {
    expect(labelKey("blocks[12].cta.label")).toBe("blocks.cta.label");
    expect(labelKey("blocks[id=cmp_a1].items[id=cmp_b2].title")).toBe("blocks.items.title");
  });
});
