import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { applyOps, describeOp, SchemaError, type SchemaSnapshot } from "@tessera/core";
import { Badge, Button } from "@tessera/ui";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm,
} from "@ui-sdk/solid/alert-dialog";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { For, Loading, Show, snapshot as unwrap } from "solid-js";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

type Changeset = FunctionReturnType<typeof api.changesets.list>[number];

const SOURCE_LABELS = { agent: "an agent", code: "code", ui: "the Studio" } as const;

/** The schema after `changeset`, or null when it no longer applies to the current schema. */
function afterOf(snapshot: SchemaSnapshot, changeset: Changeset): SchemaSnapshot | null {
  try {
    // Core clones its inputs; reactive data has to be unwrapped first.
    return applyOps(unwrap(snapshot), unwrap(changeset.ops));
  } catch (error) {
    if (error instanceof SchemaError) return null;
    throw error;
  }
}

/**
 * Schema changes waiting for review: what agents (over MCP) and others proposed without
 * applying. Each lists its changes; applying one that deletes content asks first.
 */
export function ProposedChanges() {
  const workspace = useWorkspace();
  const drafts = useQuery(() =>
    convexQuery(api.changesets.list, {
      environmentId: workspace().environment._id,
      status: "draft",
    }),
  );
  return (
    <Loading fallback={null}>
      <Show when={drafts.data.length > 0}>
        <section
          class="mb-6 flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50/60 p-4 dark:border-amber-800 dark:bg-amber-950/30"
          aria-labelledby="proposed-heading"
        >
          <h2 id="proposed-heading" class="text-sm font-semibold">
            Proposed changes
          </h2>
          <For each={drafts.data} keyed={(changeset) => changeset._id}>
            {(changeset) => <ProposedChangeset changeset={changeset()} />}
          </For>
        </section>
      </Show>
    </Loading>
  );
}

function ProposedChangeset(props: { changeset: Changeset }) {
  const workspace = useWorkspace();
  const apply = useConvexMutation(api.changesets.apply);
  const discard = useConvexMutation(api.changesets.discard);
  const confirm = createConfirm<{ title: string }>();
  const snapshot = () => workspace().snapshot;
  const after = () => afterOf(snapshot(), props.changeset);
  const stale = () => props.changeset.baseSchemaVersion !== workspace().environment.schemaVersion;

  const onApply = async () => {
    if (props.changeset.destructive && !(await confirm({ title: props.changeset.title }))) return;
    try {
      await apply({
        changesetId: props.changeset._id,
        confirmDestructive: props.changeset.destructive,
      });
      toast("Schema change applied", { description: props.changeset.title });
    } catch (error) {
      toast("Couldn't apply it", { description: toAppError(error).message });
    }
  };

  return (
    <article class="flex flex-col gap-2 rounded-lg border border-line bg-white p-3 dark:bg-slate-950">
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="text-sm font-medium">{props.changeset.title}</h3>
        <Badge tone="info">from {SOURCE_LABELS[props.changeset.source]}</Badge>
        <Show when={props.changeset.destructive}>
          <Badge tone="danger">deletes content</Badge>
        </Show>
        <Show when={stale()}>
          <Badge tone="warning">schema changed since</Badge>
        </Show>
      </div>
      <Show
        when={after()}
        fallback={
          <p class="text-xs text-muted">
            These changes no longer fit the current schema; discard them and ask for new ones.
          </p>
        }
      >
        {(result) => (
          <ul class="font-mono text-xs">
            <For each={props.changeset.ops}>
              {(op) => <li>{describeOp(unwrap(op), unwrap(snapshot()), result())}</li>}
            </For>
          </ul>
        )}
      </Show>
      <div class="flex justify-end gap-2">
        <Button
          variant="outline"
          onClick={() =>
            void discard({ changesetId: props.changeset._id })
              .then(() => toast("Discarded", { description: props.changeset.title }))
              .catch((error) =>
                toast("Couldn't discard it", { description: toAppError(error).message }),
              )
          }
        >
          Discard
        </Button>
        <Button
          variant="solid"
          disabled={stale() || after() === null}
          title={stale() ? "Proposed against an older schema; ask for a new proposal" : undefined}
          onClick={() => void onApply()}
        >
          Apply
        </Button>
      </div>
      <AlertDialog controller={confirm.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<{ title: string }>>
          {(state) => (
            <div class="flex flex-col gap-4">
              <AlertDialogTitle class="text-lg font-semibold">
                Apply “{state.payload?.title}”?
              </AlertDialogTitle>
              <AlertDialogDescription class="text-sm text-muted">
                It deletes or moves content, which can't be undone.
              </AlertDialogDescription>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose data-variant="destructive" value="confirm">
                  Apply
                </AlertDialogClose>
              </div>
            </div>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}
