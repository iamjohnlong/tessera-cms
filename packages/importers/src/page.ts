import { type MarkupElement, type MarkupNode, parseMarkup, textOf } from "./markup";

/** What a web page holds, for inferring a schema from it or describing it. */
export interface PageSummary {
  title?: string;
  /** `description`, `og:*` and `twitter:*` meta tags. */
  meta: Record<string, string>;
  /** Parsed JSON-LD blocks. */
  jsonLd: unknown[];
  /** The h1–h3 headings, in order. */
  headings: string[];
  /** The page's visible text, shortened. */
  text: string;
}

const HIDDEN: Record<string, true> = {
  script: true,
  style: true,
  noscript: true,
  template: true,
  svg: true,
  head: true,
};
const MAX_TEXT = 3000;

/** Reads a page's title, meta tags, structured data, headings and text. */
export function inspectHtml(html: string): PageSummary {
  const root = parseMarkup(html, { xml: false });
  const summary: PageSummary = { meta: {}, jsonLd: [], headings: [], text: "" };
  const text: string[] = [];
  const visit = (node: MarkupNode, hidden: boolean) => {
    if (typeof node === "string") {
      if (!hidden) text.push(node);
      return;
    }
    const element: MarkupElement = node;
    if (element.name === "title" && summary.title === undefined)
      summary.title = textOf(element).trim();
    if (element.name === "meta") {
      const key = element.attrs.name ?? element.attrs.property ?? "";
      if (/^(description|og:|twitter:)/.test(key) && element.attrs.content) {
        summary.meta[key] = element.attrs.content;
      }
    }
    if (element.name === "script" && element.attrs.type === "application/ld+json") {
      try {
        const parsed: unknown = JSON.parse(textOf(element));
        summary.jsonLd.push(...(Array.isArray(parsed) ? parsed : [parsed]));
      } catch {
        // Broken structured data is left out.
      }
    }
    if (/^h[1-3]$/.test(element.name) && summary.headings.length < 40) {
      const heading = textOf(element).replace(/\s+/g, " ").trim();
      if (heading) summary.headings.push(heading);
    }
    for (const child of element.children) visit(child, hidden || HIDDEN[element.name] === true);
  };
  visit(root, false);
  summary.text = text.join(" ").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
  return summary;
}
