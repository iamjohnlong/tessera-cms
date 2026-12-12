/**
 * Rich text: ProseMirror JSON documents (`{ type: "doc", content: [...] }`), as the Studio's
 * Tiptap editor writes them. This module is the contract for what a document may contain, and
 * renders documents to HTML, Markdown and plain text. Renderers escape text and attributes, keep
 * only http(s), mailto and relative links, render unknown nodes' children and drop unknown marks.
 *
 * Embeds (docs/RICH-TEXT.md), each allowed by the field's config:
 * - `embed` `{ entryId }`: an entry of an allowed model (`allowedModelIds`);
 * - `assetEmbed` `{ assetId, alt?, caption? }`: a library asset (`allowAssetEmbeds`, with
 *   `allowedMimeTypes` limiting the file types);
 * - `componentEmbed` (a block) and `inlineComponentEmbed` (inline, inside a paragraph)
 *   `{ id, component, data }`: a component item of an allowed component (`allowedComponentIds`).
 *   Stored, `component` is the component model id and `data` is keyed by field id; at the API,
 *   the component apiId and data keyed by apiId, exactly like a component field's items.
 */

import type { FieldConfig } from "./schemaTypes";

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

const isOptionalText = (value: unknown) =>
  value === undefined || value === null || typeof value === "string";
const componentAttrs: AttrCheck = (attrs) =>
  typeof attrs.component !== "string" || attrs.component.length === 0
    ? "A component embed needs its component"
    : typeof attrs.data !== "object" || attrs.data === null || Array.isArray(attrs.data)
      ? "A component embed's data must be an object"
      : !isOptionalText(attrs.id)
        ? "A component embed's id must be text"
        : null;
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
  assetEmbed: (attrs) =>
    typeof attrs.assetId !== "string" || attrs.assetId.length === 0
      ? "An asset embed needs the id of the asset it shows"
      : !isOptionalText(attrs.alt) || !isOptionalText(attrs.caption)
        ? "An asset embed's alt text and caption must be text"
        : null,
  componentEmbed: componentAttrs,
  inlineComponentEmbed: componentAttrs,
};

/** The kinds of embeds a field allows. */
export interface RichTextEmbedKinds {
  entries: boolean;
  assets: boolean;
  components: boolean;
}

/** Every kind: for reading stored documents, which were checked when written. */
const ANY_EMBED: RichTextEmbedKinds = { entries: true, assets: true, components: true };

/** What a rich text field may embed, from its config. */
export function richTextEmbedKinds(field: { config?: FieldConfig }): RichTextEmbedKinds {
  return {
    entries: (field.config?.allowedModelIds?.length ?? 0) > 0,
    assets: field.config?.allowAssetEmbeds === true,
    components: (field.config?.allowedComponentIds?.length ?? 0) > 0,
  };
}

/** Node types that embed a component item: a block, or inline inside text. */
export const COMPONENT_EMBED_TYPES: Record<string, "block" | "inline"> = {
  componentEmbed: "block",
  inlineComponentEmbed: "inline",
};

/** The embed kind each embed node type needs, with the problem when it isn't allowed. */
const EMBED_KIND: Record<string, [keyof RichTextEmbedKinds, string]> = {
  embed: ["entries", "can't embed entries"],
  assetEmbed: ["assets", "can't embed assets"],
  componentEmbed: ["components", "can't embed components"],
  inlineComponentEmbed: ["components", "can't embed components"],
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

function parseNode(value: unknown, depth: number, allow: RichTextEmbedKinds): Parsed {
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
  const embedKind = EMBED_KIND[type];
  if (embedKind && !allow[embedKind[0]]) return { problem: embedKind[1] };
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
      const parsed = parseNode(child, depth + 1, allow);
      if ("problem" in parsed) return parsed;
      content.push(parsed.node);
    }
    node.content = content;
  }
  return { node };
}

/**
 * Reads a rich text document: the root is a `doc`, every node and mark is a known type with
 * valid attributes, and text nodes hold text. Embeds are allowed only of the kinds in `allow`
 * (`richTextEmbedKinds` of the field); without it, every kind (for reading stored documents).
 * Returns the document, or what's wrong with it.
 */
export function parseRichText(
  value: unknown,
  allow: RichTextEmbedKinds = ANY_EMBED,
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
    const parsed = parseNode(child, 1, allow);
    if ("problem" in parsed) return parsed;
    content.push(parsed.node);
  }
  return { document: { type: "doc", content } };
}

/** The entry ids a document embeds, in document order, each once. */
export function richTextEmbeds(document: RichTextNode): string[] {
  return collectIds(document, "embed", "entryId");
}

/** The asset ids a document embeds, in document order, each once. */
export function richTextAssetIds(document: RichTextNode): string[] {
  return collectIds(document, "assetEmbed", "assetId");
}

function collectIds(document: RichTextNode, type: string, attr: string): string[] {
  const ids: string[] = [];
  const visit = (node: RichTextNode) => {
    const id = node.type === type ? node.attrs?.[attr] : undefined;
    if (typeof id === "string" && !ids.includes(id)) ids.push(id);
    for (const child of node.content ?? []) visit(child);
  };
  visit(document);
  return ids;
}

/**
 * A component item embedded in rich text: `{ id, component, data }` like a component field's
 * item (stored: component model id, data by field id; API: component apiId, data by apiId).
 */
export interface RichTextComponentItem {
  id?: string;
  component: string;
  data: Record<string, unknown>;
}

/** The component item of an embed node's attributes, or null when it doesn't hold one. */
export function componentItemOf(attrs: RichTextNode["attrs"]): RichTextComponentItem | null {
  const data = attrs?.data;
  if (
    typeof attrs?.component !== "string" ||
    typeof data !== "object" ||
    data === null ||
    Array.isArray(data)
  ) {
    return null;
  }
  return {
    ...(typeof attrs.id === "string" ? { id: attrs.id } : {}),
    component: attrs.component,
    data: Object.fromEntries(Object.entries(data)),
  };
}

/**
 * The component items a document embeds, in document order (block and inline). Items inside
 * an item's own data (a component's rich text or component fields) aren't included.
 */
export function richTextComponents(document: RichTextNode): RichTextComponentItem[] {
  const items: RichTextComponentItem[] = [];
  const visit = (node: RichTextNode) => {
    const item = COMPONENT_EMBED_TYPES[node.type] ? componentItemOf(node.attrs) : null;
    if (item) items.push(item);
    for (const child of node.content ?? []) visit(child);
  };
  visit(document);
  return items;
}

/**
 * A rich text value with every embedded component item replaced by `map(item)`: how stored
 * and API data convert, and how items get ids. Only nodes on the way to an embed are copied;
 * a value without component embeds comes back as it is. Works on unchecked values: anything
 * that isn't node-shaped is kept.
 */
export function mapRichTextComponents(
  value: unknown,
  map: (item: RichTextComponentItem) => RichTextComponentItem,
): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
  let attrs: Record<string, unknown> | undefined;
  const type = "type" in value ? value.type : undefined;
  if (typeof type === "string" && COMPONENT_EMBED_TYPES[type]) {
    const current = attributesOf("attrs" in value ? value.attrs : undefined);
    const item = current ? componentItemOf(current) : null;
    if (current && item) {
      const mapped = map(item);
      attrs = { ...current, id: mapped.id ?? null, component: mapped.component, data: mapped.data };
    }
  }
  const children = "content" in value && Array.isArray(value.content) ? value.content : undefined;
  const content = children?.map((child) => mapRichTextComponents(child, map));
  const changed = content?.some((child, index) => child !== children?.[index]) ?? false;
  if (!attrs && !changed) return value;
  return { ...value, ...(attrs ? { attrs } : {}), ...(changed ? { content } : {}) };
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
    const parsed = parseRichText(item);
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

/**
 * An embedded asset as the renderers need it: an item of a rich text field's `assets` in the
 * Content API (`id url mimeType fileName alt width height srcSet`).
 */
export interface RichTextAsset {
  id: string;
  url: string;
  mimeType?: string | null;
  fileName?: string | null;
  alt?: string | null;
  width?: number | null;
  height?: number | null;
  /** Resized candidates (`<url> 640w, …`), when the deployment resizes images (imgproxy). */
  srcSet?: string | null;
}

/** An asset embed node's attributes: the node's alt text and caption override the asset's. */
export interface RichTextAssetEmbed {
  assetId: string;
  alt: string | null;
  caption: string | null;
}

export interface RichTextRenderOptions {
  /** Output for an embedded entry, e.g. a card built from the field's `references`. */
  renderEmbed?: (entryId: string) => string;
  /** The embedded assets (the field's `assets`). Embeds of assets not listed are left out. */
  assets?: readonly RichTextAsset[];
  /** Output for an asset embed, instead of `assetEmbedHtml`. */
  renderAsset?: (embed: RichTextAssetEmbed, asset: RichTextAsset) => string;
  /**
   * Output for an embedded component item, block or `inline`, instead of
   * `componentEmbedHtml`. Return "" to leave it out.
   */
  renderComponent?: (item: RichTextComponentItem, inline: boolean) => string;
}

/** The embed of an `assetEmbed` node and its asset among `options.assets`, if listed. */
function assetOf(
  node: RichTextNode,
  options: RichTextRenderOptions,
): { embed: RichTextAssetEmbed; asset: RichTextAsset } | null {
  const assetId = node.attrs?.assetId;
  const asset = options.assets?.find((candidate) => candidate.id === assetId);
  if (typeof assetId !== "string" || !asset) return null;
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : null);
  return {
    embed: { assetId, alt: text(node.attrs?.alt), caption: text(node.attrs?.caption) },
    asset,
  };
}

const isImage = (asset: RichTextAsset) =>
  asset.mimeType ? asset.mimeType.startsWith("image/") : asset.width != null;

/**
 * The default HTML of an asset embed: a `figure` with an `img` for images (alt text, `srcset`
 * when the asset has resized candidates, its dimensions, lazy loading), a link to the file
 * otherwise, and the caption as `figcaption`.
 */
export function assetEmbedHtml(embed: RichTextAssetEmbed, asset: RichTextAsset): string {
  const url = safeHref(asset.url);
  if (!url) return "";
  const caption = embed.caption ? `<figcaption>${escapeHtml(embed.caption)}</figcaption>` : "";
  const attrs = `data-asset-id="${escapeHtml(asset.id)}"`;
  if (!isImage(asset)) {
    const label = embed.caption ?? asset.fileName ?? url;
    return `<figure ${attrs}><a href="${escapeHtml(url)}">${escapeHtml(label)}</a></figure>`;
  }
  const alt = escapeHtml(embed.alt ?? asset.alt ?? "");
  const srcSet = asset.srcSet
    ? ` srcset="${escapeHtml(asset.srcSet)}" sizes="(min-width: 48rem) 48rem, 100vw"`
    : "";
  const size =
    asset.width && asset.height
      ? ` width="${Number(asset.width)}" height="${Number(asset.height)}"`
      : "";
  return `<figure ${attrs}><img src="${escapeHtml(url)}" alt="${alt}"${srcSet}${size} loading="lazy" decoding="async">${caption}</figure>`;
}

/**
 * The default HTML of an embedded component item: an empty `div` (a `span` inline) carrying
 * the component's apiId, the item's id and its data as JSON, for a script or a framework
 * renderer to hydrate: `<div data-component="Callout" data-id="cmp_…" data-props="{…}"></div>`.
 */
export function componentEmbedHtml(item: RichTextComponentItem, inline: boolean): string {
  const tag = inline ? "span" : "div";
  const id = item.id ? ` data-id="${escapeHtml(item.id)}"` : "";
  return `<${tag} data-component="${escapeHtml(item.component)}"${id} data-props="${escapeHtml(JSON.stringify(item.data))}"></${tag}>`;
}

/** A component embed node's output, from `renderComponent` or the default. */
function componentHtml(node: RichTextNode, options: RichTextRenderOptions): string {
  const item = componentItemOf(node.attrs);
  const inline = COMPONENT_EMBED_TYPES[node.type] === "inline";
  if (!item) return "";
  return (options.renderComponent ?? componentEmbedHtml)(item, inline);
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
        typeof language === "string" && CODE_LANGUAGE.test(language)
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
    case "assetEmbed": {
      const found = assetOf(node, options);
      return found ? (options.renderAsset ?? assetEmbedHtml)(found.embed, found.asset) : "";
    }
    case "componentEmbed":
    case "inlineComponentEmbed":
      return componentHtml(node, options);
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

/** Code block languages the outputs name (`language-…` classes, fence info): no spaces or quotes. */
const CODE_LANGUAGE = /^[\w+#-]+$/;

/** The longest run of `char` in `text`. */
function longestRun(text: string, char: string): number {
  let longest = 0;
  let run = 0;
  for (const c of text) {
    run = c === char ? run + 1 : 0;
    if (run > longest) longest = run;
  }
  return longest;
}

/**
 * A link destination: parentheses and white space encoded, so it can't end the link early
 * (`encodeURIComponent` leaves parentheses as they are).
 */
const markdownHref = (href: string) =>
  href.replace(/[()\s]/g, (char) =>
    char === "(" ? "%28" : char === ")" ? "%29" : encodeURIComponent(char),
  );

function markdownInline(nodes: RichTextNode[] | undefined, options: RichTextRenderOptions): string {
  return (nodes ?? [])
    .map((node) => {
      if (node.type === "hardBreak") return "  \n";
      // Markdown has no components: their HTML goes inline, which Markdown allows.
      if (node.type === "inlineComponentEmbed") return componentHtml(node, options);
      if (node.type !== "text") return markdownInline(node.content, options);
      const marks = node.marks ?? [];
      const has = (type: string) => marks.some((mark) => mark.type === type);
      const raw = node.text ?? "";
      if (has("code")) {
        // A fence longer than any backtick run inside, so the text can't close the span early;
        // line breaks become spaces (as a code span shows them anyway), so no line of it can
        // start a block, such as raw HTML, before the span is read.
        const flat = raw.replace(/\r\n?|\n/g, " ");
        const fence = "`".repeat(longestRun(flat, "`") + 1);
        const pad = /^`|`$/.test(flat) ? " " : "";
        let code = `${fence}${pad}${flat}${pad}${fence}`;
        const href = safeHref(marks.find((mark) => mark.type === "link")?.attrs?.href);
        if (href) code = `[${code}](${markdownHref(href)})`;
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
      if (href) text = `[${text}](${markdownHref(href)})`;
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
      return markdownInline(node.content, options);
    case "heading": {
      const level = Math.min(Math.max(Number(node.attrs?.level) || 2, 1), 6);
      return `${"#".repeat(level)} ${markdownInline(node.content, options)}`;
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
      // The language as the HTML output allows it: anything else could end the fence's line.
      const language =
        typeof node.attrs?.language === "string" && CODE_LANGUAGE.test(node.attrs.language)
          ? node.attrs.language
          : "";
      const code = (node.content ?? []).map((child) => child.text ?? "").join("");
      const fence = "`".repeat(Math.max(3, longestRun(code, "`") + 1));
      return `${fence}${language}\n${code}\n${fence}`;
    }
    case "horizontalRule":
      return "---";
    case "table": {
      const rows = (node.content ?? []).map((row) =>
        (row.content ?? []).map((cell) =>
          (cell.content ?? [])
            .map((block) => markdownInline(block.content, options))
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
    case "assetEmbed": {
      const found = assetOf(node, options);
      if (!found) return "";
      if (options.renderAsset) return options.renderAsset(found.embed, found.asset);
      const safe = safeHref(found.asset.url);
      const url = safe && markdownHref(safe);
      if (!url) return "";
      const { embed, asset } = found;
      const caption = embed.caption ? `\n\n_${escapeMarkdown(embed.caption)}_` : "";
      return isImage(asset)
        ? `![${escapeMarkdown(embed.alt ?? asset.alt ?? "")}](${url})${caption}`
        : `[${escapeMarkdown(embed.caption ?? asset.fileName ?? url)}](${url})`;
    }
    // Markdown has no components: the HTML block (`componentEmbedHtml` by default).
    case "componentEmbed":
      return componentHtml(node, options);
    case "text":
    case "hardBreak":
    case "inlineComponentEmbed":
      return markdownInline([node], options);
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
