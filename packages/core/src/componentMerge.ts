import { isDeepEqual } from "./diff";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";

/**
 * Three-way merging of component field values (docs/COLLABORATION.md, "Blocks"), so two people
 * saving the same block field at nearly the same moment both keep their edits. A save sends,
 * with each component field, the value its editor last saw from the server (`base`). The
 * server takes the saver's changes (`base` → `mine`) and applies them onto what it holds now
 * (`theirs`), at the level of items (by id) and their inner fields:
 * - items added on either side are kept; an item removed on one side is removed, unless the
 *   other side changed it: then the saver's side wins (the last save wins) and it's a conflict;
 * - inner values changed on one side take that side's value; changed differently on both, the
 *   saver's value wins and it's a conflict; nested component fields merge the same way;
 * - an item whose component changed: the side that changed it wins, whole;
 * - order: the items the saver moved (those outside the longest common subsequence of the
 *   base order and theirs), and the items they added, are placed right after the item before
 *   them in the saver's list; every other item keeps its place in `theirs`. So a reorder on
 *   one side and edits or a different reorder on the other both apply. An item both sides
 *   moved goes where the saver put it (a conflict on the list).
 *
 * Values are API data (`{ id, component, data }`, component by apiId; stored data, by model id,
 * works too). Items need ids: `mine` may have new items without one (added), but when `base`
 * or `theirs` has one the merge can't follow items and `mine` replaces the value.
 */

interface Item {
  id?: unknown;
  component: string;
  data: Record<string, unknown>;
}

export interface ComponentMerge {
  value: unknown;
  /**
   * Where both sides changed the same thing and the saver's change won, as paths naming items
   * by id: `blocks` (the list's order, or a single block replaced on both sides),
   * `blocks[id=cmp_x]` (an item removed on one side and changed on the other, or its
   * component changed), `blocks[id=cmp_x].heading` (an inner value).
   */
  conflicts: string[];
}

const isItem = (value: unknown): value is Item =>
  typeof value === "object" &&
  value !== null &&
  "component" in value &&
  typeof value.component === "string" &&
  "data" in value &&
  typeof value.data === "object" &&
  value.data !== null;

const itemsOf = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : value === null || value === undefined ? [] : [value];

/** Whether every item has an id: only then can items be followed across versions. */
const keyed = (items: unknown[]): items is (Item & { id: string })[] =>
  items.every((item) => isItem(item) && typeof item.id === "string");

/** Item ids of `to` in a longest common subsequence with `from`: the ones that didn't move. */
function unmoved(from: string[], to: string[]): Set<string> {
  const lengths = Array.from({ length: from.length + 1 }, () =>
    new Array<number>(to.length + 1).fill(0),
  );
  for (let i = from.length - 1; i >= 0; i--) {
    for (let j = to.length - 1; j >= 0; j--) {
      const row = lengths[i] as number[];
      row[j] =
        from[i] === to[j]
          ? (lengths[i + 1]?.[j + 1] ?? 0) + 1
          : Math.max(lengths[i + 1]?.[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  const kept = new Set<string>();
  let i = 0;
  let j = 0;
  while (i < from.length && j < to.length) {
    if (from[i] === to[j]) {
      kept.add(to[j] as string);
      i++;
      j++;
    } else if ((lengths[i + 1]?.[j] ?? 0) >= (lengths[i]?.[j + 1] ?? 0)) {
      i++;
    } else {
      j++;
    }
  }
  return kept;
}

/**
 * Merges one value three ways: a component field's when `list` is given (whether it's a
 * list), else a scalar.
 */
function mergeValue(
  snapshot: SchemaSnapshot,
  list: boolean | undefined,
  path: string,
  sides: { base: unknown; mine: unknown; theirs: unknown },
  conflicts: string[],
): unknown {
  const { base, mine, theirs } = sides;
  if (isDeepEqual(mine, base)) return theirs;
  if (isDeepEqual(theirs, base) || isDeepEqual(mine, theirs)) return mine;
  if (list !== undefined) return mergeList(snapshot, list, path, sides, conflicts);
  conflicts.push(path);
  return mine;
}

/** Merges an item both sides have (and `base` too, unless both added it). */
function mergeItem(
  snapshot: SchemaSnapshot,
  path: string,
  base: Item | undefined,
  mine: Item,
  theirs: Item,
  conflicts: string[],
): Item {
  if (mine.component !== theirs.component) {
    if (!base || mine.component !== base.component) {
      if (!base || !isDeepEqual(theirs, base)) conflicts.push(path);
      return mine;
    }
    if (!isDeepEqual(mine.data, base.data)) conflicts.push(path);
    return theirs;
  }
  const component = snapshot.models.find(
    (model) =>
      model.kind === "component" && (model.apiId === mine.component || model.id === mine.component),
  );
  const data: Record<string, unknown> = {};
  const keys = new Set([
    ...Object.keys(theirs.data),
    ...Object.keys(mine.data),
    ...Object.keys(base?.data ?? {}),
  ]);
  for (const key of keys) {
    const inner = component?.fields.find((field) => field.apiId === key || field.id === key);
    const value = mergeValue(
      snapshot,
      inner?.type === "component" ? inner.list : undefined,
      `${path}.${key}`,
      { base: base?.data[key], mine: mine.data[key], theirs: theirs.data[key] },
      conflicts,
    );
    if (value !== undefined) data[key] = value;
  }
  return { ...theirs, data };
}

function mergeList(
  snapshot: SchemaSnapshot,
  list: boolean,
  path: string,
  sides: { base: unknown; mine: unknown; theirs: unknown },
  conflicts: string[],
): unknown {
  const base = itemsOf(sides.base);
  const theirs = itemsOf(sides.theirs);
  if (!keyed(base) || !keyed(theirs)) return sides.mine;
  // Items of mine without an id are new: they get keys no id can have.
  const mine = itemsOf(sides.mine).map((item, index) => ({
    key: isItem(item) && typeof item.id === "string" ? item.id : `\u0000${index}`,
    item,
  }));
  const baseById = new Map(base.map((item) => [item.id, item]));
  const mineById = new Map(mine.map(({ key, item }) => [key, item]));
  const theirsById = new Map(theirs.map((item) => [item.id, item]));
  const itemPath = (id: string) => `${path}[id=${id}]`;

  const result = new Map<string, unknown>();
  for (const item of theirs) {
    const before = baseById.get(item.id);
    const own = mineById.get(item.id);
    if (own !== undefined) {
      result.set(
        item.id,
        isItem(own) ? mergeItem(snapshot, itemPath(item.id), before, own, item, conflicts) : own,
      );
    } else if (!before) {
      result.set(item.id, item);
    } else if (!isDeepEqual(item, before)) {
      // Removed here, changed there: the removal is the last save.
      conflicts.push(itemPath(item.id));
    }
  }
  for (const { key, item } of mine) {
    if (theirsById.has(key)) continue;
    const before = baseById.get(key);
    if (!before) {
      result.set(key, item);
    } else if (!isDeepEqual(item, before)) {
      // Removed there, changed here: kept, as this is the last save.
      result.set(key, item);
      conflicts.push(itemPath(key));
    }
  }

  // Order: theirs, with the items mine moved or added placed after their predecessor in mine.
  const baseOrder = base.map((item) => item.id);
  const mineOrder = mine.map(({ key }) => key);
  const theirsOrder = theirs.map((item) => item.id);
  const inBase = (id: string) => baseById.has(id);
  const mineStayed = unmoved(
    baseOrder.filter((id) => mineById.has(id)),
    mineOrder.filter(inBase),
  );
  const theirsStayed = unmoved(
    baseOrder.filter((id) => theirsById.has(id)),
    theirsOrder.filter(inBase),
  );
  const placed = (id: string) => mineById.has(id) && (!theirsById.has(id) || !mineStayed.has(id));
  const order = theirsOrder.filter((id) => result.has(id) && !placed(id));
  let previous: string | undefined;
  for (const id of mineOrder) {
    if (!result.has(id)) continue;
    if (placed(id)) order.splice(previous === undefined ? 0 : order.indexOf(previous) + 1, 0, id);
    previous = id;
  }
  const bothMoved = mineOrder.some(
    (id) => inBase(id) && theirsById.has(id) && !mineStayed.has(id) && !theirsStayed.has(id),
  );
  const shared = (id: string) => mineById.has(id) && theirsById.has(id);
  if (bothMoved && !isDeepEqual(mineOrder.filter(shared), theirsOrder.filter(shared))) {
    conflicts.push(path);
  }

  const merged = order.map((id) => result.get(id));
  if (list) return merged;
  if (merged.length > 1) {
    // A single block replaced on both sides: the saver's.
    conflicts.push(path);
    return merged.find((item) => mine.some((own) => own.item === item)) ?? merged[0];
  }
  return merged[0] ?? null;
}

/** Merges one component field's value three ways (see the top of this file). */
export function mergeComponentValue(args: {
  snapshot: SchemaSnapshot;
  field: Pick<FieldDef, "apiId" | "list">;
  base: unknown;
  mine: unknown;
  theirs: unknown;
}): ComponentMerge {
  const conflicts: string[] = [];
  const { base, mine, theirs } = args;
  const value = mergeValue(
    args.snapshot,
    args.field.list,
    args.field.apiId,
    { base, mine, theirs },
    conflicts,
  );
  return { value, conflicts };
}

/**
 * A draft save's data (API data by apiId) with each component field that has a base in
 * `bases` merged three ways onto `current` (the locale's own view of the stored draft). Fields
 * without a base, and other fields, are left as sent: they replace what's stored.
 */
export function mergeComponentEdits(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  args: {
    data: Record<string, unknown>;
    bases: Record<string, unknown>;
    current: Record<string, unknown>;
  },
): { data: Record<string, unknown>; conflicts: string[] } {
  const data = { ...args.data };
  const conflicts: string[] = [];
  for (const field of model.fields) {
    if (field.type !== "component" || !(field.apiId in data) || !(field.apiId in args.bases)) {
      continue;
    }
    const merge = mergeComponentValue({
      snapshot,
      field,
      base: args.bases[field.apiId],
      mine: data[field.apiId],
      theirs: args.current[field.apiId],
    });
    data[field.apiId] = merge.value;
    conflicts.push(...merge.conflicts);
  }
  return { data, conflicts };
}
