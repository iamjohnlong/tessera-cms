import { useConvexMutation } from "@tessera-cms/convex-solid";
import type { ModelDef } from "@tessera-cms/core";
import { Button, Icon } from "@tessera-cms/ui";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, Show } from "solid-js";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

/** The server duplicates this many entries per call. */
const CHUNK = 50;

/**
 * Bulk "Duplicate": a new draft per selected entry, like the editor's Duplicate. Entries that
 * fail stay selected, and the toast says why.
 */
export function BulkDuplicateButton(props: {
  model: ModelDef;
  selectedIds: Id<"entries">[];
  disabled: boolean;
  onDone: (failedIds: Id<"entries">[]) => void;
}) {
  const workspace = useWorkspace();
  const duplicateMany = useConvexMutation(api.entryCopies.duplicateMany);
  const [busy, setBusy] = createSignal(false);
  const run = async () => {
    setBusy(true);
    const ids = props.selectedIds;
    const failed: { entryId: Id<"entries">; message: string }[] = [];
    let created = 0;
    try {
      for (let start = 0; start < ids.length; start += CHUNK) {
        const result = await duplicateMany({ entryIds: ids.slice(start, start + CHUNK) });
        created += result.succeeded.length;
        failed.push(...result.failed);
      }
      toast(
        t("bulkDuplicate.duplicated", {
          created,
          value: failed.length > 0 ? t("bulkDuplicate.failed", { count: failed.length }) : "",
        }),
        failed[0] ? { description: failed[0].message } : undefined,
      );
      props.onDone(failed.map((item) => item.entryId));
    } catch (error) {
      toast(t("common.somethingWentWrong"), { description: toAppError(error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Show
      when={
        props.model.kind !== "singleton" &&
        workspace().permissions.some((permission) => permission === "content:create")
      }
    >
      <Button
        variant="ghost"
        size="sm"
        disabled={props.disabled || busy()}
        onClick={() => void run()}
      >
        <Icon name="copy" class="size-3.5" />
        {t("common.duplicate")}
      </Button>
    </Show>
  );
}
