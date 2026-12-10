import type { JSX } from "@solidjs/web";
import {
  diffSchemas,
  isDestructiveOp,
  pairsOfOwner,
  type SchemaOp,
  type SchemaSnapshot,
} from "@tessera/core";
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
 * issues that blocked it (`[]` on success), or `null` when the user declined a destructive change
 * or a fill. `migrationValues` (by field id, FS-05) fill entries without a value of fields the
 * change makes required; they're confirmed first.
 */
export type SchemaEdit = (
  title: string,
  next: SchemaSnapshot,
  success: string,
  options?: { migrationValues?: Record<string, unknown> },
) => Promise<string[] | null>;

const SchemaEditContext = createContext<SchemaEdit>();

/** What the confirmation of a destructive change says. */
interface Confirmation {
  title: string;
  /** What each `localized` switch does to existing content (docs/LOCALIZATION.md). */
  effects: string[];
  /** Other changes remove content (deleted fields, models, enumeration values). */
  removes: boolean;
  /** Some effects change existing content (the others, like deleting an inverse field, don't). */
  changes: boolean;
}

/**
 * What turning `localized` on or off does to the content of each field it changes: a field of
 * a model, a field inside a component (in shared blocks), or a component field.
 */
function localizedEffects(
  current: SchemaSnapshot,
  ops: SchemaOp[],
  defaultLanguage: string,
): { effects: string[]; toggles: SchemaOp[] } {
  const effects: string[] = [];
  const toggles: SchemaOp[] = [];
  for (const op of ops) {
    if (op.op !== "updateField" || op.patch.localized === undefined) continue;
    const model = current.models.find((candidate) => candidate.id === op.modelId);
    const field = model?.fields.find((candidate) => candidate.id === op.fieldId);
    if (!model || !field || field.localized === op.patch.localized) continue;
    toggles.push(op);
    const name = `${model.displayName} › ${field.displayName}`;
    const on = op.patch.localized;
    effects.push(
      field.type === "component"
        ? on
          ? `${name}: every locale gets its own copy of the blocks, with the values it hasn't translated filled in from its fallback, so nothing readers see changes. From then on each locale's blocks are edited separately.`
          : `${name}: ${defaultLanguage}'s blocks become every locale's. Other locales keep their translations of the blocks ${defaultLanguage} has too; blocks only present in other locales are dropped.`
        : model.kind === "component"
          ? on
            ? `${name}: in shared blocks, each block's value becomes ${defaultLanguage}'s; other locales show it as their fallback until they're translated.`
            : `${name}: in shared blocks, ${defaultLanguage}'s value becomes every locale's; other locales' translations are dropped.`
          : on
            ? `${name}: the value becomes ${defaultLanguage}'s; other locales show it as their fallback until they're translated.`
            : `${name}: ${defaultLanguage}'s value becomes every locale's; other locales' values are dropped.`,
    );
  }
  return { effects, toggles };
}

/**
 * Two-way references (docs/SCHEMA.md): what deleting one side of a pair does. Deleting an
 * inverse field removes no content, so it's listed here instead of counting as a removal.
 */
function inverseEffects(
  current: SchemaSnapshot,
  ops: SchemaOp[],
): { effects: string[]; harmless: SchemaOp[] } {
  const effects: string[] = [];
  const harmless: SchemaOp[] = [];
  for (const op of ops) {
    if (op.op !== "deleteField") continue;
    const model = current.models.find((candidate) => candidate.id === op.modelId);
    const field = model?.fields.find((candidate) => candidate.id === op.fieldId);
    if (!model || !field) continue;
    const name = `${model.displayName} › ${field.displayName}`;
    if (field.config?.inverseOf) {
      harmless.push(op);
      effects.push(
        `${name} is an inverse field: deleting it removes no content. The links stay on the entries that hold them, as a one-way reference.`,
      );
      continue;
    }
    for (const pair of pairsOfOwner(current, model.id, field.id)) {
      effects.push(
        `${name} is a two-way reference: its inverse field ${pair.inverseModel.displayName} › ${pair.inverse.displayName} is deleted with it.`,
      );
    }
  }
  return { effects, harmless };
}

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
  const confirm = createConfirm<Confirmation>();

  const edit: SchemaEdit = async (title, next, success, options) => {
    // Query data is a reactive store: unwrap both sides into plain objects, which the diff clones.
    const current = snapshot(workspace().snapshot);
    const after = snapshot(next);
    // Migration values ride on the ops that make their fields required.
    const fills = options?.migrationValues ?? {};
    const fillEffects: string[] = [];
    const ops = diffSchemas(current, after).map((op): SchemaOp => {
      if (op.op !== "addField" && op.op !== "updateField") return op;
      const fieldId = op.op === "addField" ? op.field.id : op.fieldId;
      const required = op.op === "addField" ? op.field.required : op.patch.required === true;
      if (!required || !(fieldId in fills)) return op;
      const model = after.models.find((candidate) => candidate.id === op.modelId);
      const field = model?.fields.find((candidate) => candidate.id === fieldId);
      const migrationValue = fills[fieldId];
      fillEffects.push(
        `${model?.displayName} › ${field?.displayName}: entries without a value get ${JSON.stringify(migrationValue)}, in every stage and locale.`,
      );
      return { ...op, migrationValue };
    });
    if (ops.length === 0) return [];
    const destructive = ops.some((op) => isDestructiveOp(op, current));
    const environment = workspace().environment;
    const { effects, toggles } = localizedEffects(
      current,
      ops,
      environment.locales.find((locale) => locale.code === environment.defaultLocale)
        ?.displayName ?? environment.defaultLocale,
    );
    const pairs = inverseEffects(current, ops);
    const removes = ops.some(
      (op) => !toggles.includes(op) && !pairs.harmless.includes(op) && isDestructiveOp(op, current),
    );
    if (
      (destructive || fillEffects.length > 0) &&
      !(await confirm({
        title,
        effects: [...effects, ...pairs.effects, ...fillEffects],
        removes,
        changes: effects.length + fillEffects.length > 0,
      }))
    ) {
      return null;
    }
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
        <AlertDialogContent<Confirmation>>
          {(state) => (
            <div class="flex flex-col gap-4">
              <AlertDialogTitle class="text-lg font-semibold">
                {state.payload?.title}?
              </AlertDialogTitle>
              <AlertDialogDescription class="text-sm text-muted">
                {state.payload?.changes
                  ? "Existing content changes in every stage (versions keep theirs)."
                  : ""}{" "}
                {state.payload?.removes !== false
                  ? "This change removes content from entries in every stage and locale."
                  : ""}{" "}
                It can't be undone.
              </AlertDialogDescription>
              <Show when={(state.payload?.effects.length ?? 0) > 0}>
                <ul class="m-0 flex list-disc flex-col gap-1.5 pl-5 text-sm text-muted">
                  <For each={state.payload?.effects}>{(effect) => <li>{effect}</li>}</For>
                </ul>
              </Show>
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
