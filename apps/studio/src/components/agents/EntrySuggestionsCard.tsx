import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera/convex-solid";
import { Badge, Button, Card, Icon } from "@tessera/ui";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { createSignal, For, Loading, Show } from "solid-js";
import { api, type Id } from "~/lib/convex";
import { SuggestionReview } from "./SuggestionReview";

/**
 * The entry sidebar's "Suggestions" card: how many agent suggestions wait for this entry and
 * from which agents, with the review in a dialog. Hidden while there are none.
 */
export function EntrySuggestionsCard(props: { entryId: Id<"entries"> }) {
  const suggestions = useQuery(() =>
    convexQuery(api.agentSuggestions.forEntry, { entryId: props.entryId }),
  );
  const [open, setOpen] = createSignal(false);
  const agents = () => [...new Set(suggestions.data.map((suggestion) => suggestion.agentName))];
  return (
    <Loading fallback={null}>
      <Show when={suggestions.data.length > 0}>
        <Card
          title="Suggestions"
          actions={
            <Button size="sm" onClick={() => setOpen(true)}>
              Review<span class="sr-only"> suggestions</span>
            </Button>
          }
        >
          <p class="m-0 flex items-center gap-2 text-[0.8125rem]">
            <Icon name="sparkles" class="size-4 text-brand" />
            {suggestions.data.length} waiting for review
          </p>
          <div class="mt-2.5 flex flex-wrap gap-1.5">
            <For each={agents()}>{(name) => <Badge>{name}</Badge>}</For>
          </div>
        </Card>
        <Dialog open={open()} onOpenChange={setOpen}>
          <DialogBackdrop />
          <DialogContent class="flex max-h-[85vh] w-full max-w-2xl flex-col gap-0 p-0">
            <header class="flex flex-col gap-1 border-b border-line px-5 pt-5 pb-4">
              <DialogTitle class="text-base font-semibold">Agent suggestions</DialogTitle>
              <DialogDescription class="text-[0.8125rem] text-muted">
                Approving saves the value to the entry's draft, as you. Values that fail the field's
                validation can't be approved.
              </DialogDescription>
            </header>
            <div class="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <SuggestionReview suggestions={suggestions.data} showEntry={false} />
            </div>
            <footer class="flex justify-end border-t border-line px-5 py-3.5">
              <DialogClose>Close</DialogClose>
            </footer>
          </DialogContent>
        </Dialog>
      </Show>
    </Loading>
  );
}
