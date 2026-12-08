import { describe, expect, it } from "vitest";
import {
  type ChangePage,
  type ContentChange,
  iterateChanges,
  parseChangePage,
  parseResponse,
  TesseraError,
} from "./client";

describe("parseResponse", () => {
  it("returns data and throws TesseraError with the error code", () => {
    expect(parseResponse('{"data":{"posts":[]}}')).toEqual({ posts: [] });
    try {
      parseResponse('{"errors":[{"message":"nope","extensions":{"code":"UNAUTHENTICATED"}}]}');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(TesseraError);
      expect(error instanceof TesseraError && error.code).toBe("UNAUTHENTICATED");
    }
  });
});

describe("iterateChanges", () => {
  const change = (cursor: string): ContentChange => ({
    cursor,
    type: "entry",
    action: "publish",
    id: `entry${cursor}`,
    model: "Post",
    stages: ["PUBLISHED"],
    locales: null,
    at: "2026-12-08T00:00:00.000Z",
  });
  /** A feed of four changes served two per page; a fifth arrives after the first catch-up. */
  function fakeFeed() {
    const all = ["e.1", "e.2", "e.3", "e.4"].map(change);
    const requests: (string | undefined)[] = [];
    const fetchPage = async (since: string | undefined): Promise<ChangePage> => {
      requests.push(since);
      const start = since ? all.findIndex((item) => item.cursor === since) + 1 : 0;
      const data = all.slice(start, start + 2);
      const page = {
        data,
        cursor: data.at(-1)?.cursor ?? since ?? "e.0",
        hasMore: start + 2 < all.length,
      };
      if (!page.hasMore && all.length === 4) all.push(change("e.5"));
      return page;
    };
    return { fetchPage, requests };
  }

  it("pages through the feed from a cursor, passing each page's cursor on", async () => {
    const { fetchPage, requests } = fakeFeed();
    const seen: string[] = [];
    for await (const item of iterateChanges(fetchPage, { since: "e.1" })) seen.push(item.cursor);
    expect(seen).toEqual(["e.2", "e.3", "e.4"]);
    expect(requests).toEqual(["e.1", "e.3"]);
  });

  it("keeps following new changes until aborted", async () => {
    const { fetchPage } = fakeFeed();
    const controller = new AbortController();
    const seen: string[] = [];
    const options = { follow: true, pollIntervalMs: 1, signal: controller.signal };
    for await (const item of iterateChanges(fetchPage, options)) {
      seen.push(item.cursor);
      if (item.cursor === "e.5") controller.abort();
    }
    expect(seen).toEqual(["e.1", "e.2", "e.3", "e.4", "e.5"]);
  });

  it("turns error bodies into TesseraErrors with their code", () => {
    expect(() => parseChangePage('{"error":{"code":"CURSOR_EXPIRED","message":"resync"}}')).toThrow(
      expect.objectContaining({ code: "CURSOR_EXPIRED" }),
    );
  });
});
