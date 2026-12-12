import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera-cms/convex-solid";
import {
  type FieldDef,
  fieldPatch,
  isDeepEqual,
  type ModelDef,
  mergeRemoteFields,
  type SchemaSnapshot,
} from "@tessera-cms/core";
import { Icon } from "@tessera-cms/ui";
import { createContext, createEffect, createMemo, createSignal, Show, snapshot } from "solid-js";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import type { EntryView } from "./EntryEditor";
import { componentByApiId, type FormValues, toData, toFormValue, toFormValues } from "./formValues";

/**
 * Live editing of one entry by several people (docs/COLLABORATION.md). Structured fields save
 * as field-level patches and take in others' changes to fields this person isn't in; rich text
 * fields are co-edited through a sync document (components/richtext/coEditing.ts) and leave
 * the form's patches alone. Blocks merge finer: each block's fields by item id, and the list of
 * blocks itself, so two people editing different fields of the same block both keep theirs
 * (rich text inside blocks isn't co-edited: the last save of it wins). The same holds for two
 * saves at nearly the same moment: a save sends what it last saw of each block field (`bases`)
 * and the server merges it three ways (core componentMerge.ts).
 */

/**
 * Entry data (API data) as merge units: a field outside blocks is one unit (its apiId); a
 * component field is its list of blocks (`blocks`: ids and components) plus one unit per field
 * of each block, `blocks~<itemId>.<fieldApiId>`, nested block lists alike. Item ids are unique
 * in an entry, so a unit names the same value however the blocks move.
 */
function mergeUnits(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  data: Record<string, unknown>,
): Record<string, unknown> {
  const units: Record<string, unknown> = {};
  const addBlocks = (top: string, key: string, field: FieldDef, value: unknown) => {
    const items = (Array.isArray(value) ? value : value === null ? [] : [value]).filter(
      (item): item is { id: string; component: string; data: Record<string, unknown> } =>
        typeof item === "object" &&
        item !== null &&
        "id" in item &&
        typeof item.id === "string" &&
        "component" in item &&
        typeof item.component === "string" &&
        "data" in item &&
        typeof item.data === "object" &&
        item.data !== null,
    );
    const outline = items.map((item) => {
      const component = componentByApiId(snapshot, item.component);
      // A block of a component that's gone keeps its data in the outline.
      return component
        ? { id: item.id, component: item.component }
        : { id: item.id, component: item.component, data: item.data };
    });
    units[key] = field.list ? outline : (outline[0] ?? null);
    for (const item of items) {
      for (const inner of componentByApiId(snapshot, item.component)?.fields ?? []) {
        if (!(inner.apiId in item.data)) continue;
        const innerKey = `${top}~${item.id}.${inner.apiId}`;
        if (inner.type === "component") addBlocks(top, innerKey, inner, item.data[inner.apiId]);
        else units[innerKey] = item.data[inner.apiId];
      }
    }
  };
  for (const field of model.fields) {
    if (!(field.apiId in data)) continue;
    if (field.type === "component") addBlocks(field.apiId, field.apiId, field, data[field.apiId]);
    else units[field.apiId] = data[field.apiId];
  }
  return units;
}

/** A field's value (API data) from merge units: the inverse of `mergeUnits`. */
function fromUnits(
  snapshot: SchemaSnapshot,
  field: FieldDef,
  units: Record<string, unknown>,
): unknown {
  if (field.type !== "component") return units[field.apiId];
  const build = (key: string, blocks: FieldDef): unknown => {
    const outline = units[key];
    const items = (Array.isArray(outline) ? outline : outline ? [outline] : []).map(
      (item: { id: string; component: string; data?: Record<string, unknown> }) => {
        const component = componentByApiId(snapshot, item.component);
        if (!component) return { ...item, data: item.data ?? {} };
        const data: Record<string, unknown> = {};
        for (const inner of component.fields) {
          const innerKey = `${field.apiId}~${item.id}.${inner.apiId}`;
          if (!(innerKey in units)) continue;
          data[inner.apiId] = inner.type === "component" ? build(innerKey, inner) : units[innerKey];
        }
        return { id: item.id, component: item.component, data };
      },
    );
    return blocks.list ? items : (items[0] ?? null);
  };
  return build(field.apiId, field);
}

/** The field a merge unit belongs to: `blocks~cmp_x.heading` → `blocks`. */
const unitField = (key: string) => key.split("~")[0] ?? key;

/**
 * The merge unit of a path in `data` (API data): `blocks[2].heading` → `blocks~<id of the
 * third block>.heading`; a path that doesn't reach a block field is its field's apiId.
 */
function unitAt(data: Record<string, unknown>, path: string): string {
  const [top = path, ...steps] = [...path.matchAll(/[A-Za-z][A-Za-z0-9_]*|\[(\d+)\]/g)].map(
    (match) => match[1] ?? match[0],
  );
  let unit = top;
  let value: unknown = data[top];
  for (const step of steps) {
    if (/^\d+$/.test(step)) {
      value = Array.isArray(value) ? value[Number(step)] : undefined;
      continue;
    }
    if (typeof value !== "object" || value === null || !("id" in value) || !("data" in value)) {
      return unit;
    }
    const { id, data: inner } = value;
    if (typeof id !== "string" || typeof inner !== "object" || inner === null) return unit;
    unit = `${top}~${id}.${step}`;
    const fields: Record<string, unknown> = { ...inner };
    value = fields[step];
  }
  return unit;
}

/** What a co-edited rich text field gives the entry editor. */
export interface CoEditedField {
  /** Writes the field's text into the draft now; fails when it can't (e.g. invalid). */
  flush: () => Promise<void>;
}

/** The entry editor's side of rich text co-editing, for its top-level rich text fields. */
export interface CoEditing {
  entryId: () => Id<"entries"> | null;
  locale: () => string;
  /** Whether this person can edit the entry's text right now. */
  canEdit: () => boolean;
  /** A rich text field now synced through its document; returns its unregistering. */
  register: (apiId: string, field: CoEditedField) => () => void;
  /** A failed write of the field's text into the draft, e.g. VALIDATION_FAILED. */
  onError: (error: unknown) => void;
}

// Null outside an entry editor (e.g. variant forms): rich text then edits locally.
export const CoEditingContext = createContext<CoEditing | null>(null);

/** How long "Updated by …" stays on a field another person changed. */
const MARK_MS = 12_000;

/** What a save that sent bases (entries.update) says about the merge on the server. */
export interface SaveMerge {
  /** The block fields sent, as saved (with others' concurrent changes), read like the draft. */
  merged: Record<string, unknown>;
  /** Where this save overwrote a concurrent change: `blocks[id=cmp_x].heading`. */
  conflicts: string[];
  /** The save before this one: whose changes these are. */
  previous: { username: string | null; at: number };
}

/**
 * The form's values as API data field by field: a field that doesn't convert (JSON being
 * typed) is left out, so it counts as changed here.
 */
function fieldData(model: ModelDef, snapshot: SchemaSnapshot, values: FormValues): FormValues {
  const whole = toData(model, snapshot, values);
  if ("data" in whole) return whole.data;
  return Object.fromEntries(
    model.fields.flatMap((field) => {
      const one = toData({ ...model, fields: [field] }, snapshot, values);
      return "data" in one ? Object.entries(one.data) : [];
    }),
  );
}

/**
 * Field-level saving and merging for the entry editor. `saved`/`setSaved` are the editor's
 * record of what the server holds (by apiId); `patch` turns the form's data into what an
 * autosave sends, `sending` wraps that save, and `merge` takes in a newer draft.
 */
export function createLiveEditing(args: {
  model: () => ModelDef;
  snapshot: () => SchemaSnapshot;
  entryId: () => Id<"entries"> | null;
  locale: () => string;
  values: () => FormValues;
  setValue: (apiId: string, value: unknown) => void;
  saved: () => Record<string, unknown>;
  setSaved: (data: Record<string, unknown>) => void;
  canEdit: () => boolean;
  onError: (error: unknown) => void;
}) {
  const coEdited = new Map<string, CoEditedField>();
  // A save on its way: its echo in the draft isn't someone else's change.
  let inflight: Record<string, unknown> = {};
  let focused: string | null = null;
  const [marks, setMarks] = createSignal<Record<string, RemoteEdit>>({});
  let latest: EntryView | null = null;

  /** The fields `data` changed since the last save, without the co-edited ones. */
  const patch = (data: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(fieldPatch(args.saved(), data)).filter(([apiId]) => !coEdited.has(apiId)),
    );

  /** Notes `changed` fields (apiId → conflict) as changed by someone else, for a while. */
  const mark = (changed: (readonly [string, boolean])[], savedAt: number, name?: string | null) => {
    if (changed.length === 0) return;
    const at = Date.now();
    setMarks({
      ...marks(),
      ...Object.fromEntries(
        changed.map(([apiId, conflict]) => [
          apiId,
          { conflict, at, savedAt, ...(name === undefined ? {} : { name }) },
        ]),
      ),
    });
    window.setTimeout(
      () =>
        setMarks(Object.fromEntries(Object.entries(marks()).filter(([, mark]) => mark.at !== at))),
      MARK_MS,
    );
  };

  /**
   * Merges `remote` (API data, read like the draft: some fields, or all) into the form and the
   * record of what the server holds, `base` being what that record says for those fields.
   * Returns the fields changed here and those in conflict.
   */
  const absorb = (base: Record<string, unknown>, remote: Record<string, unknown>) => {
    const model = args.model();
    const schema = args.snapshot();
    // Rich text in sync documents merges there; the draft's copy lags behind it.
    const units = (data: Record<string, unknown>) =>
      mergeUnits(
        model,
        schema,
        Object.fromEntries(Object.entries(data).filter(([apiId]) => !coEdited.has(apiId))),
      );
    const local = units(fieldData(model, schema, args.values()));
    const result = mergeRemoteFields({
      base: units(base),
      pending: units(inflight),
      local,
      remote: units(remote),
      editing: (key) => key === focused,
    });
    const fieldsOf = (keys: string[]) =>
      model.fields.filter((field) => keys.some((key) => unitField(key) === field.apiId));
    args.setSaved({
      ...args.saved(),
      ...Object.fromEntries(
        fieldsOf(Object.keys(result.base)).map((field) => [
          field.apiId,
          fromUnits(schema, field, result.base),
        ]),
      ),
    });
    // Remote changes go into the form's own values: a block keeps the fields typed into here.
    const applied = fieldsOf(Object.keys(result.apply));
    const merged = { ...local, ...result.apply };
    for (const field of applied) {
      args.setValue(
        field.apiId,
        toFormValue(field, schema, fromUnits(schema, field, merged) ?? null),
      );
    }
    return { applied, conflicts: fieldsOf(result.conflicts) };
  };

  const merge = (draft: EntryView) => {
    latest = draft;
    const model = args.model();
    const remote = fieldData(
      model,
      args.snapshot(),
      toFormValues(model, args.snapshot(), draft.data),
    );
    const result = absorb(args.saved(), remote);
    mark(
      [
        ...result.applied.map((field) => [field.apiId, false] as const),
        ...result.conflicts.map((field) => [field.apiId, true] as const),
      ],
      draft.updatedAt,
    );
  };

  return {
    patch,
    /**
     * The bases a save of `changed` sends: for each block field, what the server held of it as
     * far as this editor knows (the server merges the save onto what it holds now). A field
     * whose saved value isn't known (e.g. just copied from another locale) has none: it
     * replaces.
     */
    bases: (changed: Record<string, unknown>) =>
      Object.fromEntries(
        args
          .model()
          .fields.filter(
            (field) =>
              field.type === "component" && field.apiId in changed && field.apiId in args.saved(),
          )
          .map((field) => [field.apiId, args.saved()[field.apiId] ?? null]),
      ),
    /**
     * Saves `changed` and records it as what the server holds; while it's on its way, drafts
     * read around it aren't taken for someone else's change. A save the server merged with a
     * concurrent one brings that one's changes in, marked as theirs.
     */
    save: async (
      changed: Record<string, unknown>,
      write: () => Promise<SaveMerge | null | undefined>,
    ) => {
      inflight = changed;
      let result: SaveMerge | null | undefined;
      try {
        result = await write();
        args.setSaved({ ...args.saved(), ...changed });
      } finally {
        inflight = {};
      }
      if (!result) return;
      // The merged fields as the form reads them, like a draft from the feed.
      const sent = {
        ...args.model(),
        fields: args.model().fields.filter((f) => f.apiId in result.merged),
      };
      const saved = fieldData(
        sent,
        args.snapshot(),
        toFormValues(sent, args.snapshot(), result.merged),
      );
      absorb(changed, saved);
      // Fields the merge changed carry the previous saver's name (the draft feed may have
      // shown them already, under this save); those it overwrote are conflicts.
      const overwritten = result.conflicts.map((path) => path.split(/[[.]/)[0] ?? path);
      mark(
        sent.fields
          .filter(
            (field) =>
              overwritten.includes(field.apiId) ||
              !isDeepEqual(saved[field.apiId], changed[field.apiId]),
          )
          .map((field) => [field.apiId, overwritten.includes(field.apiId)] as const),
        result.previous.at,
        result.previous.username,
      );
    },
    /** Writes every co-edited field's text into the draft, before a save or publish. */
    flush: () => Promise.all([...coEdited.values()].map((field) => field.flush())),
    merge,
    /**
     * The field the person is in (`path` inside it, e.g. `blocks[2].heading`); a remote change
     * to it waits until they leave it. In blocks, only the block field they're in waits.
     */
    focus: (apiId: string | null, path?: string) => {
      focused =
        apiId && path
          ? unitAt(fieldData(args.model(), args.snapshot(), args.values()), path)
          : apiId;
      // Leaving a field takes in what changed in it meanwhile.
      if (apiId === null && latest) merge(latest);
    },
    isCoEdited: (apiId: string) => coEdited.has(apiId),
    /** Fields others just changed: applied, or kept over theirs (`conflict`). */
    marks,
    context: {
      entryId: args.entryId,
      locale: args.locale,
      canEdit: args.canEdit,
      register: (apiId, field) => {
        coEdited.set(apiId, field);
        return () => {
          if (coEdited.get(apiId) === field) coEdited.delete(apiId);
        };
      },
      onError: args.onError,
    } satisfies CoEditing,
  };
}

/** Hands the entry's draft in `locale` to `onChange` each time it changes on the server. */
export function DraftFeed(props: {
  entryId: Id<"entries">;
  locale: string;
  onChange: (draft: EntryView) => void;
}) {
  const draft = useQuery(() =>
    convexQuery(api.entries.get, { entryId: props.entryId, stage: "DRAFT", locale: props.locale }),
  );
  // The query's store keeps its objects as the data changes, so track the update time. The data
  // is read here too: read in the callback while the query is still loading, it would throw and
  // rebuild the project's pages from their error boundary (a new entry's first save).
  createEffect(
    () => (draft.isSuccess ? { updatedAt: draft.dataUpdatedAt, data: draft.data } : null),
    (current) => {
      if (current?.data) props.onChange(snapshot(current.data));
    },
  );
  return null;
}

/** A field someone else just changed: applied here, or kept over theirs (`conflict`). */
export interface RemoteEdit {
  conflict: boolean;
  /** When it was noticed (Date.now()). */
  at: number;
  /** The draft's `updatedAt` that brought it, to tell who saved it. */
  savedAt: number;
  /** Who saved it, when known already (a save merged with theirs on the server says). */
  name?: string | null;
}

/** "Updated by …" on a field someone else just changed; noting it when this person's edit wins. */
export function RemoteEditBadge(props: { entryId: Id<"entries">; mark: RemoteEdit | undefined }) {
  const last = useQuery(() => convexQuery(api.coEditing.lastEdit, { entryId: props.entryId }));
  // Who made the save that brought the change: the entry's last editor as of that save, kept
  // once known (a later save by someone else moves the entry's last editor on).
  const saver = createMemo((known: { savedAt: number; name: string } | undefined) => {
    const edit = last.isSuccess ? last.data : null;
    const savedAt = props.mark?.savedAt;
    if (props.mark?.name !== undefined) {
      return { savedAt: props.mark.savedAt, name: props.mark.name ?? "someone" };
    }
    if (edit && edit.at === savedAt) return { savedAt, name: edit.username ?? "someone" };
    return known?.savedAt === savedAt ? known : undefined;
  });
  const name = () => saver()?.name;
  return (
    <Show when={props.mark}>
      {(mark) => (
        <span
          role="status"
          title={
            mark().conflict
              ? t("liveEditing.changedThisFieldWhileYouWere", {
                  name: name() ?? t("common.someone"),
                })
              : t("liveEditing.changedThisFieldJustNow", { name: name() ?? t("common.someone") })
          }
          class={`inline-flex items-center gap-1 text-xs ${
            mark().conflict ? "text-amber-700 dark:text-amber-300" : "text-muted"
          }`}
        >
          <Icon name={mark().conflict ? "zap" : "history"} class="size-3" />
          {name() ? t("liveEditing.updatedBy", { name: name() }) : t("liveEditing.updatedJustNow")}
        </span>
      )}
    </Show>
  );
}
