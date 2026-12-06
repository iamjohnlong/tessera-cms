import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { createEffect, createSignal, For, Loading, onCleanup, Show } from "solid-js";
import { api, type Id } from "~/lib/convex";

/** How often an open editor tells the server it's still there; matches `presence.HEARTBEAT_MS`. */
const HEARTBEAT_MS = 10_000;

/**
 * This editor's presence on an entry: a heartbeat while it's open, carrying the field it has
 * focus in, and a goodbye when it closes. Returns the setter for the focused field.
 */
export function usePresence(entryId: () => Id<"entries"> | null) {
  const heartbeat = useConvexMutation(api.presence.heartbeat);
  const leave = useConvexMutation(api.presence.leave);
  const session = crypto.randomUUID();
  const [field, setField] = createSignal<string | null>(null);

  createEffect(
    () => ({ entryId: entryId(), field: field() }),
    (current) => {
      if (!current.entryId) return;
      const entry = current.entryId;
      const beat = () =>
        void heartbeat({
          entryId: entry,
          session,
          ...(current.field ? { field: current.field } : {}),
        });
      beat();
      const timer = window.setInterval(beat, HEARTBEAT_MS);
      return () => window.clearInterval(timer);
    },
  );
  onCleanup(() => void leave({ session }));
  return setField;
}

const initial = (name: string | null) => (name ?? "?").charAt(0).toUpperCase();

/** Who else has the entry open, as initials; the title says where they are. */
export function PresenceAvatars(props: {
  entryId: Id<"entries">;
  fieldName: (apiId: string) => string;
}) {
  const others = useQuery(() => convexQuery(api.presence.list, { entryId: props.entryId }));
  return (
    <Loading fallback={null}>
      <Show when={others.data.length > 0}>
        <ul class="flex -space-x-1" aria-label="Also here">
          <For each={others.data}>
            {(person) => (
              <li
                class="flex size-6 items-center justify-center rounded-full bg-emerald-600 text-xs font-semibold text-white ring-2 ring-white dark:ring-slate-950"
                title={`${person.username ?? "Someone"}${person.field ? ` is in ${props.fieldName(person.field)}` : " is viewing"}`}
              >
                {initial(person.username)}
              </li>
            )}
          </For>
        </ul>
      </Show>
    </Loading>
  );
}

/** Marks a field someone else is in. */
export function FieldPresence(props: { entryId: Id<"entries">; field: string }) {
  const others = useQuery(() => convexQuery(api.presence.list, { entryId: props.entryId }));
  const here = () => others.data.filter((person) => person.field === props.field);
  return (
    <Loading fallback={null}>
      <Show when={here().length > 0}>
        <span class="rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">
          {here()
            .map((person) => person.username ?? "Someone")
            .join(", ")}{" "}
          {here().length === 1 ? "is" : "are"} here
        </span>
      </Show>
    </Loading>
  );
}
