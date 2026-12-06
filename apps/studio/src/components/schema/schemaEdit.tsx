import type { JSX } from "@solidjs/web";
import { diffSchemas, isDestructiveOp, type SchemaSnapshot } from "@tessera/core";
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
import { createContext, For, Show, snapshot, useContext } from "solid-js";
import { toAppError } from "~/lib/errors";
import { schemaIssueMessages, useSchemaChange } from "~/lib/schemaChange";
import { useWorkspace } from "~/lib/workspace";

/**
 * Applies the difference between the current schema and `next` as one changeset. Resolves to the
 * issues that blocked it (`[]` on success), or `null` when the user declined a destructive change.
 */
export type SchemaEdit = (
  title: string,
  next: SchemaSnapshot,
  success: string,
) => Promise<string[] | null>;

const SchemaEditContext = createContext<SchemaEdit>();

export function useSchemaEdit(): SchemaEdit {
  const edit = useContext(SchemaEditContext);
  if (!edit) throw new Error("useSchemaEdit must be used inside SchemaEditProvider");
  return edit;
}

/**
 * Every schema screen edits a copy of the snapshot and hands it here: the changeset is the diff,
 * so one path covers create, update, reorder and delete. Changes that remove content are
 * confirmed first.
 */
export function SchemaEditProvider(props: { children: JSX.Element }) {
  const workspace = useWorkspace();
  const changeSchema = useSchemaChange();
  const confirm = createConfirm<{ title: string }>();

  const edit: SchemaEdit = async (title, next, success) => {
    // Query data is a reactive store: unwrap both sides into plain objects, which the diff clones.
    const current = snapshot(workspace().snapshot);
    const ops = diffSchemas(current, snapshot(next));
    if (ops.length === 0) return [];
    const destructive = ops.some((op) => isDestructiveOp(op, current));
    if (destructive && !(await confirm({ title }))) return null;
    try {
      await changeSchema(workspace().environment._id, title, ops, {
        confirmDestructive: destructive,
      });
      toast(success);
      return [];
    } catch (error) {
      const appError = toAppError(error);
      const issues =
        appError.code === "INVALID_SCHEMA" ? schemaIssueMessages(appError.details) : [];
      const messages = issues.length > 0 ? issues : [appError.message];
      toast("The schema change failed", { description: messages.join(" ") });
      return messages;
    }
  };

  return (
    <SchemaEditContext value={edit}>
      {props.children}
      <AlertDialog controller={confirm.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<{ title: string }>>
          {(state) => (
            <div class="flex flex-col gap-4">
              <AlertDialogTitle class="text-lg font-semibold">
                {state.payload?.title}?
              </AlertDialogTitle>
              <AlertDialogDescription class="text-sm text-muted">
                This change removes content from entries in every stage and locale. It can't be
                undone.
              </AlertDialogDescription>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose data-variant="destructive" value="confirm">
                  Apply change
                </AlertDialogClose>
              </div>
            </div>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </SchemaEditContext>
  );
}

export function IssueList(props: { issues: string[] }) {
  return (
    <Show when={props.issues.length > 0}>
      <ul
        role="alert"
        class="list-disc space-y-1 rounded-lg border border-red-200 bg-red-50 py-2.5 pr-3 pl-7 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
      >
        <For each={props.issues}>{(issue) => <li>{issue}</li>}</For>
      </ul>
    </Show>
  );
}
