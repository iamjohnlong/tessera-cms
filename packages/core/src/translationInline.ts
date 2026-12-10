import type { RichTextNode } from "./richText";

/**
 * Translation segments (L10N-08, docs/TRANSLATION-FILES.md): a text value split into the pieces
 * a translator works on, with rich text formatting and embeds as inline codes, so a vendor's
 * tool can move them but not break the document's structure.
 *
 * - A plain text value (string, text, markdown) is one segment of text.
 * - Rich text is one segment per text block (paragraph, heading); code blocks stay untranslated.
 *   Inside a block, marks (bold, italic, links…) are paired codes around their text, and inline
 *   nodes (line breaks, inline component embeds) and inline code are standalone codes: they
 *   can't be edited and must stay in the translation exactly once.
 * - Code ids are unique within the value (a translation unit): `1`, `2`, …; segment ids are
 *   `s1`, `s2`, … counting every text block in document order, so a block's id only changes
 *   when the structure before it does.
 */

/** One piece of a segment: text, the start or end of a paired code, or a standalone code. */
export type InlineToken = { text: string } | { open: string } | { close: string } | { ph: string };

/** What an inline code stands for. */
export interface InlineCode {
  id: string;
  /** `pc`: formatting around text (a mark); `ph`: a standalone inline node or code text. */
  kind: "pc" | "ph";
  /** The ProseMirror mark (pc) or inline node (ph). */
  data: unknown;
  /** For people and translation tools: "bold", "link", "line break", "embed", "code". */
  label: string;
}

export interface Segment {
  id: string;
  source: InlineToken[];
}

/** A value split into segments, with its inline codes. */
export interface SegmentedValue {
  segments: Segment[];
  codes: InlineCode[];
}

/** JSON with object keys in order, so equal values give equal strings. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

const FNV_PRIME = 0x100000001b3n;
const FNV_OFFSET = 0xcbf29ce484222325n;
const MASK_64 = 0xffffffffffffffffn;

/** A short fingerprint of a value (64-bit FNV-1a of its stable JSON, hex): source change detection. */
export function contentHash(value: unknown): string {
  let hash = FNV_OFFSET;
  for (const byte of new TextEncoder().encode(stableJson(value))) {
    hash = ((hash ^ BigInt(byte)) * FNV_PRIME) & MASK_64;
  }
  return hash.toString(16).padStart(16, "0");
}

const isNode = (value: unknown): value is RichTextNode =>
  typeof value === "object" && value !== null && !Array.isArray(value) && "type" in value;

/** Text blocks: their inline content is one segment. Any node holding text nodes counts too. */
const TEXT_BLOCKS: Record<string, true> = { paragraph: true, heading: true };
/** Nodes whose text isn't translated. */
const UNTRANSLATED_BLOCKS: Record<string, true> = { codeBlock: true };

const isTextBlock = (node: RichTextNode) =>
  Boolean(TEXT_BLOCKS[node.type]) || (node.content ?? []).some((child) => child.type === "text");

const hasCodeMark = (node: RichTextNode) => (node.marks ?? []).some((mark) => mark.type === "code");

const MARK_LABELS: Record<string, string> = {
  bold: "bold",
  italic: "italic",
  underline: "underline",
  strike: "strikethrough",
  link: "link",
};
const NODE_LABELS: Record<string, string> = {
  hardBreak: "line break",
  inlineComponentEmbed: "embed",
  text: "code",
};

/** Splits a field value into segments: rich text by text block, other text as one segment. */
export function segmentValue(type: string, value: unknown): SegmentedValue {
  if (type !== "richText") {
    return typeof value === "string" && value.trim()
      ? { segments: [{ id: "s1", source: [{ text: value }] }], codes: [] }
      : { segments: [], codes: [] };
  }
  const segments: Segment[] = [];
  const codes: InlineCode[] = [];
  let blocks = 0;
  const visit = (node: RichTextNode) => {
    if (UNTRANSLATED_BLOCKS[node.type]) return;
    if (isTextBlock(node)) {
      blocks += 1;
      const added = codes.length;
      const source = inlineTokens(node.content ?? [], codes);
      if (source.some((token) => "text" in token && token.text.trim())) {
        segments.push({ id: `s${blocks}`, source });
      } else {
        codes.length = added;
      }
      return;
    }
    for (const child of node.content ?? []) if (isNode(child)) visit(child);
  };
  if (isNode(value)) visit(value);
  return { segments, codes };
}

/** A block's inline content as tokens; marks nest so the longest-running one is outermost. */
function inlineTokens(children: RichTextNode[], codes: InlineCode[]): InlineToken[] {
  const tokens: InlineToken[] = [];
  const open: { key: string; id: string }[] = [];
  const add = (kind: InlineCode["kind"], data: unknown, label: string) => {
    const id = String(codes.length + 1);
    codes.push({ id, kind, data, label });
    return id;
  };
  const isText = (node: RichTextNode) =>
    node.type === "text" && typeof node.text === "string" && !hasCodeMark(node);
  /** How many text nodes from `index` on carry the mark (inline nodes between don't end it). */
  const runOf = (index: number, key: string) => {
    let count = 0;
    for (const node of children.slice(index)) {
      if (!isText(node)) continue;
      if (!(node.marks ?? []).some((mark) => stableJson(mark) === key)) break;
      count += 1;
    }
    return count;
  };
  /** Closes the open codes from the innermost out, down to those the next text still has. */
  const closeTo = (next: RichTextNode | undefined) => {
    const keys = (next?.marks ?? []).map(stableJson);
    let kept = 0;
    while (kept < open.length && keys.includes(open[kept]?.key ?? "")) kept += 1;
    while (open.length > kept) {
      const closed = open.pop();
      if (closed) tokens.push({ close: closed.id });
    }
  };
  for (const [index, child] of children.entries()) {
    if (!isText(child)) {
      // Formatting the next text doesn't share ends before the code, not after it.
      closeTo(children.slice(index + 1).find(isText));
      tokens.push({ ph: add("ph", child, NODE_LABELS[child.type] ?? child.type) });
      continue;
    }
    closeTo(child);
    const opening = (child.marks ?? [])
      .filter((mark) => !open.some((item) => item.key === stableJson(mark)))
      .map((mark) => ({ mark, key: stableJson(mark), run: runOf(index, stableJson(mark)) }))
      .sort((a, b) => b.run - a.run);
    for (const { mark, key } of opening) {
      const id = add("pc", mark, MARK_LABELS[mark.type] ?? mark.type);
      open.push({ key, id });
      tokens.push({ open: id });
    }
    const last = tokens[tokens.length - 1];
    if (last && "text" in last) last.text += child.text ?? "";
    else tokens.push({ text: child.text ?? "" });
  }
  while (open.length > 0) {
    const closed = open.pop();
    if (closed) tokens.push({ close: closed.id });
  }
  return tokens;
}

/** Why a translation can't be used, or the inline content it makes. */
export type Rebuilt<T> = { ok: true; value: T } | { ok: false; problem: string };

/**
 * A translated segment as rich text inline content, with the codes of its source: formatting
 * may move, be dropped or be repeated; standalone codes (line breaks, embeds, code) must each
 * appear exactly once; codes the source segment doesn't have are refused.
 */
export function rebuildInline(
  target: readonly InlineToken[],
  source: readonly InlineToken[],
  codes: readonly InlineCode[],
): Rebuilt<RichTextNode[]> {
  const allowed = new Set(
    source.flatMap((token) => ("open" in token ? [token.open] : "ph" in token ? [token.ph] : [])),
  );
  const codeOf = (id: string) => (allowed.has(id) ? codes.find((code) => code.id === id) : null);
  const content: RichTextNode[] = [];
  const active: string[] = [];
  const placed = new Map<string, number>();
  for (const token of target) {
    if ("text" in token) {
      if (!token.text) continue;
      const marks: { type: string; attrs?: Record<string, unknown> }[] = [];
      const seen = new Set<string>();
      for (const id of [...active].sort((a, b) => Number(a) - Number(b))) {
        const mark = codeOf(id)?.data;
        const key = stableJson(mark);
        if (isNode(mark) && !seen.has(key)) {
          seen.add(key);
          marks.push(mark);
        }
      }
      const last = content[content.length - 1];
      if (
        last?.type === "text" &&
        !hasCodeMark(last) &&
        stableJson(last.marks ?? []) === stableJson(marks)
      ) {
        last.text = `${last.text ?? ""}${token.text}`;
      } else {
        content.push({ type: "text", text: token.text, ...(marks.length > 0 ? { marks } : {}) });
      }
    } else if ("open" in token) {
      const code = codeOf(token.open);
      if (!code) return { ok: false, problem: `The source has no inline code ${token.open}` };
      if (code.kind !== "pc") {
        return { ok: false, problem: `Code ${token.open} (${code.label}) stands alone` };
      }
      active.push(token.open);
    } else if ("close" in token) {
      const at = active.lastIndexOf(token.close);
      if (at < 0) return { ok: false, problem: `Code ${token.close} is closed but wasn't opened` };
      active.splice(at, 1);
    } else {
      const code = codeOf(token.ph);
      if (!code) return { ok: false, problem: `The source has no inline code ${token.ph}` };
      if (code.kind !== "ph" || !isNode(code.data)) {
        return { ok: false, problem: `Code ${token.ph} (${code.label}) must surround text` };
      }
      placed.set(token.ph, (placed.get(token.ph) ?? 0) + 1);
      content.push(structuredClone(code.data));
    }
  }
  if (active.length > 0) {
    return { ok: false, problem: `Code ${active[0]} (formatting) isn't closed` };
  }
  for (const token of source) {
    if (!("ph" in token)) continue;
    const count = placed.get(token.ph) ?? 0;
    if (count !== 1) {
      const label = codes.find((code) => code.id === token.ph)?.label ?? "code";
      return {
        ok: false,
        problem: `The ${label} (code ${token.ph}) must appear exactly once in the translation, not ${count} times`,
      };
    }
  }
  return { ok: true, value: content };
}

/**
 * A text value with its segments translated: rich text keeps its structure and gets each
 * block's translated inline content; plain text is the translated text (a string on one line).
 * Every segment needs a translation.
 */
export function translateValue(
  type: string,
  value: unknown,
  segmented: SegmentedValue,
  targets: ReadonlyMap<string, readonly InlineToken[]>,
): Rebuilt<unknown> {
  const missing = segmented.segments.filter((segment) => !hasText(targets.get(segment.id)));
  if (segmented.segments.length === 0)
    return { ok: false, problem: "There's nothing to translate" };
  if (missing.length > 0) {
    return {
      ok: false,
      problem: `${missing.length} of ${segmented.segments.length} segments aren't translated`,
    };
  }
  if (type !== "richText") {
    const tokens = targets.get("s1") ?? [];
    if (tokens.some((token) => !("text" in token))) {
      return { ok: false, problem: "This text has no inline codes; remove the tags" };
    }
    const text = tokens.map((token) => ("text" in token ? token.text : "")).join("");
    return { ok: true, value: type === "string" ? text.trim().replace(/\s*\n\s*/g, " ") : text };
  }
  const blocks = new Map<string, RichTextNode[]>();
  for (const segment of segmented.segments) {
    const rebuilt = rebuildInline(targets.get(segment.id) ?? [], segment.source, segmented.codes);
    if (!rebuilt.ok) return { ok: false, problem: `Segment ${segment.id}: ${rebuilt.problem}` };
    blocks.set(segment.id, rebuilt.value);
  }
  let count = 0;
  const visit = (node: RichTextNode): RichTextNode => {
    if (UNTRANSLATED_BLOCKS[node.type]) return node;
    if (isTextBlock(node)) {
      count += 1;
      const content = blocks.get(`s${count}`);
      return content ? { ...node, content } : node;
    }
    return node.content ? { ...node, content: node.content.map(visit) } : node;
  };
  return { ok: true, value: isNode(value) ? visit(value) : value };
}

/** Whether tokens hold any text beyond whitespace. */
export const hasText = (tokens: readonly InlineToken[] | null | undefined): boolean =>
  Boolean(tokens?.some((token) => "text" in token && token.text.trim()));

/** The plain text of tokens, codes left out. */
export const tokensText = (tokens: readonly InlineToken[]): string =>
  tokens.map((token) => ("text" in token ? token.text : "")).join("");

/**
 * Tokens as text with placeholders, as CSV files and the translation memory hold them:
 * `{1}`…`{/1}` around formatted text, `{2/}` for a standalone code, `{{`/`}}` for literal braces.
 */
export function toPlaceholders(tokens: readonly InlineToken[]): string {
  return tokens
    .map((token) =>
      "text" in token
        ? token.text.replace(/\{/g, "{{").replace(/\}/g, "}}")
        : "open" in token
          ? `{${token.open}}`
          : "close" in token
            ? `{/${token.close}}`
            : `{${token.ph}/}`,
    )
    .join("");
}

/** Text with placeholders (`toPlaceholders`) as tokens; unmatched braces are literal text. */
export function fromPlaceholders(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const pushText = (value: string) => {
    const last = tokens[tokens.length - 1];
    if (last && "text" in last) last.text += value;
    else if (value) tokens.push({ text: value });
  };
  const pattern = /\{\{|\}\}|\{(\/?)([A-Za-z0-9_-]{1,32})(\/?)\}/g;
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    pushText(text.slice(at, match.index));
    at = match.index + match[0].length;
    const [whole, closing, id = "", standalone] = match;
    if (whole === "{{") pushText("{");
    else if (whole === "}}") pushText("}");
    else if (closing && standalone) pushText(whole);
    else if (closing) tokens.push({ close: id });
    else if (standalone) tokens.push({ ph: id });
    else tokens.push({ open: id });
  }
  pushText(text.slice(at));
  return tokens;
}

/**
 * A segment's tokens with codes numbered 1, 2, … in the order they appear, as the translation
 * memory keys segments (so equal text with equal formatting matches in any unit), and the code
 * ids in that order, to map a remembered translation back.
 */
export function memoryForm(tokens: readonly InlineToken[]): { text: string; ids: string[] } {
  const ids: string[] = [];
  const local = (id: string) => {
    if (!ids.includes(id)) ids.push(id);
    return String(ids.indexOf(id) + 1);
  };
  const renumbered = tokens.map(
    (token): InlineToken =>
      "text" in token
        ? token
        : "open" in token
          ? { open: local(token.open) }
          : "close" in token
            ? { close: local(token.close) }
            : { ph: local(token.ph) },
  );
  return { text: toPlaceholders(renumbered), ids };
}

/** A remembered translation (memory form) as tokens with the segment's own code ids. */
export function fromMemoryForm(text: string, ids: readonly string[]): InlineToken[] | null {
  const tokens: InlineToken[] = [];
  for (const token of fromPlaceholders(text)) {
    if ("text" in token) {
      tokens.push(token);
      continue;
    }
    const local = "open" in token ? token.open : "close" in token ? token.close : token.ph;
    const id = ids[Number(local) - 1];
    if (id === undefined) return null;
    tokens.push("open" in token ? { open: id } : "close" in token ? { close: id } : { ph: id });
  }
  return tokens;
}
