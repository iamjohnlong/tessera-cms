import { Lexer, type Token, type Tokens } from "marked";

/**
 * Markdown from an AI model, parsed into the few shapes the Studio renders as elements (never as
 * an HTML string). The model reads entries and web pages that anyone may have written, so its
 * output is untrusted: raw HTML stays visible text, links go only to http(s) and mailto, and
 * images become links rather than loading (an image URL can carry data out of the page).
 */

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "strong" | "em" | "del"; children: Inline[] }
  | { kind: "code"; text: string }
  | { kind: "link"; href: string; children: Inline[] }
  | { kind: "break" };

export type ListItem = { checked: boolean | null; children: Block[] };

export type Align = "left" | "center" | "right" | null;

export type Block =
  | { kind: "paragraph"; children: Inline[] }
  | { kind: "heading"; depth: number; children: Inline[] }
  | { kind: "code"; lang: string; text: string }
  | { kind: "list"; ordered: boolean; start: number; loose: boolean; items: ListItem[] }
  | { kind: "quote"; children: Block[] }
  | { kind: "table"; align: Align[]; header: Inline[][]; rows: Inline[][][] }
  | { kind: "rule" };

const LINK_PROTOCOLS: Partial<Record<string, true>> = {
  "http:": true,
  "https:": true,
  "mailto:": true,
};

/** The URL to link to, or null when it isn't an absolute http(s) or mailto URL. */
export function safeHref(href: string): string | null {
  try {
    const url = new URL(href);
    return LINK_PROTOCOLS[url.protocol] ? url.href : null;
  } catch {
    return null;
  }
}

/** Chat Markdown: GitHub-flavored, and a single newline is a line break, as people type it. */
export function parseMarkdown(source: string): Block[] {
  return blocks(Lexer.lex(source, { gfm: true, breaks: true }));
}

function blocks(tokens: Token[]): Block[] {
  return tokens.flatMap((token): Block[] => {
    const t = token as Tokens.Generic;
    switch (token.type) {
      case "space":
      case "def":
        return [];
      case "paragraph":
      case "text":
        return [{ kind: "paragraph", children: inlines(t.tokens, t.text) }];
      case "heading":
        return [{ kind: "heading", depth: t.depth, children: inlines(t.tokens, t.text) }];
      case "code":
        return [{ kind: "code", lang: (t.lang ?? "").split(/\s/)[0] ?? "", text: t.text }];
      case "list": {
        const list = token as Tokens.List;
        return [
          {
            kind: "list",
            ordered: list.ordered,
            start: typeof list.start === "number" ? list.start : 1,
            loose: list.loose,
            items: list.items.map((item) => ({
              checked: item.task ? (item.checked ?? false) : null,
              children: blocks(item.tokens.filter((child) => child.type !== "checkbox")),
            })),
          },
        ];
      }
      case "blockquote":
        return [{ kind: "quote", children: blocks(t.tokens ?? []) }];
      case "table": {
        const table = token as Tokens.Table;
        return [
          {
            kind: "table",
            align: table.align,
            header: table.header.map((cell) => inlines(cell.tokens, cell.text)),
            rows: table.rows.map((row) => row.map((cell) => inlines(cell.tokens, cell.text))),
          },
        ];
      }
      case "hr":
        return [{ kind: "rule" }];
      default:
        // Block HTML and anything newer than this list: show its source as text.
        return typeof t.raw === "string" && t.raw.trim()
          ? [{ kind: "paragraph", children: [{ kind: "text", text: t.raw.trim() }] }]
          : [];
    }
  });
}

function inlines(tokens: Token[] | undefined, text: string): Inline[] {
  if (!tokens) return [{ kind: "text", text }];
  return tokens.flatMap((token): Inline[] => {
    const t = token as Tokens.Generic;
    switch (token.type) {
      case "text":
        return t.tokens ? inlines(t.tokens, t.text) : [{ kind: "text", text: t.text }];
      case "escape":
        return [{ kind: "text", text: t.text }];
      case "strong":
      case "em":
      case "del":
        return [{ kind: token.type, children: inlines(t.tokens, t.text) }];
      case "codespan":
        return [{ kind: "code", text: t.text }];
      case "br":
        return [{ kind: "break" }];
      case "link": {
        const href = safeHref(t.href);
        const children = inlines(t.tokens, t.text);
        return href ? [{ kind: "link", href, children }] : children;
      }
      case "image": {
        const href = safeHref(t.href);
        const label: Inline[] = [{ kind: "text", text: t.text || t.href }];
        return href ? [{ kind: "link", href, children: label }] : label;
      }
      case "html":
        // Models put <br> in table cells for line breaks; any other tag is shown as written.
        return /^<br\s*\/?>$/i.test(t.text.trim())
          ? [{ kind: "break" }]
          : [{ kind: "text", text: t.text }];
      default:
        return typeof t.raw === "string" ? [{ kind: "text", text: t.raw }] : [];
    }
  });
}
