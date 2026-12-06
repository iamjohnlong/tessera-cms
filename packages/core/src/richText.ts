/**
 * Rich text: ProseMirror JSON documents (`{ type: "doc", content: [...] }`), as the Studio's
 * Tiptap editor writes them. This module is the contract for what a document may contain, and
 * renders documents to HTML, Markdown and plain text. Renderers escape text and attributes, keep
 * only http(s), mailto and relative links, render unknown nodes' children and drop unknown marks.
 */

export interface RichTextNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: RichTextNode[];
}

type AttrCheck = (attrs: Record<string, unknown>) => string | null;

const isPositiveInt = (value: unknown) => Number.isInteger(value) && Number(value) >= 1;
const cellAttrs: AttrCheck = (attrs) =>
  (attrs.colspan === undefined || isPositiveInt(attrs.colspan)) &&
  (attrs.rowspan === undefined || isPositiveInt(attrs.rowspan))
    ? null
    : "colspan and rowspan must be whole numbers of at least 1";

/** Node types a document may contain, with checks for the attributes that matter. */
const NODE_TYPES: Record<string, AttrCheck | null> = {
  paragraph: null,
  heading: (attrs) =>
    Number.isInteger(attrs.level) && Number(attrs.level) >= 1 && Number(attrs.level) <= 6
      ? null
      : "A heading's level must be 1 to 6",
  blockquote: null,
  bulletList: null,
  orderedList: (attrs) =>
    attrs.start === undefined || (Number.isInteger(attrs.start) && Number(attrs.start) >= 0)
      ? null
      : "A list's start must be a whole number",
  listItem: null,
  codeBlock: (attrs) =>
    attrs.language === undefined || attrs.language === null || typeof attrs.language === "string"
      ? null
      : "A code block's language must be text",
  horizontalRule: null,
  hardBreak: null,
  text: null,
  table: null,
  tableRow: null,
  tableHeader: cellAttrs,
  tableCell: cellAttrs,
  embed: (attrs) =>
    typeof attrs.entryId === "string" && attrs.entryId.length > 0
      ? null
      : "An embed needs the id of the entry it shows",
};

const MARK_TYPES: Record<string, AttrCheck | null> = {
  bold: null,
  italic: null,
  underline: null,
  strike: null,
  code: null,
  link: (attrs) =>
    typeof attrs.href === "string" && isSafeLinkHref(attrs.href)
      ? null
      : "A link must go to an http(s) or mailto address, or a path starting with /, # or ?",
};

const MAX_DEPTH = 32;

/** A copy of an attributes object; undefined when absent, null when it isn't an object. */
function attributesOf(value: unknown): Record<string, unknown> | null | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return Object.fromEntries(Object.entries(value));
}

type Parsed = { node: RichTextNode } | { problem: string };

function parseMarks(value: unknown): RichTextNode["marks"] | string {
  if (!Array.isArray(value)) return "has text with bad marks";
  const marks: NonNullable<RichTextNode["marks"]> = [];
  for (const mark of value) {
    if (
      typeof mark !== "object" ||
      mark === null ||
      !("type" in mark) ||
      typeof mark.type !== "string"
    ) {
      return "has a mark without a type";
    }
    const check = MARK_TYPES[mark.type];
    if (check === undefined) return `has an unsupported "${mark.type}" mark`;
    const attrs = attributesOf("attrs" in mark ? mark.attrs : undefined);
    if (attrs === null) return "has a mark with bad attributes";
    const problem = check?.(attrs ?? {});
    if (problem) return `has a problem: ${problem}`;
    marks.push({ type: mark.type, ...(attrs ? { attrs } : {}) });
  }
  return marks;
}

function parseNode(value: unknown, depth: number, embeds: boolean): Parsed {
  if (depth > MAX_DEPTH) return { problem: `nests deeper than ${MAX_DEPTH} levels` };
  if (
    typeof value !== "object" ||
    value === null ||
    !("type" in value) ||
    typeof value.type !== "string"
  ) {
    return { problem: "has a node without a type" };
  }
  const type = value.type;
  const check = NODE_TYPES[type];
  if (check === undefined) return { problem: `has an unsupported "${type}" node` };
  if (type === "embed" && !embeds) return { problem: "can't embed entries" };
  const attrs = attributesOf("attrs" in value ? value.attrs : undefined);
  if (attrs === null) return { problem: `has a "${type}" with bad attributes` };
  const attrProblem = check?.(attrs ?? {});
  if (attrProblem) return { problem: `has a problem: ${attrProblem}` };
  const node: RichTextNode = { type, ...(attrs ? { attrs } : {}) };

  if (type === "text") {
    const text = "text" in value ? value.text : undefined;
    if (typeof text !== "string" || text.length === 0) return { problem: "has an empty text node" };
    node.text = text;
    if ("marks" in value && value.marks !== undefined) {
      const marks = parseMarks(value.marks);
      if (typeof marks === "string") return { problem: marks };
      node.marks = marks;
    }
  }
  if ("content" in value && value.content !== undefined) {
    if (!Array.isArray(value.content))
      return { problem: `has a "${type}" whose content isn't a list` };
    const content: RichTextNode[] = [];
    for (const child of value.content) {
      const parsed = parseNode(child, depth + 1, embeds);
      if ("problem" in parsed) return parsed;
      content.push(parsed.node);
    }
    node.content = content;
  }
  return { node };
}

/**
 * Reads a rich text document: the root is a `doc`, every node and mark is a known type with
 * valid attributes, and text nodes hold text. Embeds are allowed only when `embeds` is true (the
 * field allows embedding entries). Returns the document, or what's wrong with it.
 */
export function parseRichText(
  value: unknown,
  options: { embeds: boolean },
): { document: RichTextNode } | { problem: string } {
  if (
    typeof value !== "object" ||
    value === null ||
    !("type" in value) ||
    value.type !== "doc" ||
    !("content" in value) ||
    !Array.isArray(value.content)
  ) {
    return { problem: "must be a rich text document" };
  }
  const content: RichTextNode[] = [];
  for (const child of value.content) {
    const parsed = parseNode(child, 1, options.embeds);
    if ("problem" in parsed) return parsed;
    content.push(parsed.node);
  }
  return { document: { type: "doc", content } };
}

/** The entry ids a document embeds, in document order, each once. */
export function richTextEmbeds(document: RichTextNode): string[] {
  const ids: string[] = [];
  const visit = (node: RichTextNode) => {
    const entryId = node.type === "embed" ? node.attrs?.entryId : undefined;
    if (typeof entryId === "string" && !ids.includes(entryId)) ids.push(entryId);
    for (const child of node.content ?? []) visit(child);
  };
  visit(document);
  return ids;
}

/**
 * The entry ids a field's value points at: a reference's targets, or the entries a rich text
 * field embeds. Lists contribute every item's ids. Invalid values contribute nothing.
 */
export function referencedEntryIds(
  field: { type: string; list: boolean },
  value: unknown,
): string[] {
  const items = field.list && Array.isArray(value) ? value : [value];
  if (field.type === "reference") {
    return items.filter((item): item is string => typeof item === "string");
  }
  if (field.type !== "richText") return [];
  return items.flatMap((item) => {
    const parsed = parseRichText(item, { embeds: true });
    return "document" in parsed ? richTextEmbeds(parsed.document) : [];
  });
}

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
/** Escapes text for HTML, e.g. in `renderEmbed` output. */
export const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);

/**
 * Whether a link may point at `href`: http(s) and mailto addresses, and paths starting with
 * `/`, `#` or `?`. Anything else, such as `javascript:` or `data:`, could run script or load
 * content where the link is rendered.
 */
export function isSafeLinkHref(href: string): boolean {
  const trimmed = href.trim();
  return /^(https?:|mailto:)/i.test(trimmed) || /^[/#?]/.test(trimmed);
}

function safeHref(value: unknown): string | null {
  return typeof value === "string" && isSafeLinkHref(value) ? value.trim() : null;
}

export interface RichTextRenderOptions {
  /** Output for an embedded entry, e.g. a card built from the field's `references`. */
  renderEmbed?: (entryId: string) => string;
}

const HTML_BLOCKS: Record<string, string> = {
  paragraph: "p",
  blockquote: "blockquote",
  bulletList: "ul",
  listItem: "li",
  tableRow: "tr",
};

function htmlMarks(text: string, marks: RichTextNode["marks"]): string {
  let html = escapeHtml(text);
  for (const mark of marks ?? []) {
    switch (mark.type) {
      case "bold":
        html = `<strong>${html}</strong>`;
        break;
      case "italic":
        html = `<em>${html}</em>`;
        break;
      case "underline":
        html = `<u>${html}</u>`;
        break;
      case "strike":
        html = `<s>${html}</s>`;
        break;
      case "code":
        html = `<code>${html}</code>`;
        break;
      case "link": {
        const href = safeHref(mark.attrs?.href);
        if (href) html = `<a href="${escapeHtml(href)}">${html}</a>`;
        break;
      }
    }
  }
  return html;
}

function spanAttrs(attrs: RichTextNode["attrs"]): string {
  const colspan = Number(attrs?.colspan ?? 1);
  const rowspan = Number(attrs?.rowspan ?? 1);
  return `${colspan > 1 ? ` colspan="${colspan}"` : ""}${rowspan > 1 ? ` rowspan="${rowspan}"` : ""}`;
}

function renderHtml(node: RichTextNode, options: RichTextRenderOptions): string {
  const children = (node.content ?? []).map((child) => renderHtml(child, options)).join("");
  switch (node.type) {
    case "text":
      return htmlMarks(node.text ?? "", node.marks);
    case "heading": {
      const level = Math.min(Math.max(Number(node.attrs?.level) || 2, 1), 6);
      return `<h${level}>${children}</h${level}>`;
    }
    case "orderedList": {
      const start = Number(node.attrs?.start ?? 1);
      return `<ol${Number.isInteger(start) && start !== 1 ? ` start="${start}"` : ""}>${children}</ol>`;
    }
    case "codeBlock": {
      const language = node.attrs?.language;
      const cls =
        typeof language === "string" && /^[\w+#-]+$/.test(language)
          ? ` class="language-${language}"`
          : "";
      return `<pre><code${cls}>${children}</code></pre>`;
    }
    case "hardBreak":
      return "<br>";
    case "horizontalRule":
      return "<hr>";
    case "table":
      return `<table><tbody>${children}</tbody></table>`;
    case "tableHeader":
      return `<th${spanAttrs(node.attrs)}>${children}</th>`;
    case "tableCell":
      return `<td${spanAttrs(node.attrs)}>${children}</td>`;
    case "embed":
      return typeof node.attrs?.entryId === "string"
        ? (options.renderEmbed?.(node.attrs.entryId) ?? "")
        : "";
    default: {
      const tag = HTML_BLOCKS[node.type];
      return tag ? `<${tag}>${children}</${tag}>` : children;
    }
  }
}

export function richTextToHtml(
  document: RichTextNode | null | undefined,
  options: RichTextRenderOptions = {},
): string {
  return document ? renderHtml(document, options) : "";
}

/** Text content, blocks separated by blank lines: for excerpts, meta descriptions and search. */
export function richTextToPlainText(document: RichTextNode | null | undefined): string {
  if (!document) return "";
  if (document.type === "text") return document.text ?? "";
  if (document.type === "hardBreak") return "\n";
  const parts = (document.content ?? []).map(richTextToPlainText);
  const blocks =
    document.type === "doc" ||
    document.type.endsWith("List") ||
    document.type === "blockquote" ||
    document.type === "table";
  // Embeds and empty paragraphs have no text; they don't add blank lines.
  if (blocks) return parts.filter((part) => part !== "").join("\n\n");
  return parts.join(document.type === "tableRow" ? "\t" : "");
}

const escapeMarkdown = (text: string) => text.replace(/([\\`*_[\]<>|~])/g, "\\$1");

function markdownInline(nodes: RichTextNode[] | undefined): string {
  return (nodes ?? [])
    .map((node) => {
      if (node.type === "hardBreak") return "  \n";
      if (node.type !== "text") return markdownInline(node.content);
      const marks = node.marks ?? [];
      const has = (type: string) => marks.some((mark) => mark.type === type);
      const raw = node.text ?? "";
      if (has("code")) {
        const fence = raw.includes("`") ? "``" : "`";
        let code = `${fence}${raw}${fence}`;
        const href = safeHref(marks.find((mark) => mark.type === "link")?.attrs?.href);
        if (href) code = `[${code}](${href})`;
        return code;
      }
      // Markdown emphasis can't start or end with spaces: they stay outside the markers.
      const [, lead = "", core = "", trail = ""] = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw) ?? [];
      if (!core) return raw;
      let text = escapeMarkdown(core);
      if (has("strike")) text = `~~${text}~~`;
      if (has("italic")) text = `_${text}_`;
      if (has("bold")) text = `**${text}**`;
      const href = safeHref(marks.find((mark) => mark.type === "link")?.attrs?.href);
      if (href) text = `[${text}](${href.replace(/[()\s]/g, encodeURIComponent)})`;
      return `${lead}${text}${trail}`;
    })
    .join("");
}

const indent = (text: string, prefix: string) =>
  text
    .split("\n")
    .map((line) => (line ? `${prefix}${line}` : line))
    .join("\n");

function markdownBlock(node: RichTextNode, options: RichTextRenderOptions): string {
  const blocks = (nodes: RichTextNode[] | undefined) =>
    (nodes ?? [])
      .map((child) => markdownBlock(child, options))
      .filter((text) => text !== "")
      .join("\n\n");
  switch (node.type) {
    case "paragraph":
      return markdownInline(node.content);
    case "heading": {
      const level = Math.min(Math.max(Number(node.attrs?.level) || 2, 1), 6);
      return `${"#".repeat(level)} ${markdownInline(node.content)}`;
    }
    case "blockquote":
      return indent(blocks(node.content), "> ").replace(/^$/gm, ">");
    case "bulletList":
    case "orderedList": {
      const start = Number(node.attrs?.start ?? 1);
      return (node.content ?? [])
        .map((item, index) => {
          const marker = node.type === "bulletList" ? "- " : `${start + index}. `;
          const body = blocks(item.content);
          return marker + indent(body, " ".repeat(marker.length)).slice(marker.length);
        })
        .join("\n");
    }
    case "codeBlock": {
      const language = typeof node.attrs?.language === "string" ? node.attrs.language : "";
      const code = (node.content ?? []).map((child) => child.text ?? "").join("");
      const fence = code.includes("```") ? "~~~~" : "```";
      return `${fence}${language}\n${code}\n${fence}`;
    }
    case "horizontalRule":
      return "---";
    case "table": {
      const rows = (node.content ?? []).map((row) =>
        (row.content ?? []).map((cell) =>
          (cell.content ?? [])
            .map((block) => markdownInline(block.content))
            .join(" ")
            .replace(/\n/g, " "),
        ),
      );
      const [header = [], ...body] = rows;
      const width = Math.max(1, ...rows.map((row) => row.length));
      const line = (cells: string[]) =>
        `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
      return [line(header), line(Array(width).fill("---")), ...body.map(line)].join("\n");
    }
    case "embed":
      return typeof node.attrs?.entryId === "string"
        ? (options.renderEmbed?.(node.attrs.entryId) ?? "")
        : "";
    case "text":
    case "hardBreak":
      return markdownInline([node]);
    default:
      return blocks(node.content);
  }
}

/** CommonMark with GitHub tables and strikethrough. Underline has no Markdown and is dropped. */
export function richTextToMarkdown(
  document: RichTextNode | null | undefined,
  options: RichTextRenderOptions = {},
): string {
  return document ? markdownBlock(document, options) : "";
}
