import { createSignal } from "solid-js";

/**
 * Values just restored into an entry's draft from an earlier version (the server has saved
 * them). The open editor of that entry and locale puts them in its form, so what it shows and
 * autosaves matches the draft again.
 */
export interface RestoredValues {
  entryId: string;
  locale: string;
  /** API values by field apiId. */
  data: Record<string, unknown>;
  /** When it was restored (Date.now()). */
  at: number;
}

export const [restoredValues, announceRestored] = createSignal<RestoredValues | null>(null);
