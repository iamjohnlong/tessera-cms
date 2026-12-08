import { toast } from "@ui-sdk/solid/toast";
import type { Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";

/**
 * The toast after deleting entries: they're in the trash, and Undo restores them as they were
 * (published ones published again). `restore` is `api.trash.restore` as a mutation.
 */
export function toastMovedToTrash(
  entryIds: readonly Id<"entries">[],
  restore: (args: { entryId: Id<"entries">; published: boolean }) => Promise<unknown>,
): void {
  if (entryIds.length === 0) return;
  toast(
    entryIds.length === 1
      ? "Entry moved to the trash"
      : `${entryIds.length} entries moved to the trash`,
    {
      description: "Restore from the trash later, or undo now.",
      action: {
        label: "Undo",
        onAction: async () => {
          try {
            for (const entryId of entryIds) await restore({ entryId, published: true });
            toast(entryIds.length === 1 ? "Entry restored" : `${entryIds.length} entries restored`);
          } catch (error) {
            toast("Couldn't restore", { description: toAppError(error).message });
          }
        },
      },
    },
  );
}
