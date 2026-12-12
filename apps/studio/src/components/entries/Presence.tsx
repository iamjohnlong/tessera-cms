import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { Avatar } from "@tessera-cms/ui";
import { createEffect, createSignal, For, Loading, onCleanup, Show } from "solid-js";
import { t } from "~/i18n";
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

/** Who else has the entry open, as avatars; the title says where they are. */
export function PresenceAvatars(props: {
  entryId: Id<"entries">;
  fieldName: (apiId: string) => string;
}) {
  const others = useQuery(() => convexQuery(api.presence.list, { entryId: props.entryId }));
  return (
    <Loading fallback={null}>
      <Show when={others.data.length > 0}>
        <ul class="m-0 flex list-none -space-x-1.5 p-0" aria-label={t("presence.alsoHere")}>
          <For each={others.data}>
            {(person) => {
              const where = () =>
                `${person.username ?? t("common.someone")}${person.field ? t("presence.isIn", { field: props.fieldName(person.field) }) : t("presence.isViewing")}`;
              return (
                <li class="relative flex rounded-full ring-2 ring-surface" title={where()}>
                  <Avatar name={person.username ?? "?"} size="sm" />
                  <span
                    aria-hidden="true"
                    class="absolute -end-px -bottom-px size-2 rounded-full bg-emerald-500 ring-2 ring-surface"
                  />
                  <span class="sr-only">{where()}</span>
                </li>
              );
            }}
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
        <span class="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 py-0.5 pe-2 ps-0.5 text-xs text-emerald-800 ring-1 ring-emerald-200 ring-inset dark:bg-emerald-500/10 dark:text-emerald-200 dark:ring-emerald-500/30">
          <Avatar name={here()[0]?.username ?? "?"} size="xs" />
          {here()
            .map((person) => person.username ?? t("common.someone"))
            .join(", ")}{" "}
          {t("presence.here", { count: here().length })}
        </span>
      </Show>
    </Loading>
  );
}
