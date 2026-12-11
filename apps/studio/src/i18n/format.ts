/**
 * The message syntax of the Studio's translations: a small subset of ICU MessageFormat.
 *
 * - `{name}`: a value.
 * - `{count, plural, =0 {none} one {# entry} other {# entries}}`: a plural, chosen with the
 *   locale's `Intl.PluralRules`; `#` is the number in the locale's format.
 * - `{count, number}`: a number in the locale's format.
 * - `{kind, select, publish {…} other {…}}`: a choice by value.
 * - `<b>text</b>`: a tag, for `Trans` to wrap in an element; `t()` keeps only its text.
 * - `'{'`, `'}'`, `'<'`: an apostrophe right before a syntax character quotes text up to the
 *   next apostrophe, as in ICU. Other apostrophes are plain text.
 */

export type MessageNode =
  | string
  | { kind: "value"; name: string; format?: "number" }
  | { kind: "plural"; name: string; cases: Record<string, MessageNode[]> }
  | { kind: "select"; name: string; cases: Record<string, MessageNode[]> }
  | { kind: "pound" }
  | { kind: "tag"; name: string; children: MessageNode[] };

const QUOTABLE = "{}<";
const TAG_OPEN = /^<([a-z][a-zA-Z0-9]*)>/;

class Parser {
  private at = 0;
  private readonly source: string;
  constructor(source: string) {
    this.source = source;
  }

  /** False when parsing stopped early, at a `}` nothing opened. */
  get finished(): boolean {
    return this.at >= this.source.length;
  }

  /** Parses up to a closing `}` or the closing tag of `inTag`, which stay unconsumed. */
  nodes(inPlural: boolean, inTag?: string): MessageNode[] {
    const out: MessageNode[] = [];
    let text = "";
    const flush = () => {
      if (text) out.push(text);
      text = "";
    };
    while (this.at < this.source.length) {
      const char = this.source.charAt(this.at);
      const next = this.source.charAt(this.at + 1);
      if (char === "'" && next === "'") {
        text += "'";
        this.at += 2;
      } else if (char === "'" && next && QUOTABLE.includes(next)) {
        const end = this.source.indexOf("'", this.at + 1);
        const stop = end === -1 ? this.source.length : end;
        text += this.source.slice(this.at + 1, stop);
        this.at = stop + 1;
      } else if (char === "{") {
        flush();
        out.push(this.argument());
      } else if (char === "}") {
        break;
      } else if (char === "#" && inPlural) {
        flush();
        out.push({ kind: "pound" });
        this.at += 1;
      } else if (char === "<") {
        const rest = this.source.slice(this.at);
        if (inTag && rest.startsWith(`</${inTag}>`)) break;
        const open = TAG_OPEN.exec(rest);
        if (open?.[1] && rest.includes(`</${open[1]}>`)) {
          flush();
          this.at += open[0].length;
          const children = this.nodes(inPlural, open[1]);
          this.at += open[1].length + 3;
          out.push({ kind: "tag", name: open[1], children });
        } else {
          text += char;
          this.at += 1;
        }
      } else {
        text += char;
        this.at += 1;
      }
    }
    flush();
    return out;
  }

  private argument(): MessageNode {
    const close = this.source.indexOf("}", this.at);
    const comma = this.source.indexOf(",", this.at);
    if (close === -1) throw new Error(`Unclosed "{" in message: ${this.source}`);
    if (comma === -1 || comma > close) {
      const name = this.source.slice(this.at + 1, close).trim();
      this.at = close + 1;
      return { kind: "value", name };
    }
    const name = this.source.slice(this.at + 1, comma).trim();
    this.at = comma + 1;
    const type = this.word();
    if (type === "number") {
      this.expect("}");
      return { kind: "value", name, format: "number" };
    }
    if (type !== "plural" && type !== "select") {
      throw new Error(`Unknown format "${type}" in message: ${this.source}`);
    }
    this.expect(",");
    const cases: Record<string, MessageNode[]> = {};
    for (;;) {
      this.space();
      if (this.source.charAt(this.at) === "}") break;
      const selector = this.word();
      this.space();
      this.expect("{");
      cases[selector] = this.nodes(type === "plural");
      this.expect("}");
    }
    this.at += 1;
    if (!cases.other) throw new Error(`Missing "other" case in message: ${this.source}`);
    return { kind: type, name, cases };
  }

  private space() {
    while (/\s/.test(this.source.charAt(this.at))) this.at += 1;
  }

  private word(): string {
    this.space();
    const start = this.at;
    while (this.at < this.source.length && !/[\s,{}]/.test(this.source.charAt(this.at))) {
      this.at += 1;
    }
    return this.source.slice(start, this.at);
  }

  private expect(char: string) {
    this.space();
    if (this.source.charAt(this.at) !== char) {
      throw new Error(`Expected "${char}" at ${this.at} in message: ${this.source}`);
    }
    this.at += 1;
  }
}

const parsed = new Map<string, MessageNode[]>();

/** The parsed message; a message that doesn't parse is shown as written. */
export function parseMessage(source: string): MessageNode[] {
  let nodes = parsed.get(source);
  if (!nodes) {
    try {
      nodes = new Parser(source).nodes(false);
    } catch {
      nodes = [source];
    }
    parsed.set(source, nodes);
  }
  return nodes;
}

/** Like `parseMessage`, but throws on a syntax error (the locale tests use it). */
export function parseMessageStrict(source: string): MessageNode[] {
  const parser = new Parser(source);
  const nodes = parser.nodes(false);
  if (!parser.finished) throw new Error(`Unmatched "}" in message: ${source}`);
  return nodes;
}

export type MessageValue = string | number | boolean | null | undefined;

const pluralRules = new Map<string, Intl.PluralRules>();
const numberFormats = new Map<string, Intl.NumberFormat>();

function pluralCategory(locale: string, value: number): string {
  let rules = pluralRules.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(locale);
    pluralRules.set(locale, rules);
  }
  return rules.select(value);
}

export function formatNumberIn(locale: string, value: number): string {
  let format = numberFormats.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(locale);
    numberFormats.set(locale, format);
  }
  return format.format(value);
}

/**
 * Renders parsed nodes. `value` turns a placeholder into an output piece and `tag` wraps a
 * tag's pieces, so the same walk makes plain strings (`formatMessage`) and elements (`Trans`).
 */
export function renderNodes<Piece>(
  nodes: MessageNode[],
  locale: string,
  values: Record<string, unknown>,
  render: {
    text: (text: string) => Piece;
    value: (name: string, value: unknown) => Piece;
    tag: (name: string, children: Piece[]) => Piece[];
  },
  pound?: number,
): Piece[] {
  const out: Piece[] = [];
  for (const node of nodes) {
    if (typeof node === "string") {
      out.push(render.text(node));
    } else if (node.kind === "pound") {
      out.push(render.text(pound === undefined ? "#" : formatNumberIn(locale, pound)));
    } else if (node.kind === "value") {
      const value = values[node.name];
      out.push(
        node.format === "number" && typeof value === "number"
          ? render.text(formatNumberIn(locale, value))
          : render.value(node.name, value),
      );
    } else if (node.kind === "tag") {
      out.push(...render.tag(node.name, renderNodes(node.children, locale, values, render, pound)));
    } else {
      const value = values[node.name];
      let chosen: MessageNode[] | undefined;
      if (node.kind === "plural") {
        const count = Number(value);
        chosen = node.cases[`=${count}`] ?? node.cases[pluralCategory(locale, count)];
        out.push(...renderNodes(chosen ?? node.cases.other ?? [], locale, values, render, count));
      } else {
        chosen = node.cases[String(value)];
        out.push(...renderNodes(chosen ?? node.cases.other ?? [], locale, values, render, pound));
      }
    }
  }
  return out;
}

/** A message as plain text: tags keep only their text. */
export function formatMessage(
  source: string,
  locale: string,
  values: Record<string, MessageValue> = {},
): string {
  if (!source.includes("{") && !source.includes("<") && !source.includes("'")) return source;
  return renderNodes<string>(parseMessage(source), locale, values, {
    text: (text) => text,
    value: (name, value) => (value === undefined || value === null ? `{${name}}` : String(value)),
    tag: (_name, children) => children,
  }).join("");
}

/** The placeholders and tags a message uses, for comparing a translation with its source. */
export function messageShape(source: string): { values: string[]; tags: string[] } {
  const values = new Set<string>();
  const tags = new Set<string>();
  const walk = (nodes: MessageNode[]) => {
    for (const node of nodes) {
      if (typeof node === "string" || node.kind === "pound") continue;
      if (node.kind === "tag") {
        tags.add(node.name);
        walk(node.children);
      } else {
        values.add(node.name);
        if (node.kind !== "value") for (const branch of Object.values(node.cases)) walk(branch);
      }
    }
  };
  walk(parseMessageStrict(source));
  return { values: [...values].sort(), tags: [...tags].sort() };
}
