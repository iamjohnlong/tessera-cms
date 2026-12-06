import { describe, expect, it } from "vitest";
import {
  parseRichText,
  type RichTextNode,
  richTextEmbeds,
  richTextToHtml,
  richTextToMarkdown,
  richTextToPlainText,
} from "./richText";

const text = (value: string, marks?: RichTextNode["marks"]): RichTextNode => ({
  type: "text",
  text: value,
  ...(marks ? { marks } : {}),
});
const paragraph = (...content: RichTextNode[]): RichTextNode => ({ type: "paragraph", content });

const doc: RichTextNode = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [text("What's new")] },
    paragraph(
      text("Read "),
      text("the docs", [
        { type: "bold" },
        { type: "link", attrs: { href: "https://example.com/docs" } },
      ]),
      text(" <now>"),
    ),
  ],
};

describe("parseRichText", () => {
  it("accepts what the editor writes, including tables and allowed embeds", () => {
    const document = {
      type: "doc",
      content: [
        paragraph(text("Hi", [{ type: "italic" }])),
        {
          type: "orderedList",
          attrs: { start: 1, type: null },
          content: [{ type: "listItem", content: [paragraph(text("one"))] }],
        },
        { type: "codeBlock", attrs: { language: null }, content: [text("let x = 1")] },
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableHeader",
                  attrs: { colspan: 1, rowspan: 1, colwidth: null },
                  content: [paragraph(text("A"))],
                },
              ],
            },
          ],
        },
        { type: "embed", attrs: { entryId: "abc" } },
      ],
    };
    const parsed = parseRichText(document, { embeds: true });
    expect("document" in parsed && parsed.document).toEqual(document);
  });

  it("rejects unknown nodes and marks, bad attributes, and embeds the field doesn't allow", () => {
    const problem = (value: unknown, embeds = false) => {
      const parsed = parseRichText(value, { embeds });
      return "problem" in parsed ? parsed.problem : null;
    };
    expect(problem({ type: "paragraph" })).toBe("must be a rich text document");
    expect(problem({ type: "doc", content: [{ type: "image", attrs: { src: "x" } }] })).toBe(
      'has an unsupported "image" node',
    );
    expect(problem({ type: "doc", content: [paragraph(text("x", [{ type: "highlight" }]))] })).toBe(
      'has an unsupported "highlight" mark',
    );
    expect(problem({ type: "doc", content: [{ type: "heading", attrs: { level: 9 } }] })).toMatch(
      /level/,
    );
    expect(problem({ type: "doc", content: [{ type: "embed", attrs: { entryId: "abc" } }] })).toBe(
      "can't embed entries",
    );
    expect(problem({ type: "doc", content: [{ type: "embed", attrs: {} }] }, true)).toMatch(/id/);
  });

  it("accepts http(s), mailto and path links, and rejects every other link target", () => {
    const accepts = (href: string) =>
      "document" in
      parseRichText(
        { type: "doc", content: [paragraph(text("x", [{ type: "link", attrs: { href } }]))] },
        { embeds: false },
      );
    for (const href of [
      "https://a.dev",
      "HTTP://a.dev",
      "mailto:a@b.dev",
      "/docs",
      "#top",
      "?q=1",
    ]) {
      expect(accepts(href), href).toBe(true);
    }
    for (const href of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      " javascript:alert(1)",
      "java\tscript:alert(1)",
      "data:text/html,<script>",
      "vbscript:x",
      "docs/page",
      "",
    ]) {
      expect(accepts(href), JSON.stringify(href)).toBe(false);
    }
  });
});

describe("richTextEmbeds", () => {
  it("lists embedded entry ids in order, once each", () => {
    const embed = (entryId: string): RichTextNode => ({ type: "embed", attrs: { entryId } });
    expect(
      richTextEmbeds({
        type: "doc",
        content: [embed("b"), paragraph(text("x")), embed("a"), embed("b")],
      }),
    ).toEqual(["b", "a"]);
  });
});

describe("richTextToHtml", () => {
  it("renders blocks and marks, escaping text", () => {
    expect(richTextToHtml(doc)).toBe(
      '<h2>What&#39;s new</h2><p>Read <a href="https://example.com/docs"><strong>the docs</strong></a> &lt;now&gt;</p>',
    );
  });

  it("drops links with unsafe schemes", () => {
    const html = richTextToHtml({
      type: "doc",
      content: [paragraph(text("x", [{ type: "link", attrs: { href: "javascript:alert(1)" } }]))],
    });
    expect(html).toBe("<p>x</p>");
  });

  it("renders tables and embeds through the callback", () => {
    const html = richTextToHtml(
      {
        type: "doc",
        content: [
          {
            type: "table",
            content: [
              {
                type: "tableRow",
                content: [
                  { type: "tableHeader", attrs: { colspan: 2 }, content: [paragraph(text("A"))] },
                ],
              },
            ],
          },
          { type: "embed", attrs: { entryId: "e1" } },
        ],
      },
      { renderEmbed: (id) => `<aside>${id}</aside>` },
    );
    expect(html).toBe(
      '<table><tbody><tr><th colspan="2"><p>A</p></th></tr></tbody></table><aside>e1</aside>',
    );
  });
});

describe("richTextToPlainText", () => {
  it("joins blocks with blank lines", () => {
    expect(richTextToPlainText(doc)).toBe("What's new\n\nRead the docs <now>");
  });
});

describe("richTextToMarkdown", () => {
  it("renders headings, marks, lists, quotes, code and tables", () => {
    const markdown = richTextToMarkdown({
      type: "doc",
      content: [
        ...(doc.content ?? []),
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [paragraph(text("one ", [{ type: "italic" }]), text("*star*"))],
            },
            {
              type: "listItem",
              content: [
                paragraph(text("two")),
                {
                  type: "orderedList",
                  attrs: { start: 3 },
                  content: [{ type: "listItem", content: [paragraph(text("nested"))] }],
                },
              ],
            },
          ],
        },
        { type: "blockquote", content: [paragraph(text("quoted")), paragraph(text("twice"))] },
        { type: "codeBlock", attrs: { language: "ts" }, content: [text("const x = 1;")] },
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                { type: "tableHeader", content: [paragraph(text("Name"))] },
                { type: "tableHeader", content: [paragraph(text("Age"))] },
              ],
            },
            {
              type: "tableRow",
              content: [
                { type: "tableCell", content: [paragraph(text("Ada"))] },
                { type: "tableCell", content: [paragraph(text("36"))] },
              ],
            },
          ],
        },
      ],
    });
    expect(markdown).toBe(
      [
        "## What's new",
        "Read [**the docs**](https://example.com/docs) \\<now\\>",
        "- _one_ \\*star\\*\n- two\n\n  3. nested",
        "> quoted\n>\n> twice",
        "```ts\nconst x = 1;\n```",
        "| Name | Age |\n| --- | --- |\n| Ada | 36 |",
      ].join("\n\n"),
    );
  });
});
