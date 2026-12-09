/**
 * Field-level differences between two versions of an entry (API data, keyed by apiId): only the
 * fields whose value changed, each with a readable account of the change. The Studio's version
 * compare renders these; restoring picks fields from them.
 */

import { isDeepEqual } from "./diff";
import type { ApiData } from "./entryData";
import { isComponentValue } from "./entryData";
import type { FieldType } from "./fieldTypes";
import { isExternalReferenceValue } from "./remote";
import { parseRichText, type RichTextNode, richTextEmbeds, richTextToPlainText } from "./richText";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";
import { isMissingValue } from "./validateEntry";

/** One run of a word diff: text both sides share, or text only one side has. */
export interface TextSegment {
  op: "equal" | "insert" | "delete";
  text: string;
}

export type FieldChangeDetail =
  /** Plain text: a word diff from before to after. */
  | { kind: "text"; segments: TextSegment[] }
  /** Rich text: a word diff of its text, plus notes on blocks, embeds and formatting. */
  | { kind: "richText"; segments: TextSegment[]; notes: string[] }
  /** Lists, references and assets: the items each side has that the other doesn't. */
  | { kind: "items"; added: unknown[]; removed: unknown[]; reordered: boolean }
  /** Components: what changed inside, e.g. "SEO: Meta title changed". */
  | { kind: "component"; notes: string[] }
  /** Any other value: both sides, readable. */
  | { kind: "value"; before: string; after: string };

export interface FieldChange {
  fieldId: string;
  apiId: string;
  displayName: string;
  type: FieldType;
  localized: boolean;
  /** "added": empty before; "removed": empty after. */
  change: "added" | "removed" | "changed";
  before: unknown;
  after: unknown;
  detail: FieldChangeDetail;
}

/** Above this many token pairs, a text diff is "all of before replaced by all of after". */
const MAX_DIFF_CELLS = 4_000_000;

/** The changed fields of `model` from `before` to `after`, in the model's field order. */
export function diffEntryData(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  before: ApiData,
  after: ApiData,
): FieldChange[] {
  const changes: FieldChange[] = [];
  for (const field of model.fields) {
    const from = before[field.apiId];
    const to = after[field.apiId];
    const fromMissing = isMissingValue(from);
    const toMissing = isMissingValue(to);
    if ((fromMissing && toMissing) || isDeepEqual(from, to)) continue;
    changes.push({
      fieldId: field.id,
      apiId: field.apiId,
      displayName: field.displayName,
      type: field.type,
      localized: field.localized,
      change: fromMissing ? "added" : toMissing ? "removed" : "changed",
      before: fromMissing ? null : from,
      after: toMissing ? null : to,
      detail: detailOf(field, snapshot, fromMissing ? null : from, toMissing ? null : to),
    });
  }
  return changes;
}

const TEXT_TYPES: Partial<Record<FieldType, true>> = {
  string: true,
  text: true,
  markdown: true,
  slug: true,
  email: true,
  url: true,
};

function detailOf(
  field: FieldDef,
  snapshot: SchemaSnapshot,
  before: unknown,
  after: unknown,
): FieldChangeDetail {
  if (field.type === "component")
    return { kind: "component", notes: componentNotes(field, snapshot, before, after) };
  if (field.list || field.type === "reference" || field.type === "asset") {
    return itemsDiff(asItems(before), asItems(after));
  }
  if (field.type === "richText") return richTextDiff(before, after);
  if (
    TEXT_TYPES[field.type] &&
    (before === null || typeof before === "string") &&
    (after === null || typeof after === "string")
  ) {
    return { kind: "text", segments: diffWords(before ?? "", after ?? "") };
  }
  return {
    kind: "value",
    before: describeValue(field, snapshot, before),
    after: describeValue(field, snapshot, after),
  };
}

const asItems = (value: unknown): unknown[] =>
  value === null || value === undefined ? [] : Array.isArray(value) ? value : [value];

/** Items only one side has (counting duplicates), and whether the shared ones moved. */
function itemsDiff(
  before: unknown[],
  after: unknown[],
): Extract<FieldChangeDetail, { kind: "items" }> {
  // Which `after` items some `before` item matched, and their positions in `before` order.
  const matched: boolean[] = after.map(() => false);
  const removed: unknown[] = [];
  const order: number[] = [];
  for (const item of before) {
    const index = after.findIndex(
      (candidate, position) => !matched[position] && isDeepEqual(candidate, item),
    );
    if (index === -1) removed.push(item);
    else {
      matched[index] = true;
      order.push(index);
    }
  }
  const added = after.filter((_, position) => !matched[position]);
  const reordered = order.some(
    (index, position) => position > 0 && index < (order[position - 1] ?? 0),
  );
  return { kind: "items", added, removed, reordered };
}

/** A word diff: runs of whitespace and of other characters are the tokens. */
export function diffWords(before: string, after: string): TextSegment[] {
  const a = before.match(/\s+|[^\s]+/g) ?? [];
  const b = after.match(/\s+|[^\s]+/g) ?? [];
  // Shared head and tail never change, so they stay out of the quadratic part.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const segments: TextSegment[] = [];
  const push = (op: TextSegment["op"], text: string) => {
    if (!text) return;
    const last = segments.at(-1);
    if (last && last.op === op) last.text += text;
    else segments.push({ op, text });
  };
  push("equal", a.slice(0, start).join(""));
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  if (midA.length * midB.length > MAX_DIFF_CELLS) {
    push("delete", midA.join(""));
    push("insert", midB.join(""));
  } else {
    // Longest common subsequence table, filled from the end so the walk goes forward.
    const width = midB.length + 1;
    const table = new Uint32Array((midA.length + 1) * width);
    for (let i = midA.length - 1; i >= 0; i--) {
      for (let j = midB.length - 1; j >= 0; j--) {
        table[i * width + j] =
          midA[i] === midB[j]
            ? (table[(i + 1) * width + j + 1] ?? 0) + 1
            : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
      }
    }
    let i = 0;
    let j = 0;
    while (i < midA.length || j < midB.length) {
      if (i < midA.length && j < midB.length && midA[i] === midB[j]) {
        push("equal", midA[i] ?? "");
        i++;
        j++;
      } else if (
        j < midB.length &&
        // On a tie the deletion goes first, so a replaced word reads old → new.
        (i === midA.length || (table[i * width + j + 1] ?? 0) > (table[(i + 1) * width + j] ?? 0))
      ) {
        push("insert", midB[j] ?? "");
        j++;
      } else {
        push("delete", midA[i] ?? "");
        i++;
      }
    }
  }
  push("equal", a.slice(endA).join(""));
  return segments;
}

/** What rich text block types are called in notes, singular and plural. */
const BLOCK_NAMES: Record<string, [string, string]> = {
  paragraph: ["paragraph", "paragraphs"],
  heading: ["heading", "headings"],
  bulletList: ["bulleted list", "bulleted lists"],
  orderedList: ["numbered list", "numbered lists"],
  blockquote: ["quote", "quotes"],
  codeBlock: ["code block", "code blocks"],
  table: ["table", "tables"],
  horizontalRule: ["divider", "dividers"],
  embed: ["embedded entry", "embedded entries"],
};

const documentOf = (value: unknown): RichTextNode | null => {
  const parsed = parseRichText(value, { embeds: true });
  return "document" in parsed ? parsed.document : null;
};

function richTextDiff(before: unknown, after: unknown): FieldChangeDetail {
  const from = documentOf(before);
  const to = documentOf(after);
  const fromText = richTextToPlainText(from);
  const toText = richTextToPlainText(to);
  const notes: string[] = [];
  const counts = (document: RichTextNode | null) => {
    const found: Record<string, number> = {};
    const visit = (node: RichTextNode) => {
      if (BLOCK_NAMES[node.type]) found[node.type] = (found[node.type] ?? 0) + 1;
      for (const child of node.content ?? []) visit(child);
    };
    if (document) visit(document);
    return found;
  };
  const fromCounts = counts(from);
  const toCounts = counts(to);
  for (const [type, [one, many]] of Object.entries(BLOCK_NAMES)) {
    const difference = (toCounts[type] ?? 0) - (fromCounts[type] ?? 0);
    if (difference === 0) continue;
    const count = Math.abs(difference);
    notes.push(`${difference > 0 ? "Added" : "Removed"} ${count} ${count === 1 ? one : many}`);
  }
  // The same blocks and text but a different document: marks, links, levels or order.
  if (notes.length === 0 && fromText === toText) {
    const fromEmbeds = from ? richTextEmbeds(from) : [];
    const toEmbeds = to ? richTextEmbeds(to) : [];
    notes.push(
      isDeepEqual(fromEmbeds, toEmbeds) ? "Formatting changed" : "Embedded entries changed",
    );
  }
  return { kind: "richText", segments: diffWords(fromText, toText), notes };
}

function componentNotes(
  field: FieldDef,
  snapshot: SchemaSnapshot,
  before: unknown,
  after: unknown,
): string[] {
  const nameOf = (apiId: string) =>
    snapshot.models.find((model) => model.kind === "component" && model.apiId === apiId)
      ?.displayName ?? apiId;
  const labelOf = (item: unknown) => (isComponentValue(item) ? nameOf(item.component) : "Block");
  /** What changed inside one component value of the same type. */
  const inner = (from: unknown, to: unknown, prefix: string): string[] => {
    if (!isComponentValue(from) || !isComponentValue(to)) return [`${prefix} changed`];
    if (from.component !== to.component) {
      return [`${prefix}: ${nameOf(from.component)} replaced by ${nameOf(to.component)}`];
    }
    const component = snapshot.models.find((model) => model.apiId === to.component);
    if (!component) return [`${prefix} changed`];
    return diffEntryData(component, snapshot, from.data, to.data).map(
      (change) =>
        `${prefix}: ${change.displayName} ${change.change === "changed" ? "changed" : change.change === "added" ? "set" : "cleared"}`,
    );
  };

  if (!field.list) {
    if (before === null) return [`Added ${labelOf(after)}`];
    if (after === null) return [`Removed ${labelOf(before)}`];
    return inner(before, after, labelOf(before));
  }
  const from = asItems(before);
  const to = asItems(after);
  const sameShape =
    from.length === to.length &&
    from.every((item, index) => {
      const other = to[index];
      return (
        isComponentValue(item) && isComponentValue(other) && item.component === other.component
      );
    });
  if (sameShape) {
    return from.flatMap((item, index) =>
      isDeepEqual(item, to[index]) ? [] : inner(item, to[index], `${labelOf(item)} ${index + 1}`),
    );
  }
  const items = itemsDiff(from, to);
  return [
    ...items.added.map((item) => `Added ${labelOf(item)}`),
    ...items.removed.map((item) => `Removed ${labelOf(item)}`),
    ...(items.reordered ? ["Blocks reordered"] : []),
  ];
}

/** A value as one short line of text, e.g. for the before/after of a change. */
export function describeValue(field: FieldDef, snapshot: SchemaSnapshot, value: unknown): string {
  if (isMissingValue(value)) return "Empty";
  if (field.list && Array.isArray(value)) {
    return value.map((item) => describeValue({ ...field, list: false }, snapshot, item)).join(", ");
  }
  switch (field.type) {
    case "boolean":
      return value === true ? "Yes" : "No";
    case "enum": {
      const enumeration = snapshot.enumerations.find((e) => e.id === field.config?.enumerationId);
      return enumeration?.values.find((item) => item.apiId === value)?.displayName ?? String(value);
    }
    case "location":
      if (typeof value === "object" && value !== null && "lat" in value && "lng" in value) {
        return `${String(value.lat)}, ${String(value.lng)}`;
      }
      break;
    case "richText":
      return richTextToPlainText(documentOf(value)) || "Empty";
    case "component":
      return isComponentValue(value)
        ? (snapshot.models.find((model) => model.apiId === value.component)?.displayName ??
            value.component)
        : "Component";
    case "externalReference":
      if (isExternalReferenceValue(value)) return value.label ?? `${value.type} ${value.id}`;
      break;
  }
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  const json = JSON.stringify(value);
  return json.length > 200 ? `${json.slice(0, 199)}…` : json;
}
