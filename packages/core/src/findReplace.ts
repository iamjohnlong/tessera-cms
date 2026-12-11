import { isComponentValue } from "./entryData";
import type { FieldType } from "./fieldTypes";
import { COMPONENT_EMBED_TYPES, type RichTextNode } from "./richText";
import type { FieldDef, SchemaSnapshot } from "./schemaTypes";

/**
 * Find and replace in entry values: plain text or a regular expression, in text-like fields and
 * in the text fields of components (recursively). Rich text is searched per run of adjacent
 * text nodes, and replaced inside single text nodes only, so the document's structure and marks
 * stay as they are; a match that spans nodes (part bold, part not) is listed but never replaced.
 * Every match has an occurrence number (its order within the field's value) that selects it for
 * replacing, and a path to show where it is.
 */

/** The field types find and replace looks into. */
export const FIND_REPLACE_TYPES: readonly FieldType[] = [
  "string",
  "text",
  "markdown",
  "slug",
  "richText",
];

/** Whether find and replace looks into a field: a text-like field, or a component's text fields. */
export function canFindIn(field: FieldDef): boolean {
  return FIND_REPLACE_TYPES.includes(field.type) || field.type === "component";
}

/** The longest pattern accepted. */
export const MAX_PATTERN_LENGTH = 200;
/** Characters of context shown on each side of a match. */
export const MATCH_CONTEXT = 40;
/** Values longer than this are skipped, so one huge value can't stall a search. */
export const MAX_VALUE_LENGTH = 200_000;
/** Regular expression flags a search may use; `g` is always on. */
export const FIND_FLAGS = ["i", "m", "s", "u"] as const;

export interface FindQuery {
  find: string;
  replace: string;
  /** Whether `find` is a regular expression; `replace` may then use `$1`, `$<name>` and `$&`. */
  regex: boolean;
  /** Any of `FIND_FLAGS`; plain text uses only `i`. */
  flags: string;
}

/** A compiled query. */
export interface Matcher {
  pattern: RegExp;
  replace: string;
  regex: boolean;
}

/** A query that can't run: the message says why. */
export class FindQueryError extends Error {}

export interface FindMatch {
  /** The match's place among the value's matches, in document order. */
  occurrence: number;
  /** Where in the value, by apiId: `title`, `tags[1]`, `seo.metaTitle`, `blocks[2].heading`. */
  path: string;
  text: string;
  replacement: string;
  /** Up to MATCH_CONTEXT characters before and after the match, in the same text. */
  before: string;
  after: string;
  /** In rich text, the match spans several text nodes (e.g. part of it is bold): not replaced. */
  crossesNodes?: true;
}

/** What identifies a match when replacing: it's replaced only if it's still there unchanged. */
export type MatchRef = Pick<FindMatch, "occurrence" | "text" | "before" | "after">;

/**
 * A quantified group that itself contains an unbounded quantifier, like `(a+)+` or `(\w*)*`:
 * the shape that backtracks exponentially on text that almost matches.
 */
function hasNestedQuantifier(source: string): boolean {
  const groups: boolean[] = [];
  let inClass = false;
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (char === "\\") {
      index++;
      continue;
    }
    if (inClass) {
      if (char === "]") inClass = false;
      continue;
    }
    if (char === "[") inClass = true;
    else if (char === "(") groups.push(false);
    else if (char === ")") {
      const quantifiedInside = groups.pop() ?? false;
      const next = source[index + 1];
      const quantified = next === "*" || next === "+" || next === "{";
      if (quantifiedInside && quantified) return true;
      if (quantifiedInside && groups.length > 0) groups[groups.length - 1] = true;
    } else if ((char === "*" || char === "+" || char === "{") && groups.length > 0) {
      groups[groups.length - 1] = true;
    }
  }
  return false;
}

/** Compiles a query, refusing patterns that are empty, too long, invalid or risky. */
export function createMatcher(query: FindQuery): Matcher {
  if (query.find.length === 0) throw new FindQueryError("Enter something to find");
  if (query.find.length > MAX_PATTERN_LENGTH) {
    throw new FindQueryError(`Search for at most ${MAX_PATTERN_LENGTH} characters`);
  }
  const flags = [...new Set(query.flags)];
  const unknown = flags.find((flag) => !FIND_FLAGS.some((allowed) => allowed === flag));
  if (unknown) throw new FindQueryError(`Unknown flag "${unknown}"`);
  if (!query.regex) {
    const escaped = query.find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return {
      pattern: new RegExp(escaped, flags.includes("i") ? "gi" : "g"),
      replace: query.replace,
      regex: false,
    };
  }
  if (/\\[1-9]|\\k</.test(query.find)) {
    throw new FindQueryError("Backreferences aren't supported in searches");
  }
  if (hasNestedQuantifier(query.find)) {
    throw new FindQueryError(
      "Nested repetition like (a+)+ can take forever to run; simplify the pattern",
    );
  }
  let pattern: RegExp;
  try {
    pattern = new RegExp(query.find, `g${flags.join("")}`);
  } catch (error) {
    // Engines already start the message with "Invalid regular expression: ".
    const detail = error instanceof Error ? error.message : String(error);
    throw new FindQueryError(
      `Invalid regular expression: ${detail.replace(/^Invalid regular expression: /, "")}`,
    );
  }
  if (new RegExp(pattern.source, pattern.flags.replace("g", "")).test("")) {
    throw new FindQueryError("The pattern matches empty text; make it match at least a character");
  }
  return { pattern, replace: query.replace, regex: true };
}

/** `template` with `$$`, `$&`, `` $` ``, `$'`, `$1`…`$99` and `$<name>` filled in, as String.replace does. */
function expandReplacement(template: string, match: RegExpExecArray, input: string): string {
  return template.replace(
    /\$(\$|&|`|'|\d{1,2}|<([^>]*)>)/g,
    (token, key: string, name: string | undefined) => {
      if (key === "$") return "$";
      if (key === "&") return match[0];
      if (key === "`") return input.slice(0, match.index);
      if (key === "'") return input.slice(match.index + match[0].length);
      if (name !== undefined) return match.groups ? (match.groups[name] ?? "") : token;
      const index = Number(key);
      if (index >= 1 && index < match.length) return match[index] ?? "";
      const single = Number(key[0]);
      if (key.length === 2 && single >= 1 && single < match.length) {
        return (match[single] ?? "") + key[1];
      }
      return token;
    },
  );
}

interface TextMatch {
  start: number;
  end: number;
  text: string;
  replacement: string;
}

function matchText(text: string, matcher: Matcher): TextMatch[] {
  if (text.length > MAX_VALUE_LENGTH) return [];
  const pattern = new RegExp(matcher.pattern.source, matcher.pattern.flags);
  const matches: TextMatch[] = [];
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    if (match[0] === "") {
      pattern.lastIndex++;
      continue;
    }
    matches.push({
      start: match.index,
      end: match.index + match[0].length,
      text: match[0],
      replacement: matcher.regex
        ? expandReplacement(matcher.replace, match, text)
        : matcher.replace,
    });
  }
  return matches;
}

/** A run of adjacent text nodes in one parent, with each node's offset in the run's text. */
interface TextRun {
  text: string;
  nodes: { node: RichTextNode; start: number }[];
}

/** The rich text document's runs of text, in document order. */
function textRuns(document: RichTextNode): TextRun[] {
  const runs: TextRun[] = [];
  const visit = (node: RichTextNode) => {
    let run: TextRun | null = null;
    for (const child of node.content ?? []) {
      if (child.type === "text" && typeof child.text === "string") {
        run ??= { text: "", nodes: [] };
        run.nodes.push({ node: child, start: run.text.length });
        run.text += child.text;
        continue;
      }
      if (run) runs.push(run);
      run = null;
      visit(child);
    }
    if (run) runs.push(run);
  };
  visit(document);
  return runs;
}

const isRichText = (value: unknown): value is RichTextNode =>
  typeof value === "object" && value !== null && "type" in value && value.type === "doc";

/** Components nested deeper than this aren't searched. */
const MAX_DEPTH = 16;

/** A place that holds a value, read and written in place. */
interface Holder {
  get: () => unknown;
  set: (value: unknown) => void;
}

/** One text a field's value holds: a string or a rich text document, and where it is. */
interface Slot extends Holder {
  path: string;
  type: FieldType;
}

/**
 * The texts in a field's value, in document order: its text, each list item's, and inside
 * components (single, lists and modular blocks) their text fields', recursively. Slugs inside
 * components are left out; a top-level slug only counts when it's the field searched.
 */
function slotsOf(
  field: FieldDef,
  holder: Holder,
  path: string,
  snapshot: SchemaSnapshot,
  depth: number,
  out: Slot[],
): void {
  const value = holder.get();
  const items: (Holder & { path: string })[] = !field.list
    ? [{ path, ...holder }]
    : Array.isArray(value)
      ? value.map((_, index) => ({
          path: `${path}[${index}]`,
          get: () => value[index],
          set: (next: unknown) => {
            value[index] = next;
          },
        }))
      : [];
  for (const item of items) {
    if (field.type !== "component") {
      if (FIND_REPLACE_TYPES.includes(field.type)) out.push({ ...item, type: field.type });
      // Rich text: the text fields of its embedded component items too (docs/RICH-TEXT.md).
      const document = field.type === "richText" ? item.get() : undefined;
      if (depth < MAX_DEPTH && isRichText(document)) {
        embeddedItems(document).forEach((embedded, index) => {
          componentSlots(embedded, `${item.path}.components[${index}]`, snapshot, depth, out);
        });
      }
      continue;
    }
    const component = item.get();
    if (depth >= MAX_DEPTH || !isComponentValue(component)) continue;
    componentSlots(component, item.path, snapshot, depth, out);
  }
}

/** The slots of a component item's text fields (stored data, changed in place). */
function componentSlots(
  component: { component: string; data: Record<string, unknown> },
  path: string,
  snapshot: SchemaSnapshot,
  depth: number,
  out: Slot[],
): void {
  const model = snapshot.models.find((candidate) => candidate.id === component.component);
  for (const inner of model?.fields ?? []) {
    if (inner.type === "slug" || !canFindIn(inner)) continue;
    const data = component.data;
    slotsOf(
      inner,
      {
        get: () => data[inner.id],
        set: (next) => {
          data[inner.id] = next;
        },
      },
      `${path}.${inner.apiId}`,
      snapshot,
      depth + 1,
      out,
    );
  }
}

/** The component items a rich text document embeds, as the document's own objects. */
function embeddedItems(
  document: RichTextNode,
): { component: string; data: Record<string, unknown> }[] {
  const items: { component: string; data: Record<string, unknown> }[] = [];
  const visit = (node: RichTextNode) => {
    const attrs = node.attrs;
    if (COMPONENT_EMBED_TYPES[node.type] && attrs && isComponentValue(attrs)) items.push(attrs);
    for (const child of node.content ?? []) visit(child);
  };
  visit(document);
  return items;
}

interface Located extends FindMatch {
  /**
   * Where to replace it: its text, and the offsets within the rich text node holding it or
   * within the string; null when it can't be replaced.
   */
  target: { slot: Slot; node?: RichTextNode; start: number; end: number } | null;
}

/** Every match in the value `root` holds, each with where it is, in occurrence order. */
function locate(
  field: FieldDef,
  root: Holder,
  matcher: Matcher,
  snapshot: SchemaSnapshot,
  limit: number,
): { found: Located[]; slots: Slot[] } {
  const found: Located[] = [];
  const slots: Slot[] = [];
  if (!canFindIn(field)) return { found, slots };
  slotsOf(field, root, field.apiId, snapshot, 0, slots);
  const context = (text: string, match: TextMatch) => ({
    before: text.slice(Math.max(0, match.start - MATCH_CONTEXT), match.start),
    after: text.slice(match.end, match.end + MATCH_CONTEXT),
  });
  for (const slot of slots) {
    const value = slot.get();
    if (slot.type === "richText") {
      if (!isRichText(value)) continue;
      for (const run of textRuns(value)) {
        for (const match of matchText(run.text, matcher)) {
          if (found.length >= limit) return { found, slots };
          const holder = run.nodes.findLast((candidate) => candidate.start <= match.start);
          const inside =
            holder !== undefined && match.end <= holder.start + (holder.node.text?.length ?? 0);
          found.push({
            occurrence: found.length,
            path: slot.path,
            text: match.text,
            replacement: match.replacement,
            ...context(run.text, match),
            ...(inside ? {} : { crossesNodes: true as const }),
            target:
              inside && holder
                ? {
                    slot,
                    node: holder.node,
                    start: match.start - holder.start,
                    end: match.end - holder.start,
                  }
                : null,
          });
        }
      }
    } else if (typeof value === "string") {
      for (const match of matchText(value, matcher)) {
        if (found.length >= limit) return { found, slots };
        found.push({
          occurrence: found.length,
          path: slot.path,
          text: match.text,
          replacement: match.replacement,
          ...context(value, match),
          target: { slot, start: match.start, end: match.end },
        });
      }
    }
  }
  return { found, slots };
}

/** The matches in a field's value (at most `limit`), in document order. */
export function findInValue(
  field: FieldDef,
  value: unknown,
  matcher: Matcher,
  options: { snapshot: SchemaSnapshot; limit?: number },
): FindMatch[] {
  const root = { get: () => value, set: () => {} };
  const { found } = locate(
    field,
    root,
    matcher,
    options.snapshot,
    options.limit ?? Number.POSITIVE_INFINITY,
  );
  return found.map(({ target: _, ...match }) => match);
}

/** Drops text nodes left empty by a replacement; ProseMirror has no empty text nodes. */
function dropEmptyText(node: RichTextNode): void {
  if (!node.content) return;
  node.content = node.content.filter((child) => !(child.type === "text" && child.text === ""));
  for (const child of node.content) dropEmptyText(child);
}

/**
 * The value with the `selected` matches replaced. A selected match is replaced only if it's
 * still in the value unchanged (same occurrence, text and context) and inside one text node;
 * the others count as skipped. Rich text keeps its nodes and marks, and components their
 * shape: only text changes.
 */
export function replaceInValue(
  field: FieldDef,
  value: unknown,
  matcher: Matcher,
  selected: readonly MatchRef[],
  snapshot: SchemaSnapshot,
): { value: unknown; replaced: number; skipped: number } {
  let copy: unknown = value === undefined ? undefined : structuredClone(value);
  const root = {
    get: () => copy,
    set: (next: unknown) => {
      copy = next;
    },
  };
  const { found, slots } = locate(field, root, matcher, snapshot, Number.POSITIVE_INFINITY);
  const chosen = found.filter((match) => {
    const ref = selected.find((candidate) => candidate.occurrence === match.occurrence);
    return (
      ref !== undefined &&
      match.text === ref.text &&
      match.before === ref.before &&
      match.after === ref.after &&
      match.target !== null
    );
  });
  const skipped = selected.length - chosen.length;
  if (chosen.length === 0) return { value, replaced: 0, skipped };

  // From the last match back, so earlier offsets in the same text stay valid.
  for (const { target, replacement } of [...chosen].reverse()) {
    if (!target) continue;
    const { slot, node, start, end } = target;
    if (node) {
      const text = node.text ?? "";
      node.text = text.slice(0, start) + replacement + text.slice(end);
      continue;
    }
    const text = String(slot.get());
    slot.set(text.slice(0, start) + replacement + text.slice(end));
  }
  for (const slot of slots) {
    const document = slot.get();
    if (slot.type === "richText" && isRichText(document)) dropEmptyText(document);
  }
  return { value: copy, replaced: chosen.length, skipped };
}
