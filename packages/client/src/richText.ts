/**
 * Renders rich text fields (ProseMirror JSON, the `json` of a `RichText`) to HTML or plain text.
 * Text and attributes are escaped, and links keep only http(s), mailto and relative URLs, so the
 * HTML is safe to insert. Unknown nodes render their children; unknown marks are dropped.
 */

export interface RichTextNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: RichTextNode[];
}

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);

function safeHref(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const href = value.trim();
  if (/^(https?:|mailto:)/i.test(href) || /^[/#?]/.test(href)) return href;
  return null;
}

const BLOCK_TAGS: Record<string, string> = {
  paragraph: "p",
  blockquote: "blockquote",
  bulletList: "ul",
  orderedList: "ol",
  listItem: "li",
};

function renderMarks(text: string, marks: RichTextNode["marks"]): string {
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

function renderNode(node: RichTextNode): string {
  const children = (node.content ?? []).map(renderNode).join("");
  switch (node.type) {
    case "text":
      return renderMarks(node.text ?? "", node.marks);
    case "heading": {
      const level = Math.min(Math.max(Number(node.attrs?.level) || 2, 1), 6);
      return `<h${level}>${children}</h${level}>`;
    }
    case "codeBlock":
      return `<pre><code>${children}</code></pre>`;
    case "hardBreak":
      return "<br>";
    case "horizontalRule":
      return "<hr>";
    default: {
      const tag = BLOCK_TAGS[node.type];
      return tag ? `<${tag}>${children}</${tag}>` : children;
    }
  }
}

export function richTextToHtml(document: RichTextNode | null | undefined): string {
  return document ? renderNode(document) : "";
}

/** Text content, blocks separated by blank lines: for excerpts, meta descriptions and search. */
export function richTextToPlainText(document: RichTextNode | null | undefined): string {
  if (!document) return "";
  if (document.type === "text") return document.text ?? "";
  const parts = (document.content ?? []).map(richTextToPlainText);
  const blocks = document.type === "doc" || document.type.endsWith("List");
  return parts.join(blocks ? "\n\n" : "");
}
