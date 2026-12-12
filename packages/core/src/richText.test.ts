import { describe, expect, it } from "vitest";
import {
  mapRichTextComponents,
  parseRichText,
  type RichTextNode,
  richTextAssetIds,
  richTextComponents,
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
    const parsed = parseRichText(document);
    expect("document" in parsed && parsed.document).toEqual(document);
  });

  it("rejects unknown nodes and marks, bad attributes, and embeds the field doesn't allow", () => {
    const problem = (value: unknown, embeds = false) => {
      const parsed = parseRichText(value, { entries: embeds, assets: embeds, components: embeds });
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
    const asset = { type: "assetEmbed", attrs: { assetId: "a1", alt: "Alt" } };
    const component = {
      type: "componentEmbed",
      attrs: { id: null, component: "Callout", data: {} },
    };
    expect(problem({ type: "doc", content: [asset] })).toBe("can't embed assets");
    expect(problem({ type: "doc", content: [component] })).toBe("can't embed components");
    expect(problem({ type: "doc", content: [asset, component] }, true)).toBeNull();
    expect(
      problem(
        { type: "doc", content: [{ type: "assetEmbed", attrs: { assetId: "a", alt: 3 } }] },
        true,
      ),
    ).toMatch(/alt text/);
    expect(
      problem(
        { type: "doc", content: [{ type: "componentEmbed", attrs: { component: "X", data: [] } }] },
        true,
      ),
    ).toMatch(/data must be an object/);
  });

  it("accepts http(s), mailto and path links, and rejects every other link target", () => {
    const accepts = (href: string) =>
      "document" in
      parseRichText(
        { type: "doc", content: [paragraph(text("x", [{ type: "link", attrs: { href } }]))] },
        { entries: false, assets: false, components: false },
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

  it("keeps crafted code and languages inside their code", () => {
    const code = (value: string) => text(value, [{ type: "code" }]);
    const markdown = (node: RichTextNode) => richTextToMarkdown({ type: "doc", content: [node] });
    // A run of backticks inside can't close the span; a line break can't start an HTML block.
    expect(markdown(paragraph(code("a``<img src=x onerror=alert(1)>")))).toBe(
      "```a``<img src=x onerror=alert(1)>```",
    );
    expect(markdown(paragraph(code("x\n<script>alert(1)</script>")))).toBe(
      "`x <script>alert(1)</script>`",
    );
    expect(markdown(paragraph(code("`tick`")))).toBe("`` `tick` ``");
    // A link around code can't end early on a parenthesis.
    expect(
      markdown(
        paragraph(
          text("c", [
            { type: "code" },
            { type: "link", attrs: { href: "https://x.test/a)<img src=x onerror=1>" } },
          ]),
        ),
      ),
    ).toBe("[`c`](https://x.test/a%29<img%20src=x%20onerror=1>)");
    // A language with a backtick would stop the fence from opening; code with ``` can't close it.
    expect(
      markdown({
        type: "codeBlock",
        attrs: { language: "x`" },
        content: [text("<img src=x onerror=alert(1)>")],
      }),
    ).toBe("```\n<img src=x onerror=alert(1)>\n```");
    expect(
      markdown({
        type: "codeBlock",
        attrs: { language: "md" },
        content: [text("~~~~\n````\n<b>")],
      }),
    ).toBe("`````md\n~~~~\n````\n<b>\n`````");
    expect(
      richTextToHtml({
        type: "doc",
        content: [{ type: "codeBlock", attrs: { language: 'js" onclick="x' }, content: [] }],
      }),
    ).toBe("<pre><code></code></pre>");
  });
});

describe("asset and component embeds", () => {
  const embedDoc: RichTextNode = {
    type: "doc",
    content: [
      { type: "assetEmbed", attrs: { assetId: "a1", alt: null, caption: "A <cat>" } },
      { type: "assetEmbed", attrs: { assetId: "pdf", alt: null, caption: null } },
      { type: "assetEmbed", attrs: { assetId: "gone" } },
      {
        type: "componentEmbed",
        attrs: { id: "cmp_1", component: "Callout", data: { title: 'Hi "you"' } },
      },
      paragraph(text("Price "), {
        type: "inlineComponentEmbed",
        attrs: { id: "cmp_2", component: "Price", data: { sku: "x" } },
      }),
    ],
  };
  const assets = [
    {
      id: "a1",
      url: "https://cdn.test/cat.png",
      mimeType: "image/png",
      alt: "A cat",
      width: 800,
      height: 600,
      srcSet: "https://cdn.test/cat.png?w=640 640w",
    },
    { id: "pdf", url: "https://cdn.test/a.pdf", mimeType: "application/pdf", fileName: "a.pdf" },
  ];

  it("lists embedded assets and components in document order", () => {
    expect(richTextAssetIds(embedDoc)).toEqual(["a1", "pdf", "gone"]);
    expect(richTextComponents(embedDoc).map((item) => item.id)).toEqual(["cmp_1", "cmp_2"]);
  });

  it("renders assets as figures and components as data elements by default", () => {
    expect(richTextToHtml(embedDoc, { assets })).toBe(
      [
        '<figure data-asset-id="a1"><img src="https://cdn.test/cat.png" alt="A cat" srcset="https://cdn.test/cat.png?w=640 640w" sizes="(min-width: 48rem) 48rem, 100vw" width="800" height="600" loading="lazy" decoding="async"><figcaption>A &lt;cat&gt;</figcaption></figure>',
        '<figure data-asset-id="pdf"><a href="https://cdn.test/a.pdf">a.pdf</a></figure>',
        '<div data-component="Callout" data-id="cmp_1" data-props="{&quot;title&quot;:&quot;Hi \\&quot;you\\&quot;&quot;}"></div>',
        '<p>Price <span data-component="Price" data-id="cmp_2" data-props="{&quot;sku&quot;:&quot;x&quot;}"></span></p>',
      ].join(""),
    );
  });

  it("uses custom renderers, and renders Markdown images", () => {
    const options = {
      assets,
      renderComponent: (item: { component: string }, inline: boolean) =>
        `[${item.component}${inline ? " inline" : ""}]`,
    };
    expect(richTextToHtml(embedDoc, options)).toContain("[Callout]");
    expect(richTextToHtml(embedDoc, options)).toContain("<p>Price [Price inline]</p>");
    expect(richTextToMarkdown(embedDoc, options)).toBe(
      [
        "![A cat](https://cdn.test/cat.png)\n\n_A \\<cat\\>_",
        "[a.pdf](https://cdn.test/a.pdf)",
        "[Callout]",
        "Price [Price inline]",
      ].join("\n\n"),
    );
    expect(richTextToPlainText(embedDoc)).toBe("Price ");
  });

  it("maps component items without copying documents that have none", () => {
    const plain = { type: "doc", content: [paragraph(text("x"))] };
    expect(mapRichTextComponents(plain, (item) => item)).toBe(plain);
    const mapped = mapRichTextComponents(embedDoc, (item) => ({ ...item, component: "X" }));
    expect(richTextComponents(mapped as RichTextNode).map((item) => item.component)).toEqual([
      "X",
      "X",
    ]);
    expect(richTextComponents(embedDoc)[0]?.component).toBe("Callout");
  });
});
