import { describe, expect, it } from "vitest";
import { parseResponse, TesseraError } from "./client";
import { richTextToHtml, richTextToPlainText } from "./richText";

const doc = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "What's new" }] },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Read " },
        {
          type: "text",
          text: "the docs",
          marks: [{ type: "bold" }, { type: "link", attrs: { href: "https://example.com/docs" } }],
        },
        { type: "text", text: " <now>" },
      ],
    },
  ],
};

describe("richTextToHtml", () => {
  it("renders blocks and marks, escaping text", () => {
    expect(richTextToHtml(doc)).toBe(
      '<h2>What&#39;s new</h2><p>Read <a href="https://example.com/docs"><strong>the docs</strong></a> &lt;now&gt;</p>',
    );
  });

  it("drops links with unsafe schemes", () => {
    const html = richTextToHtml({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "x",
              marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
            },
          ],
        },
      ],
    });
    expect(html).toBe("<p>x</p>");
  });
});

describe("richTextToPlainText", () => {
  it("joins blocks with blank lines", () => {
    expect(richTextToPlainText(doc)).toBe("What's new\n\nRead the docs <now>");
  });
});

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
