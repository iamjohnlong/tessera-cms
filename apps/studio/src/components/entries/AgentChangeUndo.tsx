import { useConvexMutation } from "@tessera/convex-solid";
import { Badge, Button } from "@tessera/ui";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, Show } from "solid-js";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { announceRestored } from "./restoredValues";

/**
 * AI-10: an agent's change in the draft history (backend lib/agentChanges.ts): which fields it
 * set, and Undo, which puts them back through the normal write path. Fields someone changed
 * since keep their newer value.
 */
export function AgentChangeUndo(props: {
  changeId: Id<"draftHistory">;
  agent: { fields: string[]; undone: boolean };
}) {
  const workspace = useWorkspace();
  const undo = useConvexMutation(api.agentChanges.undo);
  const [busy, setBusy] = createSignal(false);
  const canUndo = () =>
    !props.agent.undone && workspace().permissions.some((held) => held === "content:update");
  const onUndo = async () => {
    setBusy(true);
    try {
      const result = await undo({ changeId: props.changeId });
      // The open editor of the entry puts the values back in its form.
      announceRestored({
        entryId: result.entryId,
        locale: result.locale,
        data: result.restored,
        at: Date.now(),
      });
      toast(
        "Agent change undone",
        result.skipped.length > 0
          ? { description: `Kept newer edits of ${result.skipped.join(", ")}` }
          : undefined,
      );
    } catch (error) {
      toast("Couldn't undo the change", { description: toAppError(error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <span class="flex flex-wrap items-center gap-1.5">
      <Badge tone={props.agent.undone ? "neutral" : "info"}>
        {props.agent.undone ? "Agent · undone" : "Agent"}
      </Badge>
      <span class="text-xs text-muted">{props.agent.fields.join(", ")}</span>
      <Show when={canUndo()}>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy()}
          aria-label={`Undo the agent's change to ${props.agent.fields.join(", ")}`}
          onClick={() => void onUndo()}
        >
          Undo
        </Button>
      </Show>
    </span>
  );
}
