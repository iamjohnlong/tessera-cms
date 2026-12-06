import { describe, expect, it } from "vitest";
import { parseResponse, TesseraError } from "./client";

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
