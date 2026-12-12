// ../core/src/richText.ts
var COMPONENT_EMBED_TYPES = {
  componentEmbed: "block",
  inlineComponentEmbed: "inline"
};
function richTextEmbeds(document) {
  return collectIds(document, "embed", "entryId");
}
function richTextAssetIds(document) {
  return collectIds(document, "assetEmbed", "assetId");
}
function collectIds(document, type, attr) {
  const ids = [];
  const visit = (node) => {
    const id = node.type === type ? node.attrs?.[attr] : void 0;
    if (typeof id === "string" && !ids.includes(id)) ids.push(id);
    for (const child of node.content ?? []) visit(child);
  };
  visit(document);
  return ids;
}
function componentItemOf(attrs) {
  const data = attrs?.data;
  if (typeof attrs?.component !== "string" || typeof data !== "object" || data === null || Array.isArray(data)) {
    return null;
  }
  return {
    ...typeof attrs.id === "string" ? { id: attrs.id } : {},
    component: attrs.component,
    data: Object.fromEntries(Object.entries(data))
  };
}
function richTextComponents(document) {
  const items = [];
  const visit = (node) => {
    const item = COMPONENT_EMBED_TYPES[node.type] ? componentItemOf(node.attrs) : null;
    if (item) items.push(item);
    for (const child of node.content ?? []) visit(child);
  };
  visit(document);
  return items;
}
var ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};
var escapeHtml = (text2) => text2.replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char);
function isSafeLinkHref(href) {
  const trimmed = href.trim();
  return /^(https?:|mailto:)/i.test(trimmed) || /^[/#?]/.test(trimmed);
}
function safeHref(value) {
  return typeof value === "string" && isSafeLinkHref(value) ? value.trim() : null;
}
function assetOf(node, options) {
  const assetId = node.attrs?.assetId;
  const asset = options.assets?.find((candidate) => candidate.id === assetId);
  if (typeof assetId !== "string" || !asset) return null;
  const text2 = (value) => typeof value === "string" && value.trim() ? value : null;
  return {
    embed: { assetId, alt: text2(node.attrs?.alt), caption: text2(node.attrs?.caption) },
    asset
  };
}
var isImage = (asset) => asset.mimeType ? asset.mimeType.startsWith("image/") : asset.width != null;
function assetEmbedHtml(embed, asset) {
  const url = safeHref(asset.url);
  if (!url) return "";
  const caption = embed.caption ? `<figcaption>${escapeHtml(embed.caption)}</figcaption>` : "";
  const attrs = `data-asset-id="${escapeHtml(asset.id)}"`;
  if (!isImage(asset)) {
    const label = embed.caption ?? asset.fileName ?? url;
    return `<figure ${attrs}><a href="${escapeHtml(url)}">${escapeHtml(label)}</a></figure>`;
  }
  const alt = escapeHtml(embed.alt ?? asset.alt ?? "");
  const srcSet = asset.srcSet ? ` srcset="${escapeHtml(asset.srcSet)}" sizes="(min-width: 48rem) 48rem, 100vw"` : "";
  const size = asset.width && asset.height ? ` width="${Number(asset.width)}" height="${Number(asset.height)}"` : "";
  return `<figure ${attrs}><img src="${escapeHtml(url)}" alt="${alt}"${srcSet}${size} loading="lazy" decoding="async">${caption}</figure>`;
}
function componentEmbedHtml(item, inline) {
  const tag = inline ? "span" : "div";
  const id = item.id ? ` data-id="${escapeHtml(item.id)}"` : "";
  return `<${tag} data-component="${escapeHtml(item.component)}"${id} data-props="${escapeHtml(JSON.stringify(item.data))}"></${tag}>`;
}
function componentHtml(node, options) {
  const item = componentItemOf(node.attrs);
  const inline = COMPONENT_EMBED_TYPES[node.type] === "inline";
  if (!item) return "";
  return (options.renderComponent ?? componentEmbedHtml)(item, inline);
}
var HTML_BLOCKS = {
  paragraph: "p",
  blockquote: "blockquote",
  bulletList: "ul",
  listItem: "li",
  tableRow: "tr"
};
function htmlMarks(text2, marks) {
  let html = escapeHtml(text2);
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
function spanAttrs(attrs) {
  const colspan = Number(attrs?.colspan ?? 1);
  const rowspan = Number(attrs?.rowspan ?? 1);
  return `${colspan > 1 ? ` colspan="${colspan}"` : ""}${rowspan > 1 ? ` rowspan="${rowspan}"` : ""}`;
}
function renderHtml(node, options) {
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
      const cls = typeof language === "string" && CODE_LANGUAGE.test(language) ? ` class="language-${language}"` : "";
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
      return typeof node.attrs?.entryId === "string" ? options.renderEmbed?.(node.attrs.entryId) ?? "" : "";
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
function richTextToHtml(document, options = {}) {
  return document ? renderHtml(document, options) : "";
}
function richTextToPlainText(document) {
  if (!document) return "";
  if (document.type === "text") return document.text ?? "";
  if (document.type === "hardBreak") return "\n";
  const parts = (document.content ?? []).map(richTextToPlainText);
  const blocks = document.type === "doc" || document.type.endsWith("List") || document.type === "blockquote" || document.type === "table";
  if (blocks) return parts.filter((part) => part !== "").join("\n\n");
  return parts.join(document.type === "tableRow" ? "	" : "");
}
var escapeMarkdown = (text2) => text2.replace(/([\\`*_[\]<>|~])/g, "\\$1");
var CODE_LANGUAGE = /^[\w+#-]+$/;
function longestRun(text2, char) {
  let longest = 0;
  let run = 0;
  for (const c of text2) {
    run = c === char ? run + 1 : 0;
    if (run > longest) longest = run;
  }
  return longest;
}
var markdownHref = (href) => href.replace(
  /[()\s]/g,
  (char) => char === "(" ? "%28" : char === ")" ? "%29" : encodeURIComponent(char)
);
function markdownInline(nodes, options) {
  return (nodes ?? []).map((node) => {
    if (node.type === "hardBreak") return "  \n";
    if (node.type === "inlineComponentEmbed") return componentHtml(node, options);
    if (node.type !== "text") return markdownInline(node.content, options);
    const marks = node.marks ?? [];
    const has = (type) => marks.some((mark) => mark.type === type);
    const raw = node.text ?? "";
    if (has("code")) {
      const flat = raw.replace(/\r\n?|\n/g, " ");
      const fence = "`".repeat(longestRun(flat, "`") + 1);
      const pad = /^`|`$/.test(flat) ? " " : "";
      let code = `${fence}${pad}${flat}${pad}${fence}`;
      const href2 = safeHref(marks.find((mark) => mark.type === "link")?.attrs?.href);
      if (href2) code = `[${code}](${markdownHref(href2)})`;
      return code;
    }
    const [, lead = "", core = "", trail = ""] = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw) ?? [];
    if (!core) return raw;
    let text2 = escapeMarkdown(core);
    if (has("strike")) text2 = `~~${text2}~~`;
    if (has("italic")) text2 = `_${text2}_`;
    if (has("bold")) text2 = `**${text2}**`;
    const href = safeHref(marks.find((mark) => mark.type === "link")?.attrs?.href);
    if (href) text2 = `[${text2}](${markdownHref(href)})`;
    return `${lead}${text2}${trail}`;
  }).join("");
}
var indent = (text2, prefix) => text2.split("\n").map((line) => line ? `${prefix}${line}` : line).join("\n");
function markdownBlock(node, options) {
  const blocks = (nodes) => (nodes ?? []).map((child) => markdownBlock(child, options)).filter((text2) => text2 !== "").join("\n\n");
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
      return (node.content ?? []).map((item, index) => {
        const marker = node.type === "bulletList" ? "- " : `${start + index}. `;
        const body = blocks(item.content);
        return marker + indent(body, " ".repeat(marker.length)).slice(marker.length);
      }).join("\n");
    }
    case "codeBlock": {
      const language = typeof node.attrs?.language === "string" && CODE_LANGUAGE.test(node.attrs.language) ? node.attrs.language : "";
      const code = (node.content ?? []).map((child) => child.text ?? "").join("");
      const fence = "`".repeat(Math.max(3, longestRun(code, "`") + 1));
      return `${fence}${language}
${code}
${fence}`;
    }
    case "horizontalRule":
      return "---";
    case "table": {
      const rows = (node.content ?? []).map(
        (row) => (row.content ?? []).map(
          (cell) => (cell.content ?? []).map((block) => markdownInline(block.content, options)).join(" ").replace(/\n/g, " ")
        )
      );
      const [header = [], ...body] = rows;
      const width = Math.max(1, ...rows.map((row) => row.length));
      const line = (cells) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
      return [line(header), line(Array(width).fill("---")), ...body.map(line)].join("\n");
    }
    case "embed":
      return typeof node.attrs?.entryId === "string" ? options.renderEmbed?.(node.attrs.entryId) ?? "" : "";
    case "assetEmbed": {
      const found = assetOf(node, options);
      if (!found) return "";
      if (options.renderAsset) return options.renderAsset(found.embed, found.asset);
      const safe = safeHref(found.asset.url);
      const url = safe && markdownHref(safe);
      if (!url) return "";
      const { embed, asset } = found;
      const caption = embed.caption ? `

_${escapeMarkdown(embed.caption)}_` : "";
      return isImage(asset) ? `![${escapeMarkdown(embed.alt ?? asset.alt ?? "")}](${url})${caption}` : `[${escapeMarkdown(embed.caption ?? asset.fileName ?? url)}](${url})`;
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
function richTextToMarkdown(document, options = {}) {
  return document ? markdownBlock(document, options) : "";
}

// src/richTextRender.ts
var BLOCK_TAGS = {
  paragraph: "p",
  blockquote: "blockquote",
  bulletList: "ul",
  listItem: "li",
  tableRow: "tr",
  horizontalRule: "hr",
  hardBreak: "br"
};
var MARK_TAGS = {
  bold: "strong",
  italic: "em",
  underline: "u",
  strike: "s",
  code: "code"
};
var isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var text = (value) => typeof value === "string" && value.trim() ? value : null;
function resolveEmbeds(content) {
  const items = /* @__PURE__ */ new Map();
  const list = content.components ?? null;
  let index = 0;
  const visit = (node) => {
    if (COMPONENT_EMBED_TYPES[node.type]) {
      const id = typeof node.attrs?.id === "string" ? node.attrs.id : null;
      const byId = id && list ? list.find((item2) => item2.id === id) : void 0;
      const item = byId ?? (list && !list.some((candidate) => candidate.id) ? list[index] : void 0);
      index += 1;
      if (item) items.set(node, item);
      else if (!list) {
        const stored = componentItemOf(node.attrs);
        if (stored)
          items.set(node, { ...stored.data, __typename: stored.component, id: stored.id ?? null });
      }
    }
    for (const child of node.content ?? []) visit(child);
  };
  if (content.json) visit(content.json);
  return {
    component: (node) => items.get(node) ?? null,
    asset: (node) => {
      const id = node.attrs?.assetId;
      const inline = node.attrs?.asset;
      return content.assets?.find((asset) => asset.id === id) ?? (isObject(inline) && typeof inline.url === "string" && typeof inline.id === "string" ? { ...inline, id: inline.id, url: inline.url } : null);
    },
    entry: (node) => {
      const id = node.attrs?.entryId;
      const inline = node.attrs?.entry;
      return content.references?.find((entry) => entry.id === id) ?? (isObject(inline) && typeof inline.id === "string" ? { ...inline, id: inline.id } : null);
    }
  };
}
function renderRichText(content, renderers, factory) {
  if (!content?.json) return [];
  const embeds = resolveEmbeds(content);
  let keys = 0;
  const { element, component, text: textNode } = factory;
  const withMarks = (node) => {
    let output = textNode(node.text ?? "");
    for (const mark of node.marks ?? []) {
      const custom = renderers.marks?.[mark.type];
      if (custom) {
        output = component(custom, { mark, children: output }, keys++);
        continue;
      }
      const tag = MARK_TAGS[mark.type];
      if (tag) output = element(tag, {}, [output], keys++);
      else if (mark.type === "link") {
        const href = typeof mark.attrs?.href === "string" ? mark.attrs.href.trim() : "";
        if (isSafeLinkHref(href)) output = element("a", { href }, [output], keys++);
      }
    }
    return output;
  };
  const assetElement = (node, asset) => {
    const alt = text(node.attrs?.alt) ?? asset.alt ?? "";
    const caption = text(node.attrs?.caption);
    if (renderers.asset) return component(renderers.asset, { asset, alt, caption, node }, keys++);
    if (!isSafeLinkHref(asset.url)) return null;
    const image = asset.mimeType ? asset.mimeType.startsWith("image/") : asset.width != null;
    const body = image ? element(
      "img",
      {
        src: asset.url,
        alt,
        srcset: asset.srcSet ?? void 0,
        sizes: asset.srcSet ? "(min-width: 48rem) 48rem, 100vw" : void 0,
        width: asset.width && asset.height ? asset.width : void 0,
        height: asset.width && asset.height ? asset.height : void 0,
        loading: "lazy",
        decoding: "async"
      },
      [],
      keys++
    ) : element(
      "a",
      { href: asset.url },
      [textNode(caption ?? asset.fileName ?? asset.url)],
      keys++
    );
    const children = image && caption ? [body, element("figcaption", {}, [textNode(caption)], keys++)] : [body];
    return element("figure", { "data-asset-id": asset.id }, children, keys++);
  };
  const componentElement = (node, item) => {
    const inline = COMPONENT_EMBED_TYPES[node.type] === "inline";
    const custom = renderers.components?.[item.__typename] ?? renderers.component;
    if (custom) return component(custom, { item, inline, node }, keys++);
    const { __typename, id, ...data } = item;
    return element(
      inline ? "span" : "div",
      {
        "data-component": __typename,
        "data-id": id ?? void 0,
        "data-props": JSON.stringify(data)
      },
      [],
      keys++
    );
  };
  const render = (node) => {
    if (node.type === "text") return withMarks(node);
    const custom = renderers.nodes?.[node.type];
    const children = (node.content ?? []).flatMap((child) => {
      const rendered = render(child);
      return rendered === null ? [] : [rendered];
    });
    if (custom) return component(custom, { node, children }, keys++);
    const attrs = node.attrs ?? {};
    switch (node.type) {
      case "doc":
        return element("div", {}, children, keys++);
      case "heading": {
        const level = Math.min(Math.max(Number(attrs.level) || 2, 1), 6);
        return element(`h${level}`, {}, children, keys++);
      }
      case "orderedList": {
        const start = Number(attrs.start ?? 1);
        return element(
          "ol",
          { start: Number.isInteger(start) && start !== 1 ? start : void 0 },
          children,
          keys++
        );
      }
      case "codeBlock": {
        const language = attrs.language;
        const cls = typeof language === "string" && /^[\w+#-]+$/.test(language) ? `language-${language}` : void 0;
        return element("pre", {}, [element("code", { class: cls }, children, keys++)], keys++);
      }
      case "table":
        return element("table", {}, [element("tbody", {}, children, keys++)], keys++);
      case "tableHeader":
      case "tableCell": {
        const span = (value) => Number(value ?? 1) > 1 ? Number(value) : void 0;
        return element(
          node.type === "tableHeader" ? "th" : "td",
          { colspan: span(attrs.colspan), rowspan: span(attrs.rowspan) },
          children,
          keys++
        );
      }
      case "embed": {
        const entry = embeds.entry(node);
        return entry && renderers.entry ? component(renderers.entry, { entry, node }, keys++) : null;
      }
      case "assetEmbed": {
        const asset = embeds.asset(node);
        return asset ? assetElement(node, asset) : null;
      }
      case "componentEmbed":
      case "inlineComponentEmbed": {
        const item = embeds.component(node);
        return item ? componentElement(node, item) : null;
      }
      default: {
        const tag = BLOCK_TAGS[node.type];
        if (tag) return element(tag, {}, children, keys++);
        return children.length === 1 && children[0] !== void 0 ? children[0] : element("span", {}, children, keys++);
      }
    }
  };
  return (content.json.content ?? []).flatMap((node) => {
    const rendered = render(node);
    return rendered === null ? [] : [rendered];
  });
}

export {
  richTextEmbeds,
  richTextAssetIds,
  richTextComponents,
  escapeHtml,
  assetEmbedHtml,
  componentEmbedHtml,
  richTextToHtml,
  richTextToPlainText,
  richTextToMarkdown,
  renderRichText
};
