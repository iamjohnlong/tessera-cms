import { useConvexMutation } from "@tessera-cms/convex-solid";
import { Badge, Button } from "@tessera-cms/ui";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, Show } from "solid-js";
import { t } from "~/i18n";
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
        t("agentChangeUndo.agentChangeUndone"),
        result.skipped.length > 0
          ? {
              description: t("agentChangeUndo.keptNewerEditsOf", {
                skipped: result.skipped.join(", "),
              }),
            }
          : undefined,
      );
    } catch (error) {
      toast(t("agentChangeUndo.couldntUndoTheChange"), { description: toAppError(error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <span class="flex flex-wrap items-center gap-1.5">
      <Badge tone={props.agent.undone ? "neutral" : "info"}>
        {props.agent.undone ? t("agentChangeUndo.agentUndone") : t("agentChangeUndo.agent")}
      </Badge>
      <span class="text-xs text-muted">{props.agent.fields.join(", ")}</span>
      <Show when={canUndo()}>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy()}
          aria-label={t("agentChangeUndo.undoTheAgentsChangeTo", {
            fields: props.agent.fields.join(", "),
          })}
          onClick={() => void onUndo()}
        >
          {t("common.undo")}
        </Button>
      </Show>
    </span>
  );
}
