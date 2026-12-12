import type { QueryClient } from "@tanstack/solid-query";
import { convexQuery } from "@tessera-cms/convex-solid";
import {
  type FieldDef,
  hasLocalizedInner,
  innerValueKey,
  type ModelDef,
  mapLocalizedInner,
  type SchemaSnapshot,
} from "@tessera-cms/core";
import { createContext, createEffect, createSignal } from "solid-js";
import { api, type Id } from "~/lib/convex";
import type { BlockValue } from "./formValues";

/**
 * Translatable inner fields of shared blocks (docs/LOCALIZATION.md), the entry editor's side. A
 * shared component field's items, their order and their other fields are the same in every
 * locale; each localized inner field holds a value per locale, falling back along the locale's
 * chain like a localized top-level field. The editor shows such a value as inherited ("Fallback")
 * until the person changes it, saves only the locale's own values (an inherited one sent back
 * would become an override), and resets an override to the fallback locale's value.
 *
 * Values are named by item id and inner field apiId (`innerValueKey`), so they stay right
 * however the blocks are reordered.
 */

/** What the component fields of an entry editor know about the locale edited. */
export interface BlockLocales {
  /** The locale values fall back to first; undefined when this locale has no fallback. */
  fallback: () => { code: string; name: string } | undefined;
  /** Another locale than the default: changing the blocks there changes them everywhere. */
  nonDefault: () => boolean;
  /** The saved entry; null while a new entry isn't saved yet. */
  entryId: () => Id<"entries"> | null;
  /** Whether this person can change the entry now. */
  canEdit: () => boolean;
  /** Whether the inner value shown (`value`) comes from the fallback locale. */
  inherited: (itemId: string, apiId: string, value: unknown) => boolean;
  /**
   * The person changed the value to `value`: it's the locale's own now, or, emptied, the
   * locale falls back again.
   */
  own: (itemId: string, apiId: string, value: unknown) => void;
  /** Every localized inner value of `field`'s `value` (blocks added or copied) is the locale's own. */
  adopt: (field: Pick<FieldDef, "type" | "localized">, value: BlockValue | BlockValue[]) => void;
  /**
   * Takes the locale's own value away; resolves to the fallback locale's value to show (API
   * data), undefined when it has none.
   */
  reset: (itemId: string, apiId: string) => Promise<unknown>;
  /** The fallback locale's draft value of a top-level field (API data), as it shows it. */
  fallbackValue: (apiId: string) => Promise<unknown>;
}

/** Null outside an entry editor (variants, presets): blocks are edited without locales. */
export const BlockLocaleContext = createContext<BlockLocales | null>(null);

/**
 * Inside a localized component field each locale has its own blocks, so the inner fields'
 * `localized` flags mean nothing there (the schema linter says so) and nothing is inherited.
 */
export const PerLocaleBlocks = createContext(false);

const isEmpty = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === "" ||
  (Array.isArray(value) && value.length === 0);

/** The data of the item with id `id`, anywhere in API data or form values. */
export function findItemData(value: unknown, id: string): Record<string, unknown> | undefined {
  if (Array.isArray(value)) {
    for (const candidate of value) {
      const found = findItemData(candidate, id);
      if (found) return found;
    }
    return undefined;
  }
  if (typeof value !== "object" || value === null || !("component" in value)) return undefined;
  if (!("data" in value) || typeof value.data !== "object" || value.data === null) return undefined;
  const data: Record<string, unknown> = { ...value.data };
  return "id" in value && value.id === id ? data : findItemData(Object.values(data), id);
}

const without = (marks: Record<string, true>, key: string): Record<string, true> =>
  Object.fromEntries(Object.keys(marks).flatMap((other) => (other === key ? [] : [[other, true]])));

export function createBlockLocales(args: {
  model: () => ModelDef;
  snapshot: () => SchemaSnapshot;
  locale: () => string;
  defaultLocale: () => string;
  locales: () => { code: string; displayName: string; fallbacks: string[] }[];
  entryId: () => Id<"entries"> | null;
  canEdit: () => boolean;
  /** The inner values the locale's saved draft has of its own (`translatedInner`), once known. */
  serverOwn: () => string[] | undefined;
  queryClient: QueryClient;
}) {
  // Values typed into (own until the saved draft has them) and reset (inherited until it
  // no longer has them).
  const [touched, setTouched] = createSignal<Record<string, true>>({});
  const [resets, setResets] = createSignal<Record<string, true>>({});

  // Once the saved draft agrees, the local marks have done their job.
  createEffect(
    () => args.serverOwn(),
    (own) => {
      if (!own) return;
      const held: Record<string, true> = Object.fromEntries(own.map((key) => [key, true]));
      const keepTouched = Object.keys(touched()).filter((key) => !held[key]);
      if (keepTouched.length !== Object.keys(touched()).length) {
        setTouched(Object.fromEntries(keepTouched.map((key) => [key, true])));
      }
      const keepResets = Object.keys(resets()).filter((key) => held[key]);
      if (keepResets.length !== Object.keys(resets()).length) {
        setResets(Object.fromEntries(keepResets.map((key) => [key, true])));
      }
    },
  );

  const fallback = () => {
    const code = args.locales().find((locale) => locale.code === args.locale())?.fallbacks[0];
    const locale = args.locales().find((candidate) => candidate.code === code);
    return locale ? { code: locale.code, name: locale.displayName } : undefined;
  };
  const isInherited = (key: string, value: unknown, own: string[] | undefined) =>
    fallback() !== undefined &&
    !touched()[key] &&
    (resets()[key] === true || !own?.includes(key)) &&
    !isEmpty(value);
  const fallbackDraft = async () => {
    const entryId = args.entryId();
    const code = fallback()?.code;
    if (!entryId || !code) return null;
    return await args.queryClient.query({
      ...convexQuery(api.entries.get, { entryId, stage: "DRAFT", locale: code }),
      staleTime: 0,
    });
  };
  const context: BlockLocales = {
    fallback,
    nonDefault: () => args.locale() !== args.defaultLocale() && args.locales().length > 1,
    entryId: args.entryId,
    canEdit: args.canEdit,
    // Until the locale's status is known, nothing shows as inherited.
    inherited: (itemId, apiId, value) =>
      args.serverOwn() !== undefined &&
      isInherited(innerValueKey(itemId, apiId), value, args.serverOwn()),
    own: (itemId, apiId, value) => {
      const key = innerValueKey(itemId, apiId);
      const [mark, setMark, other, setOther] = isEmpty(value)
        ? ([resets, setResets, touched, setTouched] as const)
        : ([touched, setTouched, resets, setResets] as const);
      if (!mark()[key]) setMark({ ...mark(), [key]: true });
      if (other()[key]) setOther(without(other(), key));
    },
    adopt: (field, value) => {
      const keys: Record<string, true> = {};
      mapLocalizedInner(args.snapshot(), field, value, (itemId, inner, innerValue) => {
        if (!isEmpty(innerValue)) keys[innerValueKey(itemId, inner.apiId)] = true;
        return innerValue;
      });
      setTouched({ ...touched(), ...keys });
    },
    reset: async (itemId, apiId) => {
      const key = innerValueKey(itemId, apiId);
      setResets({ ...resets(), [key]: true });
      if (touched()[key]) setTouched(without(touched(), key));
      const draft = await fallbackDraft();
      const data = draft ? findItemData(Object.values(draft.data), itemId) : undefined;
      return data?.[apiId];
    },
    fallbackValue: async (apiId) => (await fallbackDraft())?.data[apiId],
  };

  /** The inner values the locale's saved draft has of its own, read first when not known yet. */
  const savedOwnKeys = async (): Promise<string[] | undefined> => {
    const known = args.serverOwn();
    const entryId = args.entryId();
    if (known || !entryId) return known;
    const rows = await args.queryClient.query(
      convexQuery(api.localization.localeStatus, { entryId }),
    );
    return (
      rows
        .find((row) => row.locale === args.locale())
        ?.translatedInner.flatMap((field) => field.keys) ?? []
    );
  };
  /** The shared component fields in `data` with localized inner fields. */
  const innerFields = (data: Record<string, unknown>) =>
    args
      .model()
      .fields.filter((field) => field.apiId in data && hasLocalizedInner(args.snapshot(), field));
  /** `data` with the localized inner values of `fields` kept only where `keep` says so. */
  const keepInner = (
    data: Record<string, unknown>,
    fields: FieldDef[],
    keep: (key: string, value: unknown) => boolean,
  ): Record<string, unknown> => {
    const result = { ...data };
    for (const field of fields) {
      result[field.apiId] = mapLocalizedInner(
        args.snapshot(),
        field,
        data[field.apiId],
        (itemId, inner, value) =>
          keep(innerValueKey(itemId, inner.apiId), value) ? value : undefined,
      );
    }
    return result;
  };

  return {
    context,
    /**
     * `data` (the fields a save sends, API data) without the inherited inner values of shared
     * component fields: what's left is this locale's own. Reads the locale's status first when
     * it isn't known yet, so nothing inherited is ever saved as an override.
     */
    ownData: async (data: Record<string, unknown>): Promise<Record<string, unknown>> => {
      const fields = innerFields(data);
      if (fields.length === 0 || !fallback()) return data;
      const own = await savedOwnKeys();
      return keepInner(data, fields, (key, value) => !isInherited(key, value, own));
    },
    /**
     * `bases` (what the editor last saw of the component fields a save sends) as the locale's
     * own view the server merges against: inner values only where the saved draft has its own.
     * So an override typed here counts as added, and a reset as removed.
     */
    ownBases: async (bases: Record<string, unknown>): Promise<Record<string, unknown>> => {
      const fields = innerFields(bases);
      if (fields.length === 0 || !fallback()) return bases;
      const own = (await savedOwnKeys()) ?? [];
      return keepInner(bases, fields, (key) => own.includes(key));
    },
    /** Marks inner values as the locale's own: applied translations and copies. */
    ownKeys: (keys: string[]) =>
      setTouched({ ...touched(), ...Object.fromEntries(keys.map((key) => [key, true])) }),
  };
}
