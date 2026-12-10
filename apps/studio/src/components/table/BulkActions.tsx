import { useConvexMutation } from "@tessera/convex-solid";
import type { FieldDef, ModelDef } from "@tessera/core";
import {
  Button,
  Icon,
  IconButton,
  NumberField,
  SelectField,
  SwitchField,
  TextField,
} from "@tessera/ui";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm,
} from "@ui-sdk/solid/alert-dialog";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/solid/popover";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionArgs } from "convex/server";
import { createSignal, Match, Show, Switch } from "solid-js";
import { RunAgentButton } from "~/components/agents/RunAgentDialog";
import { BulkAppActions } from "~/components/apps/AppLocations";
import { BulkDuplicateButton } from "~/components/entries/BulkDuplicate";
import { AddToReleaseButton } from "~/components/publishing/AddToReleaseDialog";
import { BulkStageActions } from "~/components/stages/BulkStageActions";
import { BulkTranslationFiles } from "~/components/translations/TranslationFiles";
import { toastMovedToTrash } from "~/components/trash/trashToast";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { inlineKindOf, useEnumLabels } from "./cells";

type BulkAction = FunctionArgs<typeof api.entries.bulk>["action"];

/** The server takes this many entries per call. */
const CHUNK = 50;

const DONE: Record<BulkAction["type"], string> = {
  publish: "Published",
  unpublish: "Unpublished",
  delete: "Deleted",
  set: "Updated",
};

/**
 * Actions on the selected entries: publish, unpublish, set a field, delete. Entries that fail
 * stay selected, and the toast says why. The bar floats at the bottom of the page while rows
 * are selected; place it last in the page column.
 */
export function BulkActions(props: {
  model: ModelDef;
  locale: string;
  selectedIds: Id<"entries">[];
  onDone: (failedIds: Id<"entries">[]) => void;
}) {
  const workspace = useWorkspace();
  const bulk = useConvexMutation(api.entries.bulk);
  const restoreTrashed = useConvexMutation(api.trash.restore);
  const confirmDelete = createConfirm<number>();
  const [busy, setBusy] = createSignal(false);

  const run = async (action: BulkAction) => {
    setBusy(true);
    const ids = props.selectedIds;
    const failed: { entryId: Id<"entries">; message: string }[] = [];
    const done: Id<"entries">[] = [];
    try {
      for (let start = 0; start < ids.length; start += CHUNK) {
        const result = await bulk({ entryIds: ids.slice(start, start + CHUNK), action });
        done.push(...result.succeeded);
        failed.push(...result.failed);
      }
      const [first] = failed;
      const succeeded = done.length;
      // Deleted entries are in the trash: the toast offers Undo (components/trash).
      if (action.type === "delete" && failed.length === 0) toastMovedToTrash(done, restoreTrashed);
      else
        toast(
          `${DONE[action.type]} ${succeeded} ${succeeded === 1 ? "entry" : "entries"}${failed.length > 0 ? `, ${failed.length} failed` : ""}`,
          first ? { description: first.message } : undefined,
        );
      props.onDone(failed.map((item) => item.entryId));
      return true;
    } catch (error) {
      toast("Something went wrong", { description: toAppError(error).message });
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    // A zero-height sticky rail: the bar hangs below it, so it rides above the bottom edge
    // while the list scrolls and rests under the list when the list is short.
    <div class="pointer-events-none sticky bottom-[4.5rem] z-30 -mt-3 flex h-0 items-start justify-center">
      <section
        class="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-0.5 rounded-xl border border-line bg-surface p-1.5 pl-3 text-[0.8125rem] shadow-lg ring-1 ring-black/5 dark:ring-white/5"
        aria-label="Bulk actions"
      >
        <span class="flex shrink-0 items-center gap-1.5 pr-1 font-medium whitespace-nowrap">
          <span class="min-w-5 rounded-md bg-brand-soft px-1.5 text-center text-xs leading-5 text-brand tabular-nums">
            {props.selectedIds.length}
          </span>
          selected
        </span>
        <span aria-hidden="true" class="mx-1 h-5 w-px shrink-0 bg-line" />
        <Show when={workspace().permissions.includes("content:publish")}>
          {/* Stages: Publish/Unpublish, with a stage menu when there are custom stages. */}
          <BulkStageActions disabled={busy()} onRun={(action) => void run(action)} />
          {/* Releases: add the selection to a release (components/publishing). */}
          <AddToReleaseButton entryIds={props.selectedIds} disabled={busy()} />
        </Show>
        <Show when={workspace().permissions.includes("content:update")}>
          <SetFieldControl
            model={props.model}
            locale={props.locale}
            disabled={busy()}
            onSet={run}
          />
          {/* Content agents: suggestions for the selection (components/agents). */}
          <RunAgentButton
            modelApiId={props.model.apiId}
            entryIds={props.selectedIds}
            disabled={busy()}
          />
        </Show>
        {/* Translation files: export the selection, import a file (components/translations). */}
        <BulkTranslationFiles
          modelApiId={props.model.apiId}
          locale={props.locale}
          entryIds={props.selectedIds}
          disabled={busy()}
        />
        <BulkDuplicateButton
          model={props.model}
          selectedIds={props.selectedIds}
          disabled={busy()}
          onDone={props.onDone}
        />
        {/* Apps' bulk actions (components/apps, docs/APPS.md). */}
        <BulkAppActions
          model={props.model}
          locale={props.locale}
          selectedIds={props.selectedIds}
          disabled={busy()}
        />
        <Show when={workspace().permissions.includes("content:delete")}>
          <Button
            variant="ghost"
            size="sm"
            class="text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
            disabled={busy()}
            onClick={() =>
              void confirmDelete(props.selectedIds.length).then((confirmed) => {
                if (confirmed) void run({ type: "delete" });
              })
            }
          >
            <Icon name="trash" class="size-3.5" />
            Delete
          </Button>
        </Show>
        <span aria-hidden="true" class="mx-1 h-5 w-px shrink-0 bg-line" />
        <IconButton
          icon="x"
          variant="ghost"
          size="sm"
          label="Clear selection"
          disabled={busy()}
          onClick={() => props.onDone([])}
        />
        <AlertDialog controller={confirmDelete.controller}>
          <AlertDialogBackdrop />
          <AlertDialogContent<number>>
            {(state) => (
              <div class="flex flex-col gap-4">
                <AlertDialogTitle class="text-lg font-semibold">
                  Delete {state.payload} {state.payload === 1 ? "entry" : "entries"}?
                </AlertDialogTitle>
                <AlertDialogDescription class="text-sm text-muted">
                  They move to the trash with every locale, published or not, until restored or
                  purged.
                </AlertDialogDescription>
                <div class="flex justify-end gap-2">
                  <AlertDialogClose>Cancel</AlertDialogClose>
                  <AlertDialogClose data-variant="destructive" value="confirm">
                    Delete entries
                  </AlertDialogClose>
                </div>
              </div>
            )}
          </AlertDialogContent>
        </AlertDialog>
      </section>
    </div>
  );
}

/** Sets one simple field to the same value on every selected entry's draft. */
function SetFieldControl(props: {
  model: ModelDef;
  locale: string;
  disabled: boolean;
  onSet: (action: BulkAction) => Promise<boolean>;
}) {
  const enums = useEnumLabels();
  const [open, setOpen] = createSignal(false);
  const [fieldId, setFieldId] = createSignal<string | null>(null);
  const [value, setValue] = createSignal<unknown>(null);
  const fields = () => props.model.fields.filter((field) => inlineKindOf(field) !== undefined);
  const field = (): FieldDef | undefined =>
    fields().find((candidate) => candidate.id === fieldId());
  const kind = () => {
    const current = field();
    return current ? inlineKindOf(current) : undefined;
  };
  const number = () => {
    const current = value();
    return typeof current === "number" ? current : null;
  };
  const text = () => {
    const current = value();
    return typeof current === "string" ? current : null;
  };

  return (
    <Popover
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          setFieldId(fields()[0]?.id ?? null);
          setValue(null);
        }
        setOpen(next);
      }}
    >
      <PopoverTrigger data-variant="ghost" data-size="sm" disabled={props.disabled}>
        <Icon name="pencil" class="size-3.5" />
        Set field…
      </PopoverTrigger>
      <PopoverContent class="flex w-80 flex-col gap-3">
        <PopoverTitle class="text-[0.8125rem] font-semibold">
          Set a field on the selected entries
        </PopoverTitle>
        <SelectField
          label="Field"
          options={fields().map((candidate) => ({
            value: candidate.id,
            label: candidate.displayName,
          }))}
          value={fieldId()}
          onValueChange={(id) => {
            setFieldId(id);
            setValue(null);
          }}
        />
        <Switch>
          <Match when={kind() === "boolean"}>
            <SwitchField label="Value" checked={value() === true} onCheckedChange={setValue} />
          </Match>
          <Match when={kind() === "number"}>
            <NumberField label="Value" value={number()} onValueChange={setValue} />
          </Match>
          <Match when={kind() === "enum"}>
            <SelectField
              label="Value"
              options={(() => {
                const current = field();
                return current
                  ? enums(current).values.map((item) => ({
                      value: item.apiId,
                      label: item.displayName,
                    }))
                  : [];
              })()}
              value={text()}
              onValueChange={setValue}
            />
          </Match>
          <Match when={kind()}>
            <TextField
              label={kind() === "date" ? "Value (YYYY-MM-DD)" : "Value"}
              description="Leave empty to clear the field."
              value={text() ?? ""}
              onValueChange={setValue}
            />
          </Match>
        </Switch>
        <Show when={field()?.localized}>
          <p class="m-0 text-xs text-muted">Localized: sets the {props.locale} value.</p>
        </Show>
        <div class="flex justify-end gap-2 border-t border-line pt-3">
          <PopoverClose class="h-7 px-2.5 text-xs">Cancel</PopoverClose>
          <Button
            variant="solid"
            size="sm"
            disabled={!field()}
            onClick={() => {
              const current = field();
              if (!current) return;
              const next = value() === "" ? null : value();
              void props
                .onSet({
                  type: "set",
                  locale: props.locale,
                  field: current.apiId,
                  value: kind() === "boolean" ? next === true : next,
                })
                .then((ok) => {
                  if (ok) setOpen(false);
                });
            }}
          >
            Apply to selected
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
