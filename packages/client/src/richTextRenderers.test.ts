import { renderToString as solidToString } from "@solidjs/web";
import type { RichTextNode } from "@tessera-cms/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createComponent } from "solid-js";
import { describe, expect, it } from "vitest";
import { defineComponent, h } from "vue";
import { renderToString as vueToString } from "vue/server-renderer";
import { RichText as ReactRichText } from "./react";
import { richTextTree } from "./richTextTree";
import { RichText as SolidRichText } from "./solid";
import { RichText as VueRichText } from "./vue";

/** The React and Solid `RichText` components, rendered to HTML on the server. */

const json: RichTextNode = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Title <1>" }] },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Bold", marks: [{ type: "bold" }] },
        { type: "text", text: " and " },
        {
          type: "text",
          text: "unsafe",
          marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
        },
        { type: "text", text: " " },
        {
          type: "inlineComponentEmbed",
          attrs: { id: "cmp_price", component: "Price", data: { amount: 5 } },
        },
      ],
    },
    {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            {
              type: "tableHeader",
              attrs: { colspan: 2 },
              content: [{ type: "paragraph", content: [{ type: "text", text: "A" }] }],
            },
          ],
        },
      ],
    },
    { type: "assetEmbed", attrs: { assetId: "a1", alt: null, caption: "A cat" } },
    {
      type: "componentEmbed",
      attrs: { id: "cmp_note", component: "Callout", data: { title: "Careful" } },
    },
    { type: "embed", attrs: { entryId: "e1" } },
  ],
};

type Callout = { __typename: "Callout"; id: string; title: string };
type Price = { __typename: "Price"; id: string; amount: number };

const content = {
  json,
  references: [{ id: "e1", name: "Ada" }],
  assets: [
    {
      id: "a1",
      url: "https://cdn.test/cat.png",
      mimeType: "image/png",
      alt: "A cat sitting",
      width: 800,
      height: 600,
      srcSet: "https://cdn.test/cat.png?w=480 480w",
    },
  ],
  components: [
    { __typename: "Price", id: "cmp_price", amount: 5 },
    { __typename: "Callout", id: "cmp_note", title: "Careful" },
  ] satisfies (Callout | Price)[],
};

const DEFAULTS = [
  "<h2>Title &lt;1&gt;</h2>",
  '<p><strong>Bold</strong> and unsafe <span data-component="Price" data-id="cmp_price" data-props="{&quot;amount&quot;:5}"></span></p>',
  '<table><tbody><tr><th colspan="2"><p>A</p></th></tr></tbody></table>',
  '<figure data-asset-id="a1"><img src="https://cdn.test/cat.png" alt="A cat sitting" srcset="https://cdn.test/cat.png?w=480 480w" sizes="(min-width: 48rem) 48rem, 100vw" width="800" height="600" loading="lazy" decoding="async"/><figcaption>A cat</figcaption></figure>',
  '<div data-component="Callout" data-id="cmp_note" data-props="{&quot;title&quot;:&quot;Careful&quot;}"></div>',
];

/**
 * Markup as `DEFAULTS` spells it. HTML attribute names are case-insensitive (React writes
 * `colSpan`), `>` needn't be escaped in text (Solid leaves it), and Solid adds hydration keys.
 */
const plain = (html: string) =>
  html
    .replace(/ _hk=[^\s>]+/g, "")
    .replace(/<!--[^>]*-->/g, "")
    .replace(/ colSpan=/g, " colspan=")
    .replace(/ srcSet=/g, " srcset=")
    .replace(/ \/>/g, "/>")
    .replace(/&gt;/g, ">");
const expected = (html: string) => html.replace(/&gt;/g, ">");

describe("React RichText", () => {
  it("renders nodes, marks, tables and embeds like the HTML renderer", () => {
    const html = renderToStaticMarkup(
      createElement(ReactRichText, { content, className: "prose" }),
    );
    expect(plain(html)).toBe(expected(`<div class="prose">${DEFAULTS.join("")}</div>`));
  });

  it("takes renderers for components by type, entries, assets and marks", () => {
    const html = renderToStaticMarkup(
      createElement(
        ReactRichText<
          { id: string; name: string },
          (typeof content.assets)[number],
          Callout | Price
        >,
        {
          content,
          renderers: {
            components: {
              Callout: ({ item }) => createElement("aside", null, item.title.toUpperCase()),
              Price: ({ item, inline }) =>
                createElement("b", null, `$${item.amount}${inline ? "" : "!"}`),
            },
            entry: ({ entry }) => createElement("cite", null, entry.name),
            asset: ({ asset, alt, caption }) =>
              createElement("img", { src: asset.url, alt, title: caption ?? "" }),
            marks: { bold: ({ children }) => createElement("b", null, children) },
          },
        },
      ),
    );
    expect(html).toContain("<p><b>Bold</b> and unsafe <b>$5</b></p>");
    expect(html).toContain("<aside>CAREFUL</aside>");
    expect(html).toContain("<cite>Ada</cite>");
    expect(html).toContain(
      '<img src="https://cdn.test/cat.png" alt="A cat sitting" title="A cat"/>',
    );
  });

  it("reads embeds from REST populate when the lists are absent", () => {
    const rest: RichTextNode = {
      type: "doc",
      content: [
        {
          type: "assetEmbed",
          attrs: {
            assetId: "a1",
            alt: "Alt",
            asset: {
              id: "a1",
              url: "https://cdn.test/a.pdf",
              mimeType: "application/pdf",
              fileName: "a.pdf",
            },
          },
        },
        {
          type: "componentEmbed",
          attrs: { id: "cmp_1", component: "Callout", data: { title: "Hi" } },
        },
      ],
    };
    const html = renderToStaticMarkup(
      createElement(ReactRichText, {
        content: { json: rest },
        renderers: { component: ({ item }) => createElement("i", null, item.__typename) },
      }),
    );
    expect(html).toBe(
      '<div><figure data-asset-id="a1"><a href="https://cdn.test/a.pdf">a.pdf</a></figure><i>Callout</i></div>',
    );
  });
});

describe("Solid RichText", () => {
  it("renders the same HTML as the React component", () => {
    const html = solidToString(() => createComponent(SolidRichText, { content, class: "prose" }));
    expect(plain(html)).toBe(expected(`<div class="prose">${DEFAULTS.join("")}</div>`));
  });

  it("takes renderers for components by type", () => {
    const html = solidToString(() =>
      createComponent(
        SolidRichText<{ id: string }, (typeof content.assets)[number], Callout | Price>,
        {
          content,
          renderers: {
            components: { Callout: (props) => `[${props.item.title}]` },
            nodes: { heading: (props) => ["# ", props.children] },
          },
        },
      ),
    );
    expect(plain(html)).toContain("[Careful]");
    expect(plain(html)).toContain("<div># Title &lt;1>");
  });
});

describe("Vue RichText", () => {
  it("renders nodes, marks, tables and embeds like the HTML renderer", async () => {
    const html = await vueToString(h(VueRichText, { content, class: "prose" }));
    // Vue writes void elements without the closing slash.
    expect(plain(html)).toBe(
      expected(`<div class="prose">${DEFAULTS.join("")}</div>`).replace('async"/>', 'async">'),
    );
  });

  it("takes functions and components as renderers, each with the props it declares", async () => {
    // An SFC-like component: `node` isn't declared, so it mustn't land on the root element.
    const Callout = defineComponent({
      props: ["item", "inline"],
      setup: (props) => () => h("aside", `${props.item.title}:${props.inline}`),
    });
    const html = await vueToString(
      h(
        VueRichText<{ id: string; name: string }, (typeof content.assets)[number], Callout | Price>,
        {
          content,
          renderers: {
            components: {
              Callout,
              Price: (props) => h("b", `€${props.item.amount}:${props.inline}`),
            },
            entry: (props) => h("cite", props.entry.name),
            marks: { bold: (props) => h("mark", [props.children]) },
          },
        },
      ),
    );
    expect(html).toContain("<mark>Bold</mark>");
    expect(html).toContain("<b>€5:true</b>");
    expect(html).toContain("<aside>Careful:false</aside>");
    expect(html).toContain("<cite>Ada</cite>");
  });
});

describe("richTextTree", () => {
  it("is the same markup as data, with entries and components as their own nodes", () => {
    const tree = richTextTree(content);
    expect(tree[0]).toEqual({
      kind: "element",
      tag: "h2",
      attrs: {},
      children: [{ kind: "text", text: "Title <1>" }],
    });
    // The default figure of an asset, undefined attributes left out.
    expect(tree[3]).toMatchObject({
      kind: "element",
      tag: "figure",
      attrs: { "data-asset-id": "a1" },
      children: [
        { tag: "img", attrs: { src: "https://cdn.test/cat.png", alt: "A cat sitting" } },
        { tag: "figcaption", children: [{ kind: "text", text: "A cat" }] },
      ],
    });
    expect(tree[4]).toMatchObject({
      kind: "component",
      inline: false,
      item: { __typename: "Callout", title: "Careful" },
    });
    expect(tree[5]).toMatchObject({ kind: "entry", entry: { id: "e1", name: "Ada" } });
    // The unsafe link is dropped, and the inline component sits in its paragraph.
    const paragraph = tree[1];
    expect(paragraph?.kind === "element" && paragraph.children.at(-1)).toMatchObject({
      kind: "component",
      inline: true,
      item: { __typename: "Price", amount: 5 },
    });
    expect(JSON.stringify(tree)).not.toContain("javascript:");
    expect(richTextTree(null)).toEqual([]);
  });
});
