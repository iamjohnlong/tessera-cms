import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera/convex-solid";
import type { FieldDef } from "@tessera/core";
import { Button, CheckboxControl, Skeleton } from "@tessera/ui";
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
import { useWorkspace } from "~/lib/workspace";
import type { LocaleStatusRow } from "./LocalePublishing";

export type CopyMode = "fill" | "overwrite";

const MODES: { mode: CopyMode; label: string }[] = [
  { mode: "fill", label: "Only fill empty values" },
  { mode: "overwrite", label: "Overwrite" },
];

/**
 * Confirms copying `fields` from the default locale into the other locales: which locales,
 * whether existing values are kept or overwritten, and what that does in each locale.
 * `onConfirm` gets the mode and the chosen locales.
 */
export function CopyToLocalesDialog(props: {
  entryId: Id<"entries">;
  fields: FieldDef[];
  mode: CopyMode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (mode: CopyMode, locales: string[]) => Promise<void>;
}) {
  const workspace = useWorkspace();
  const language = () =>
    workspace().environment.locales.find(
      (locale) => locale.code === workspace().environment.defaultLocale,
    )?.displayName ?? workspace().environment.defaultLocale;
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent class="w-full max-w-md gap-0 p-0">
        <header class="flex flex-col gap-1 px-5 pt-5 pb-4">
          <DialogTitle class="text-base font-semibold">
            {props.fields.length === 1
              ? `Copy ${props.fields[0]?.displayName} to all locales`
              : "Copy all fields to every locale"}
          </DialogTitle>
          <DialogDescription class="text-[0.8125rem] text-muted">
            Writes the {language()} value{props.fields.length === 1 ? "" : "s"} into the other
            locales' drafts. Unsaved changes are saved first.
          </DialogDescription>
        </header>
        <Loading fallback={<Skeleton class="mx-5 mb-5 h-24" />}>
          <CopyChoice {...props} />
        </Loading>
      </DialogContent>
    </Dialog>
  );
}

/** The dialog's body; created when it opens, so the choice starts over each time. */
function CopyChoice(props: Parameters<typeof CopyToLocalesDialog>[0]) {
  const rows = useQuery(() =>
    convexQuery(api.localization.localeStatus, { entryId: props.entryId }),
  );
  return <Show when={rows.data}>{(data) => <CopyChoiceList {...props} rows={data()} />}</Show>;
}

/** The target locales and the mode, once the locales' values are known. */
function CopyChoiceList(
  props: Parameters<typeof CopyToLocalesDialog>[0] & { rows: LocaleStatusRow[] },
) {
  const workspace = useWorkspace();
  const defaultLocale = () => workspace().environment.defaultLocale;
  const targets = () => props.rows.filter((row) => row.locale !== defaultLocale());
  const [mode, setMode] = createSignal(props.mode);
  const [checked, setChecked] = createSignal(targets().map((row) => row.locale));
  const [busy, setBusy] = createSignal(false);
  const nameOf = (code: string) =>
    workspace().environment.locales.find((locale) => locale.code === code)?.displayName ?? code;
  /**
   * The values `row`'s locale has of its own among `fields`: a localized field's (by apiId),
   * and each localized inner value of a shared one's blocks (by item id and inner field).
   */
  const ownValues = (row: LocaleStatusRow | undefined) =>
    props.fields.flatMap((field) =>
      field.localized
        ? row?.translated.includes(field.apiId)
          ? [field.apiId]
          : []
        : (row?.translatedInner.find((inner) => inner.field === field.apiId)?.keys ?? []),
    );
  // Fields without a value in the default locale have nothing to copy.
  const sourceValues = () => ownValues(props.rows.find((row) => row.locale === defaultLocale()));
  const sourced = () =>
    props.fields.filter((field) =>
      field.localized
        ? sourceValues().includes(field.apiId)
        : props.rows
            .find((row) => row.locale === defaultLocale())
            ?.translatedInner.some((inner) => inner.field === field.apiId && inner.keys.length > 0),
    );
  /** What copying does in a locale: values it fills, and values it replaces or keeps. */
  const effect = (row: LocaleStatusRow) => {
    const held = ownValues(row);
    const existing = sourceValues().filter((value) => held.includes(value)).length;
    const empty = sourceValues().length - existing;
    const single = sourceValues().length === 1;
    if (mode() === "overwrite" && existing > 0) {
      return single
        ? "Replaces its value"
        : `Replaces ${existing} value${existing === 1 ? "" : "s"}${empty > 0 ? `, fills ${empty}` : ""}`;
    }
    if (empty === 0) return single ? "Has a value: kept" : "Every value kept";
    return single
      ? "Fills it"
      : `Fills ${empty} value${empty === 1 ? "" : "s"}${existing > 0 ? `, keeps ${existing}` : ""}`;
  };
  const overwrites = (row: LocaleStatusRow) =>
    mode() === "overwrite" && sourceValues().some((value) => ownValues(row).includes(value));
  const confirm = async () => {
    setBusy(true);
    try {
      await props.onConfirm(mode(), checked());
      props.onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div class="flex flex-col gap-3 px-5 pb-4">
        <fieldset
          class="m-0 flex w-fit rounded-md border-0 p-0 ring-1 ring-line ring-inset"
          aria-label="Existing values"
        >
          <For each={MODES}>
            {(option) => (
              <button
                type="button"
                aria-pressed={mode() === option.mode ? "true" : "false"}
                class="inline-flex h-7 items-center px-2.5 text-xs font-medium text-muted transition-colors first:rounded-l-md last:rounded-r-md aria-pressed:bg-brand-soft aria-pressed:text-brand"
                onClick={() => setMode(option.mode)}
              >
                {option.label}
              </button>
            )}
          </For>
        </fieldset>
        <Show when={sourced().length < props.fields.length}>
          <p class="m-0 text-xs text-muted">
            {props.fields.length === 1
              ? `It has no ${nameOf(defaultLocale())} value, so there's nothing to copy.`
              : `${props.fields.length - sourced().length} of ${props.fields.length} fields have no ${nameOf(defaultLocale())} value and are skipped.`}
          </p>
        </Show>
      </div>
      <ul
        class="m-0 flex list-none flex-col divide-y divide-line border-y border-line p-0"
        aria-label="Locales"
      >
        <For each={targets()}>
          {(row) => (
            <li class="flex items-center gap-3 px-5 py-2.5">
              <CheckboxControl
                label={`Copy to ${nameOf(row.locale)}`}
                checked={checked().includes(row.locale)}
                onCheckedChange={(next) =>
                  setChecked(
                    next
                      ? [...checked(), row.locale]
                      : checked().filter((code) => code !== row.locale),
                  )
                }
              />
              <span class="min-w-0 flex-1 truncate text-sm">
                {nameOf(row.locale)}
                <span class="ml-2 font-mono text-[11px] text-muted uppercase">{row.locale}</span>
              </span>
              <span
                class={`shrink-0 text-xs ${overwrites(row) ? "text-amber-700 dark:text-amber-300" : "text-muted"}`}
              >
                {effect(row)}
              </span>
            </li>
          )}
        </For>
      </ul>
      <footer class="flex items-center justify-end gap-2 px-5 py-3.5">
        <DialogClose>Cancel</DialogClose>
        <Button
          variant="solid"
          disabled={busy() || checked().length === 0 || sourced().length === 0}
          onClick={() => void confirm()}
        >
          {checked().length === 1
            ? `Copy to ${nameOf(checked()[0] ?? "")}`
            : `Copy to ${checked().length} locales`}
        </Button>
      </footer>
    </>
  );
}
