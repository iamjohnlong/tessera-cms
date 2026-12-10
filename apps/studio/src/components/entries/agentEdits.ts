import { elementOf, observe } from "@ui-sdk/solid/observe";
import { onSettled } from "solid-js";

/**
 * AI-10: which of an entry form's fields an agent changed (the Copilot, or a browser agent over
 * WebMCP, both through the page bridge, lib/pageAgent.ts). ui-sdk reports every component change
 * with its source; a change by the agent marks the field (the `data-field` around the control),
 * one by the person unmarks it. A save sends the marked fields as `agentFields`, so the server
 * keeps an undoable record of them (backend lib/agentChanges.ts).
 */

/** The state keys that hold a field's value, as ui-sdk names them. */
const VALUE_KEYS: Record<string, true> = { value: true, checked: true, pressed: true };

export function createAgentEdits(root: () => HTMLElement | undefined) {
  let marked: Record<string, true> = {};
  onSettled(() =>
    observe(
      (change) => {
        if (!VALUE_KEYS[change.key]) return;
        let element: HTMLElement;
        try {
          element = elementOf(change.ref);
        } catch {
          return;
        }
        const apiId = element.closest<HTMLElement>("[data-field]")?.dataset.field;
        if (!apiId) return;
        if (change.source === "agent") marked = { ...marked, [apiId]: true };
        else if (marked[apiId]) {
          const { [apiId]: _person, ...rest } = marked;
          marked = rest;
        }
      },
      { within: root },
    ),
  );
  return {
    /** The fields of a save (apiIds) an agent changed. */
    of: (apiIds: readonly string[]) => apiIds.filter((apiId) => marked[apiId]),
    /** Once saved, the fields are the draft's like any other. */
    saved(apiIds: readonly string[]) {
      marked = Object.fromEntries(
        Object.keys(marked)
          .filter((apiId) => !apiIds.includes(apiId))
          .map((apiId) => [apiId, true as const]),
      );
    },
  };
}
