import type { DataModel } from "./_generated/dataModel";
import { assertCanCoEdit, loadDocTarget, prosemirrorSync, writeBack } from "./lib/coEditing";
import { secureMutationCtx, secureQueryCtx } from "./lib/functions";

/**
 * The ProseMirror Sync API the Studio's rich text editor syncs through (docs/COLLABORATION.md):
 * reading a document takes `content:read` on its entry and field, sending steps or snapshots
 * `content:update` plus the content rules, trash, freezes and workflow locks. Each snapshot is
 * written back into the entry's draft (lib/coEditing.ts `writeBack`).
 *
 * The component builds these functions itself, so its callbacks put row-level security on
 * their ctx (lib/functions.ts) like the `query`/`mutation` builders do.
 */
export const { getSnapshot, submitSnapshot, latestVersion, getSteps, submitSteps } =
  prosemirrorSync.syncApi<DataModel>({
    checkRead: async (ctx, id) => {
      await loadDocTarget({ ...ctx, ...secureQueryCtx(ctx) }, id, "read");
    },
    checkWrite: async (ctx, id) => {
      const secured = { ...ctx, ...secureMutationCtx(ctx) };
      await assertCanCoEdit(secured, await loadDocTarget(secured, id, "edit"));
    },
    onSnapshot: async (ctx, id, content, version) => {
      const secured = { ...ctx, ...secureMutationCtx(ctx) };
      await writeBack(secured, await loadDocTarget(secured, id, "edit"), content, version);
    },
    // Only the first and the newest snapshot are kept; steps replay from the newest.
    pruneSnapshots: true,
  });
