import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera/convex-solid";
import { Badge, Button, TextField } from "@tessera/ui";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { createEffect, createSignal, For, Loading, Show } from "solid-js";
import { Spinner } from "~/components/Spinner";
import { api, type Id } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";

const SEARCH_DELAY_MS = 200;

/** A model's display name for an apiId, as shown next to entries from several models. */
export function useModelName() {
  const workspace = useWorkspace();
  return (apiId: string) =>
    workspace().snapshot.models.find((model) => model.apiId === apiId)?.displayName ?? apiId;
}

/** Draft and published badges for an entry's stages. */
export function StageBadges(props: { stages: readonly string[] }) {
  return (
    <span class="flex gap-1">
      <For each={props.stages}>
        {(stage) => <Badge tone={stage === "PUBLISHED" ? "success" : "neutral"}>{stage}</Badge>}
      </For>
    </span>
  );
}

/**
 * Chooses entries of some models: recent drafts first, or a search by title and searchable
 * text. With `multiple`, entries are checked and added together; otherwise choosing one closes
 * the dialog. Entries in `excludeIds` (already chosen) are left out.
 */
export function EntryPicker(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  modelIds: readonly string[];
  locale: string;
  multiple: boolean;
  excludeIds: readonly string[];
  onPick: (entryIds: Id<"entries">[]) => void;
}) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent class="w-full max-w-xl">
        <PickerBody {...props} />
      </DialogContent>
    </Dialog>
  );
}

/** The dialog's body; created when it opens, so the search starts empty each time. */
function PickerBody(props: Parameters<typeof EntryPicker>[0]) {
  const workspace = useWorkspace();
  const modelName = useModelName();
  const [text, setText] = createSignal("");
  const [query, setQuery] = createSignal("");
  const [checked, setChecked] = createSignal<Id<"entries">[]>([]);

  createEffect(text, (value) => {
    const timer = window.setTimeout(() => setQuery(value), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  });

  const results = useQuery(() =>
    convexQuery(api.entries.pick, {
      environmentId: workspace().environment._id,
      modelIds: [...props.modelIds],
      locale: props.locale,
      text: query(),
    }),
  );
  const available = () => results.data.filter((entry) => !props.excludeIds.includes(entry.id));

  const toggle = (entryId: Id<"entries">) =>
    setChecked(
      checked().includes(entryId)
        ? checked().filter((id) => id !== entryId)
        : [...checked(), entryId],
    );
  const choose = (entryIds: Id<"entries">[]) => {
    props.onPick(entryIds);
    props.onOpenChange(false);
  };

  return (
    <div class="flex flex-col gap-4">
      <DialogTitle class="text-lg font-semibold">{props.title}</DialogTitle>
      <DialogDescription class="text-sm text-muted">
        Recently edited entries are listed first; search by title or text.
      </DialogDescription>
      <TextField label="Search" type="search" value={text()} onValueChange={setText} />
      <Loading fallback={<Spinner />}>
        <ul
          class="flex max-h-80 flex-col divide-y divide-line overflow-y-auto rounded-lg border border-line"
          aria-label="Entries"
        >
          <For
            each={available()}
            fallback={<li class="p-4 text-center text-sm text-muted">No entries found.</li>}
          >
            {(entry) => {
              const isChecked = () => checked().includes(entry.id);
              return (
                <li>
                  <button
                    type="button"
                    aria-pressed={props.multiple ? (isChecked() ? "true" : "false") : undefined}
                    onClick={() => (props.multiple ? toggle(entry.id) : choose([entry.id]))}
                    class={`flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800 ${
                      isChecked() ? "bg-indigo-50 dark:bg-indigo-950" : ""
                    }`}
                  >
                    <Show when={props.multiple}>
                      <span
                        aria-hidden="true"
                        class={`flex size-4 shrink-0 items-center justify-center rounded border text-[10px] ${
                          isChecked()
                            ? "border-indigo-600 bg-indigo-600 text-white"
                            : "border-slate-300"
                        }`}
                      >
                        {isChecked() ? "✓" : ""}
                      </span>
                    </Show>
                    <span class="min-w-0 flex-1">
                      <span class="block truncate font-medium">{entry.title ?? "Untitled"}</span>
                      <span class="block text-xs text-muted">
                        {modelName(entry.modelApiId)} · {new Date(entry.updatedAt).toLocaleString()}
                      </span>
                    </span>
                    <StageBadges stages={entry.documentInStages} />
                  </button>
                </li>
              );
            }}
          </For>
        </ul>
      </Loading>
      <div class="flex justify-end gap-2">
        <DialogClose>Cancel</DialogClose>
        <Show when={props.multiple}>
          <Button
            variant="solid"
            disabled={checked().length === 0}
            onClick={() => choose(checked())}
          >
            {checked().length > 1 ? `Add ${checked().length} entries` : "Add entry"}
          </Button>
        </Show>
      </div>
    </div>
  );
}
