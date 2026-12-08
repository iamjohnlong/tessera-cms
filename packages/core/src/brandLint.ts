import { type BrandKit, type ResolvedBrandKit, resolveBrandKit } from "./brandKit";
import { isComponentValue } from "./entryData";
import type { RichTextNode } from "./richText";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";

/**
 * The Brand Kit's linter: deterministic checks of text against an environment's brand kit, for
 * one locale. It finds banned and non-preferred terms (whole words, any capitalization unless the
 * term says otherwise), long sentences, headings not in sentence case, exclamation marks, the
 * Oxford comma (either way) and US/UK spelling. Each issue has the offsets of the text it flags
 * and, when there's an obvious fix, the replacement. Code (Markdown code, rich text code marks
 * and code blocks) is never checked.
 */

export type BrandRule =
  | "bannedTerm"
  | "preferredTerm"
  | "sentenceLength"
  | "headingCase"
  | "exclamation"
  | "oxfordComma"
  | "spelling";

export interface BrandIssue {
  rule: BrandRule;
  /** Banned terms are errors (they can block publishing); the rest are warnings. */
  severity: "error" | "warning";
  message: string;
  /** Where the flagged text is: offsets in the string, or in textblock `block` of rich text. */
  from: number;
  to: number;
  /** Rich text: the textblock (paragraph, heading, cell…) in document order, code blocks skipped. */
  block?: number;
  /** The flagged text. */
  text: string;
  /** What to put in its place, when there's an obvious fix. */
  suggestion?: string;
}

/** What applying a fix needs: the range, the text expected there and what replaces it. */
export type BrandFix = Pick<BrandIssue, "from" | "to" | "block" | "text" | "suggestion">;

/** An issue in an entry's field. */
export interface EntryBrandIssue extends BrandIssue {
  /** The value's apiId path: `title`, `tags[1]`, `seo.metaTitle`, `blocks[2].heading`. */
  path: string;
  /** The top-level field's apiId. */
  field: string;
  /** The field's type: string, text, markdown or richText. */
  fieldType: FieldDef["type"];
}

export interface BrandLintOptions {
  /** The whole text is a heading (a rich text heading). */
  heading?: boolean;
  /** Markdown: `#` lines are headings, and code is skipped. */
  markdown?: boolean;
}

export interface BrandLinter {
  /** Whether the kit checks nothing for this locale. */
  readonly empty: boolean;
  /** Banned terms only, for the publish check. */
  readonly bannedOnly: BrandLinter;
  text(text: string, options?: BrandLintOptions): BrandIssue[];
  richText(document: unknown): BrandIssue[];
}

/** US and UK spellings of words that differ, US first. */
const SPELLINGS: [string, string][] = [
  ["color", "colour"],
  ["colors", "colours"],
  ["colored", "coloured"],
  ["favorite", "favourite"],
  ["favorites", "favourites"],
  ["behavior", "behaviour"],
  ["behaviors", "behaviours"],
  ["honor", "honour"],
  ["labor", "labour"],
  ["neighbor", "neighbour"],
  ["flavor", "flavour"],
  ["humor", "humour"],
  ["center", "centre"],
  ["centers", "centres"],
  ["centered", "centred"],
  ["theater", "theatre"],
  ["fiber", "fibre"],
  ["organize", "organise"],
  ["organized", "organised"],
  ["organizes", "organises"],
  ["organizing", "organising"],
  ["organization", "organisation"],
  ["organizations", "organisations"],
  ["realize", "realise"],
  ["realized", "realised"],
  ["recognize", "recognise"],
  ["recognized", "recognised"],
  ["optimize", "optimise"],
  ["optimized", "optimised"],
  ["optimization", "optimisation"],
  ["customize", "customise"],
  ["customized", "customised"],
  ["customization", "customisation"],
  ["prioritize", "prioritise"],
  ["analyze", "analyse"],
  ["analyzed", "analysed"],
  ["catalog", "catalogue"],
  ["catalogs", "catalogues"],
  ["traveled", "travelled"],
  ["traveling", "travelling"],
  ["canceled", "cancelled"],
  ["canceling", "cancelling"],
  ["modeling", "modelling"],
  ["modeled", "modelled"],
  ["labeled", "labelled"],
  ["labeling", "labelling"],
  ["gray", "grey"],
  ["defense", "defence"],
  ["aluminum", "aluminium"],
  ["jewelry", "jewellery"],
  ["cozy", "cosy"],
];

const WORD = "[\\p{L}\\p{N}]";
const WORD_PATTERN = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

/** A pattern matching `term` as whole words, with any whitespace between its words. */
function termPattern(term: string, matchCase: boolean | undefined): RegExp | null {
  const words = term.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const body = words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
  return new RegExp(`(?<!${WORD})${body}(?!${WORD})`, matchCase ? "gu" : "giu");
}

/** `replacement` written the way `found` is: all capitals, or a capital first letter. */
function caseLike(found: string, replacement: string): string {
  if (found.length > 1 && found === found.toUpperCase() && found !== found.toLowerCase()) {
    return replacement.toUpperCase();
  }
  const first = found[0] ?? "";
  if (first !== first.toLowerCase() && replacement[0] === replacement[0]?.toLowerCase()) {
    return (replacement[0]?.toUpperCase() ?? "") + replacement.slice(1);
  }
  return replacement;
}

/** `text` with fenced and inline Markdown code blanked out, offsets unchanged. */
function maskMarkdownCode(text: string): string {
  const blank = (code: string) => code.replace(/[^\n]/g, " ");
  return text
    .replace(/^```[^\n]*\n[\s\S]*?(?:^```[^\n]*$|$(?![\s\S]))/gm, blank)
    .replace(/`[^`\n]+`/g, blank);
}

/** The spans of a text's sentences: split after . ! ? … and at line breaks. */
function sentences(text: string): { from: number; to: number }[] {
  const spans: { from: number; to: number }[] = [];
  let start = 0;
  const push = (end: number) => {
    const slice = text.slice(start, end);
    const lead = slice.length - slice.trimStart().length;
    const trimmed = slice.trim();
    if (trimmed) spans.push({ from: start + lead, to: start + lead + trimmed.length });
  };
  for (const match of text.matchAll(/[.!?…]+["'”’)\]]*(?=\s|$)|\n/g)) {
    const end = match.index + match[0].length;
    push(end);
    start = end;
  }
  push(text.length);
  return spans;
}

/** Creates the linter for `kit` as it applies to `locale`; compile once, lint often. */
export function createBrandLinter(kit: BrandKit, locale: string): BrandLinter {
  return compile(resolveBrandKit(kit, locale), false);
}

function compile(brand: ResolvedBrandKit, bannedOnly: boolean): BrandLinter {
  const banned = brand.bannedTerms.flatMap((term) => {
    const pattern = termPattern(term.term, term.matchCase);
    return pattern ? [{ term, pattern }] : [];
  });
  const preferred = bannedOnly
    ? []
    : brand.preferredTerms.flatMap((term) => {
        const pattern = term.use.trim() ? termPattern(term.avoid, term.matchCase) : null;
        return pattern ? [{ term, pattern }] : [];
      });
  const checks = brand.checks;
  const spelling =
    bannedOnly || checks.spelling === "off"
      ? null
      : Object.fromEntries(
          SPELLINGS.map(([us, uk]) => (checks.spelling === "us" ? [uk, us] : [us, uk])),
        );
  const spellingPattern = spelling
    ? new RegExp(`(?<!${WORD})(?:${Object.keys(spelling).join("|")})(?!${WORD})`, "giu")
    : null;
  // Words that keep their capitals in sentence-case headings.
  const properWords: Partial<Record<string, true>> = {};
  for (const name of [
    ...brand.properNouns,
    ...brand.preferredTerms.map((term) => term.use),
    ...brand.bannedTerms.map((term) => term.replacement ?? ""),
  ]) {
    for (const word of name.match(WORD_PATTERN) ?? []) {
      if (word !== word.toLowerCase()) properWords[word] = true;
    }
  }
  const maxWords = bannedOnly ? 0 : checks.maxSentenceWords;
  const headingCase = !bannedOnly && checks.sentenceCaseHeadings;
  const exclamations = !bannedOnly && checks.noExclamationMarks;
  const oxford = bannedOnly ? "off" : checks.oxfordComma;
  const empty =
    banned.length === 0 &&
    preferred.length === 0 &&
    !spellingPattern &&
    maxWords <= 0 &&
    !headingCase &&
    !exclamations &&
    oxford === "off";

  /** Checks one heading's text, at `offset` in the text linted. */
  const lintHeading = (text: string, offset: number, issues: BrandIssue[]) => {
    if (!headingCase) return;
    let first = true;
    let fixed = text;
    let flagged = false;
    for (const match of text.matchAll(WORD_PATTERN)) {
      const word = match[0];
      // After a colon a new sentence may start with a capital.
      const afterColon = /:\s*$/.test(text.slice(0, match.index));
      if (!first && !afterColon && /^\p{Lu}[\p{Ll}'’-]+$/u.test(word) && !properWords[word]) {
        flagged = true;
        fixed =
          fixed.slice(0, match.index) + word.charAt(0).toLowerCase() + fixed.slice(match.index + 1);
      }
      first = false;
    }
    if (!flagged) return;
    const lead = text.length - text.trimStart().length;
    const trimmed = text.trim();
    issues.push({
      rule: "headingCase",
      severity: "warning",
      message: "Write headings in sentence case: capitalize only the first word and names",
      from: offset + lead,
      to: offset + lead + trimmed.length,
      text: trimmed,
      suggestion: fixed.trim(),
    });
  };

  const text = (input: string, options: BrandLintOptions = {}): BrandIssue[] => {
    if (empty || !input.trim()) return [];
    const source = options.markdown ? maskMarkdownCode(input) : input;
    const issues: BrandIssue[] = [];
    for (const { term, pattern } of banned) {
      for (const match of source.matchAll(pattern)) {
        const replacement = term.replacement?.trim();
        issues.push({
          rule: "bannedTerm",
          severity: "error",
          message: `“${term.term}” is banned${term.reason ? `: ${term.reason}` : ""}${
            replacement ? `. Write “${replacement}” instead.` : ""
          }`,
          from: match.index,
          to: match.index + match[0].length,
          text: match[0],
          ...(replacement ? { suggestion: caseLike(match[0], replacement) } : {}),
        });
      }
    }
    for (const { term, pattern } of preferred) {
      for (const match of source.matchAll(pattern)) {
        issues.push({
          rule: "preferredTerm",
          severity: "warning",
          message: `Write “${term.use}”, not “${term.avoid}”`,
          from: match.index,
          to: match.index + match[0].length,
          text: match[0],
          suggestion: caseLike(match[0], term.use),
        });
      }
    }
    if (spelling && spellingPattern) {
      for (const match of source.matchAll(spellingPattern)) {
        const correct = spelling[match[0].toLowerCase()];
        if (!correct) continue;
        issues.push({
          rule: "spelling",
          severity: "warning",
          message: `Use ${checks.spelling === "us" ? "US" : "UK"} spelling: “${correct}”`,
          from: match.index,
          to: match.index + match[0].length,
          text: match[0],
          suggestion: caseLike(match[0], correct),
        });
      }
    }
    if (exclamations) {
      for (const match of source.matchAll(/!+(?![[=])/g)) {
        issues.push({
          rule: "exclamation",
          severity: "warning",
          message: "Avoid exclamation marks",
          from: match.index,
          to: match.index + match[0].length,
          text: match[0],
          suggestion: ".",
        });
      }
    }
    if (oxford === "always") {
      // "red, white and blue": a word, a comma, one word, then "and"/"or" with no comma.
      const missing = /([\p{L}\p{N}'’-]+), ([\p{L}\p{N}'’-]+) (?:and|or) (?=[\p{L}\p{N}])/gu;
      for (const match of source.matchAll(missing)) {
        const at = match.index + (match[1]?.length ?? 0) + 2 + (match[2]?.length ?? 0);
        issues.push({
          rule: "oxfordComma",
          severity: "warning",
          message: "Use a comma before the last item of a list (the Oxford comma)",
          from: at,
          to: at + 1,
          text: " ",
          suggestion: ", ",
        });
      }
    } else if (oxford === "never") {
      for (const match of source.matchAll(/[^,;:.!?\n]+, [^,;:.!?\n]+, (?:and|or) /gu)) {
        const at = match.index + match[0].lastIndexOf(", ");
        issues.push({
          rule: "oxfordComma",
          severity: "warning",
          message: "Leave out the comma before the last item of a list",
          from: at,
          to: at + 1,
          text: ",",
          suggestion: "",
        });
      }
    }
    if (maxWords > 0) {
      for (const span of sentences(source)) {
        const words = source.slice(span.from, span.to).match(WORD_PATTERN)?.length ?? 0;
        if (words <= maxWords) continue;
        issues.push({
          rule: "sentenceLength",
          severity: "warning",
          message: `This sentence has ${words} words; keep sentences to ${maxWords} or fewer`,
          from: span.from,
          to: span.to,
          text: input.slice(span.from, span.to),
        });
      }
    }
    if (options.heading) lintHeading(source, 0, issues);
    else if (options.markdown) {
      for (const match of source.matchAll(/^(#{1,6}[ \t]+)(.+)$/gm)) {
        lintHeading(match[2] ?? "", match.index + (match[1]?.length ?? 0), issues);
      }
    }
    return issues.sort((a, b) => a.from - b.from || a.to - b.to);
  };

  const richText = (document: unknown): BrandIssue[] => {
    if (empty) return [];
    return textblocks(document).flatMap((block, index) =>
      text(block.text, { heading: block.heading }).map((issue) => ({ ...issue, block: index })),
    );
  };

  return {
    empty,
    get bannedOnly() {
      return compile(brand, true);
    },
    text,
    richText,
  };
}

const isNode = (value: unknown): value is RichTextNode =>
  typeof value === "object" && value !== null && "type" in value && typeof value.type === "string";

interface Textblock {
  node: RichTextNode;
  /** The block's text as the editor counts it: inline leaves are one character each. */
  text: string;
  heading: boolean;
}

/**
 * A rich text document's textblocks (paragraphs, headings, and the paragraphs inside lists,
 * quotes and table cells) in document order, without code blocks. Text in code marks is blanked
 * out, a hard break is a line break and any other inline node one placeholder character, so
 * offsets match the editor's positions inside the block.
 */
function textblocks(document: unknown): Textblock[] {
  const blocks: Textblock[] = [];
  const visit = (node: RichTextNode) => {
    if (node.type === "codeBlock") return;
    const children = node.content ?? [];
    if (children.some((child) => child.type === "text" || child.type === "hardBreak")) {
      blocks.push({ node, text: blockText(node), heading: node.type === "heading" });
      return;
    }
    for (const child of children) if (isNode(child)) visit(child);
  };
  if (isNode(document)) visit(document);
  return blocks;
}

/** The text of one textblock, as `textblocks` describes it. */
export function blockText(block: RichTextNode): string {
  return (block.content ?? [])
    .map((child) => {
      if (child.type === "hardBreak") return "\n";
      if (child.type !== "text" || typeof child.text !== "string") return "\uFFFC";
      return child.marks?.some((mark) => mark.type === "code")
        ? child.text.replace(/./gsu, " ")
        : child.text;
    })
    .join("");
}

const TEXT_TYPES: Partial<Record<FieldDef["type"], true>> = {
  string: true,
  text: true,
  markdown: true,
  richText: true,
};

/** Components nested deeper than this aren't linted. */
const MAX_DEPTH = 16;

/** One text value an entry holds: a string or a rich text document, and where it is. */
export interface EntryText {
  /** The value's apiId path: `title`, `tags[1]`, `seo.metaTitle`, `blocks[2].heading`. */
  path: string;
  /** The top-level field's apiId. */
  field: string;
  fieldType: FieldDef["type"];
  /** The field's display name, with the component's for nested fields (`SEO › Meta title`). */
  label: string;
  value: unknown;
}

/**
 * The text values of an entry's text fields (string, text, Markdown, rich text, their lists,
 * and the text fields of components, recursively), in field order. `data` is keyed by apiId,
 * with components as `{ component: <apiId>, data }`, as the API and the Studio's form hold it.
 */
export function entryTexts(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  data: Record<string, unknown>,
): EntryText[] {
  const texts: EntryText[] = [];
  const visit = (
    fields: FieldDef[],
    values: Record<string, unknown>,
    prefix: string,
    top: string | null,
    label: string,
    depth: number,
  ) => {
    for (const field of fields) {
      const value = values[field.apiId];
      const path = `${prefix}${field.apiId}`;
      const items = field.list
        ? Array.isArray(value)
          ? value.map((item, index) => ({ item, path: `${path}[${index}]` }))
          : []
        : [{ item: value, path }];
      const name = `${label}${field.displayName}`;
      for (const { item, path: itemPath } of items) {
        if (field.type === "component") {
          if (depth >= MAX_DEPTH || !isComponentValue(item)) continue;
          const component = snapshot.models.find(
            (candidate) => candidate.kind === "component" && candidate.apiId === item.component,
          );
          if (component) {
            const inner = `${name} › `;
            visit(
              component.fields,
              item.data,
              `${itemPath}.`,
              top ?? field.apiId,
              inner,
              depth + 1,
            );
          }
        } else if (TEXT_TYPES[field.type] && item !== null && item !== undefined && item !== "") {
          texts.push({
            path: itemPath,
            field: top ?? field.apiId,
            fieldType: field.type,
            label: name,
            value: item,
          });
        }
      }
    }
  };
  visit(model.fields, data, "", null, "", 0);
  return texts;
}

/** Lints an entry's text values (see `entryTexts`). */
export function lintEntry(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  data: Record<string, unknown>,
  linter: BrandLinter,
): EntryBrandIssue[] {
  if (linter.empty) return [];
  return entryTexts(model, snapshot, data).flatMap(({ path, field, fieldType, value }) => {
    const found =
      fieldType === "richText"
        ? linter.richText(value)
        : typeof value === "string"
          ? linter.text(value, { markdown: fieldType === "markdown" })
          : [];
    return found.map((issue) => ({ ...issue, path, field, fieldType }));
  });
}

/**
 * A value's text as one string: the string itself, or rich text's textblocks one per line. What
 * "Check with AI" reviews; `findBrandText` finds its quotes again.
 */
export function plainBrandText(value: unknown): string {
  return typeof value === "string"
    ? value
    : textblocks(value)
        .map((block) => block.text)
        .join("\n");
}

/** Where `quote` is in a string or rich text value, as an issue's range; null when it isn't. */
export function findBrandText(
  value: unknown,
  quote: string,
): Pick<BrandIssue, "from" | "to" | "block" | "text"> | null {
  if (!quote) return null;
  if (typeof value === "string") {
    const from = value.indexOf(quote);
    return from < 0 ? null : { from, to: from + quote.length, text: quote };
  }
  for (const [block, { text }] of textblocks(value).entries()) {
    const from = text.indexOf(quote);
    if (from >= 0) return { block, from, to: from + quote.length, text: quote };
  }
  return null;
}

/**
 * `value` (a string or a rich text document) with `issue`'s suggestion applied; null when the
 * issue has no suggestion, the text has changed since it was found, or (in rich text) the text
 * spans differently formatted pieces.
 */
export function applyBrandFix(value: unknown, issue: BrandFix): unknown | null {
  if (issue.suggestion === undefined) return null;
  const suggestion = issue.suggestion;
  if (typeof value === "string") {
    if (issue.block !== undefined || value.slice(issue.from, issue.to) !== issue.text) return null;
    return value.slice(0, issue.from) + suggestion + value.slice(issue.to);
  }
  if (issue.block === undefined || !isNode(value)) return null;
  const target = textblocks(value)[issue.block];
  if (!target || target.text.slice(issue.from, issue.to) !== issue.text) return null;
  // The text node that holds the whole range.
  let offset = 0;
  let index = -1;
  for (const [position, child] of (target.node.content ?? []).entries()) {
    const size = child.type === "text" ? (child.text?.length ?? 0) : 1;
    if (child.type === "text" && offset <= issue.from && issue.to <= offset + size) {
      index = position;
      break;
    }
    offset += size;
  }
  if (index < 0) return null;
  const replaceIn = (node: RichTextNode): RichTextNode => {
    if (node === target.node) {
      const content = (node.content ?? []).flatMap((child, position) => {
        if (position !== index) return [child];
        const text = child.text ?? "";
        const next =
          text.slice(0, issue.from - offset) + suggestion + text.slice(issue.to - offset);
        return next ? [{ ...child, text: next }] : [];
      });
      return { ...node, content };
    }
    return node.content ? { ...node, content: node.content.map(replaceIn) } : node;
  };
  return replaceIn(value);
}

/**
 * Applies an entry issue's suggestion: the top-level field's apiId and its new value, with only
 * the path to the fixed text copied; null when it can't be applied (see `applyBrandFix`).
 */
export function applyEntryBrandFix(
  data: Record<string, unknown>,
  issue: BrandFix & { path: string },
): { apiId: string; value: unknown } | null {
  const steps = [...issue.path.matchAll(/([^.[\]]+)(?:\[(\d+)\])?/g)].map((match) => ({
    apiId: match[1] ?? "",
    index: match[2] === undefined ? undefined : Number(match[2]),
  }));
  const update = (
    values: Record<string, unknown>,
    depth: number,
  ): Record<string, unknown> | null => {
    const step = steps[depth];
    if (!step) return null;
    const current = values[step.apiId];
    const item =
      step.index === undefined ? current : Array.isArray(current) ? current[step.index] : undefined;
    let next: unknown;
    if (depth === steps.length - 1) {
      next = applyBrandFix(item, issue);
    } else {
      if (!isComponentValue(item)) return null;
      const data = update(item.data, depth + 1);
      next = data && { ...item, data };
    }
    if (next === null || next === undefined) return null;
    if (step.index === undefined) return { ...values, [step.apiId]: next };
    if (!Array.isArray(current)) return null;
    const list = [...current];
    list[step.index] = next;
    return { ...values, [step.apiId]: list };
  };
  const top = steps[0]?.apiId;
  const updated = update(data, 0);
  return top && updated ? { apiId: top, value: updated[top] } : null;
}
