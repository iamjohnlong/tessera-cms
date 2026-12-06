import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { type FieldDef, isDeepEqual, type ModelDef } from "@tessera/core";
import { Badge, Button, Icon, StatusBadge } from "@tessera/ui";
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
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuShortcut,
  MenuTrigger,
} from "@ui-sdk/solid/menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createEffect, createSignal, For, Loading, onCleanup, Show } from "solid-js";
import { Spinner, SpinnerIcon } from "~/components/Spinner";
import { api, type Id } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { entryStatus } from "~/lib/status";
import { useWorkspace } from "~/lib/workspace";
import { ASSISTED_TYPES, AssistMenu } from "./AssistMenu";
import { FieldInput } from "./FieldInput";
import { type FormValues, toData, toFormValues } from "./formValues";
import { FieldPresence, PresenceAvatars, usePresence } from "./Presence";

export type EntryView = NonNullable<FunctionReturnType<typeof api.entries.get>>;

/** The entry's title field value, or "Untitled". */
export function entryTitle(model: ModelDef, data: Record<string, unknown> | undefined): string {
  const titleField = model.fields.find((field) => field.id === model.titleFieldId);
  const title = titleField ? data?.[titleField.apiId] : undefined;
  return typeof title === "string" && title ? title : "Untitled";
}

/** Loads an entry's draft in `locale`, then renders `children` with it. */
export function EntryLoader(props: {
  entryId: Id<"entries">;
  locale: string;
  children: (entry: EntryView) => JSX.Element;
}) {
  const draft = useQuery(() =>
    convexQuery(api.entries.get, { entryId: props.entryId, stage: "DRAFT", locale: props.locale }),
  );
  return (
    <Loading fallback={<Spinner />}>
      <Show
        when={draft.data}
        fallback={<p class="p-6 text-sm text-muted">This entry doesn't exist.</p>}
      >
        {(entry) => (
          // Keyed by the loaded entry and its locale, so the form starts over once the data for
          // another entry or locale has arrived (keying by the URL would remount while it loads).
          <For each={[`${entry().id}:${entry().locale}`]}>{() => props.children(entry())}</For>
        )}
      </Show>
    </Loading>
  );
}

/** How long editing must pause before the draft saves itself. */
const AUTOSAVE_DELAY_MS = 1500;

const SAVE_STATE_LABELS = {
  saved: "Saved",
  pending: "Unsaved changes",
  saving: "Saving…",
  failed: "Not saved: check the highlighted fields",
} as const;

/** Where the sticky bar sits, and how far below it the rich text toolbars stick. */
const LAYOUTS = {
  page: { bar: "top-12", stickyTop: "6.5rem" },
  sheet: { bar: "top-0", stickyTop: "3.5rem" },
};

/**
 * The form for one entry in one locale under a sticky bar: the live title, status and autosave
 * state, then Publish and a menu with Save draft, Unpublish, Copy ID and Delete. A new entry
 * (`entry` null) is created on its first save. The page and the nested editor of a reference
 * both use it; they decide what happens after creating or deleting, and when the locale changes.
 */
export function EntryEditor(props: {
  model: ModelDef;
  entry: EntryView | null;
  locale: string;
  /** A page below the app header (the default), or a sheet of its own. */
  layout?: keyof typeof LAYOUTS;
  /** Shown before the title, e.g. the model in a sheet. */
  breadcrumb?: JSX.Element;
  /** Extra actions in the bar before Publish, e.g. the star and the preview. */
  actions?: JSX.Element;
  /** Beside the fields, e.g. the entry's details, comments and history. */
  aside?: JSX.Element;
  /** At the end of the bar, e.g. a sheet's close button. */
  end?: JSX.Element;
  /** Shown in each field's label row, e.g. its comments. */
  fieldAddon?: (field: FieldDef) => JSX.Element;
  /** Called once a new entry's first save (and publish, when publishing) has succeeded. */
  onCreated: (entryId: Id<"entries">) => void | Promise<void>;
  onDeleted: () => void | Promise<void>;
  onLocaleChange: (locale: string) => void;
}) {
  const workspace = useWorkspace();
  const can = (permission: string) => workspace().permissions.some((held) => held === permission);
  // A new entry is created on its first save; an existing one is updated.
  const canSave = () => can(props.entry || createdId() ? "content:update" : "content:create");
  const create = useConvexMutation(api.entries.create);
  const update = useConvexMutation(api.entries.update);
  const publish = useConvexMutation(api.entries.publish);
  const unpublish = useConvexMutation(api.entries.unpublish);
  const remove = useConvexMutation(api.entries.remove);
  const confirmDelete = createConfirm();
  const [busy, setBusy] = createSignal(false);
  // A new entry is created on its first save, but `onCreated` runs only once the whole action
  // succeeds: the page then moves to the entry's URL, which remounts the editor and would drop
  // inline errors.
  const [createdId, setCreatedId] = createSignal<Id<"entries"> | null>(null);
  let reported = false;
  const layout = () => LAYOUTS[props.layout ?? "page"];

  const reportCreated = async () => {
    const entryId = createdId();
    if (props.entry || !entryId || reported) return;
    reported = true;
    await props.onCreated(entryId);
  };

  const form = createForm<FormValues>({
    defaultValues: toFormValues(props.model, workspace().snapshot, props.entry?.data ?? {}),
    onSubmit: async () => {
      if (!(await save())) return;
      toast("Draft saved");
      await reportCreated();
    },
  });

  const isPublished = () => props.entry?.documentInStages.includes("PUBLISHED") ?? false;

  /** Shows a failed save on its fields; a toast too, unless it was an autosave. */
  const reportError = (error: unknown, quiet = false) => {
    const appError = toAppError(error);
    const fieldErrors = fieldErrorsOf(appError);
    form.setErrors(fieldErrors);
    if (quiet) return;
    toast(
      appError.code === "VALIDATION_FAILED" || appError.code === "UNIQUE_VIOLATION"
        ? "Fix the highlighted fields"
        : "Something went wrong",
      { description: appError.message },
    );
  };

  // What the server holds for this locale, as of the last load or save. Updates send only the
  // fields that differ, so a localized value shown through a fallback locale isn't copied into
  // this locale on save.
  const loaded = toData(
    props.model,
    workspace().snapshot,
    toFormValues(props.model, workspace().snapshot, props.entry?.data ?? {}),
  );
  let savedData: Record<string, unknown> = "data" in loaded ? loaded.data : {};

  /** Whether the form holds something the server doesn't: changed or invalid values. */
  const isDirty = () => {
    const result = toData(props.model, workspace().snapshot, form.values());
    return (
      "errors" in result ||
      Object.entries(result.data).some(([key, value]) => !isDeepEqual(value, savedData[key]))
    );
  };

  const [saveState, setSaveState] = createSignal<"saved" | "pending" | "saving" | "failed">(
    "saved",
  );

  /** Saves the draft; returns the entry id, or null when the save failed. */
  const save = async (quiet = false): Promise<Id<"entries"> | null> => {
    const result = toData(props.model, workspace().snapshot, form.values());
    if ("errors" in result) {
      form.setErrors(result.errors);
      return null;
    }
    form.setErrors({});
    try {
      const existingId = props.entry?.id ?? createdId();
      if (existingId) {
        const changed = Object.fromEntries(
          Object.entries(result.data).filter(([key, value]) => !isDeepEqual(value, savedData[key])),
        );
        if (Object.keys(changed).length > 0) {
          await update({ entryId: existingId, locale: props.locale, data: changed });
          savedData = { ...savedData, ...changed };
        }
        if (!isDirty()) setSaveState("saved");
        return existingId;
      }
      const entryId = await create({
        environmentId: workspace().environment._id,
        modelApiId: props.model.apiId,
        locale: props.locale,
        data: result.data,
      });
      setCreatedId(entryId);
      savedData = result.data;
      return entryId;
    } catch (error) {
      reportError(error, quiet);
      return null;
    }
  };

  // Autosave: a saved entry's draft is saved once editing pauses, and when the editor closes.
  // A new entry waits for its first explicit save, so typing doesn't create entries.
  const savedId = () => props.entry?.id ?? createdId();
  const setFocusField = usePresence(savedId);
  const autosaving = () => Boolean(props.entry || createdId()) && canSave();
  const autosave = async () => {
    if (busy()) return;
    if (!isDirty()) {
      setSaveState("saved");
      return;
    }
    setSaveState("saving");
    if (!(await save(true))) setSaveState("failed");
  };
  createEffect(
    () => (autosaving() ? form.values() : null),
    (values) => {
      if (!values || !isDirty()) return;
      setSaveState("pending");
      const timer = window.setTimeout(() => void autosave(), AUTOSAVE_DELAY_MS);
      return () => window.clearTimeout(timer);
    },
  );
  onCleanup(() => {
    if (autosaving() && isDirty()) void save(true);
  });

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  const onPublish = () =>
    run(async () => {
      const entryId = await save();
      if (!entryId) return;
      try {
        await publish({ entryId });
        toast("Published");
        await reportCreated();
      } catch (error) {
        reportError(error);
      }
    });

  const onUnpublish = () =>
    run(async () => {
      const entry = props.entry;
      if (!entry) return;
      try {
        await unpublish({ entryId: entry.id });
        toast("Unpublished");
      } catch (error) {
        reportError(error);
      }
    });

  const onDelete = () =>
    run(async () => {
      const entryId = props.entry?.id ?? createdId();
      if (!entryId || !(await confirmDelete())) return;
      try {
        await remove({ entryId });
        toast("Entry deleted");
        await props.onDeleted();
      } catch (error) {
        reportError(error);
      }
    });

  // The title as it's typed; a new entry is "New entry" until it has one.
  const title = () => {
    const typed = entryTitle(props.model, form.values());
    return typed === "Untitled" && !savedId() ? "New entry" : typed;
  };

  return (
    <div class="flex min-w-0 flex-1 flex-col" style={{ "--editor-sticky-top": layout().stickyTop }}>
      <div
        class={`sticky z-10 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface/85 px-5 backdrop-blur-md sm:px-8 ${layout().bar}`}
      >
        <div class="flex min-w-0 flex-1 items-center gap-2.5">
          {props.breadcrumb}
          <h1 class="min-w-0 truncate text-[0.9375rem] font-semibold tracking-tight">{title()}</h1>
          <Show when={savedId()}>
            <StatusBadge
              status={props.entry ? entryStatus(props.entry) : "draft"}
              title={
                props.entry && entryStatus(props.entry) === "changed"
                  ? "Published, with newer draft changes"
                  : undefined
              }
            />
          </Show>
          <Show when={autosaving()}>
            <span
              role="status"
              class={`hidden shrink-0 items-center gap-1 text-xs sm:flex ${
                saveState() === "failed" ? "text-red-600 dark:text-red-400" : "text-muted"
              }`}
            >
              <Show when={saveState() === "saving"}>
                <SpinnerIcon class="size-3" />
              </Show>
              <Show when={saveState() === "saved"}>
                <Icon name="check" class="size-3" />
              </Show>
              {SAVE_STATE_LABELS[saveState()]}
            </span>
          </Show>
          <Show when={!canSave()}>
            <Badge>Read-only</Badge>
          </Show>
        </div>
        <div class="flex shrink-0 items-center gap-1.5">
          <Show when={savedId()}>
            {(entryId) => (
              <span class="mr-1 hidden md:flex">
                <PresenceAvatars
                  entryId={entryId()}
                  fieldName={(apiId) =>
                    props.model.fields.find((field) => field.apiId === apiId)?.displayName ?? apiId
                  }
                />
              </span>
            )}
          </Show>
          {props.actions}
          {/* A new entry doesn't autosave: its first save is explicit. */}
          <Show when={!savedId() && canSave()}>
            <Button disabled={busy()} onClick={() => void run(() => form.submit())}>
              Save draft
            </Button>
          </Show>
          {/* Publishing saves the draft first. */}
          <Show when={canSave() && can("content:publish")}>
            <Button variant="solid" disabled={busy()} onClick={() => void onPublish()}>
              Publish
            </Button>
          </Show>
          <Show when={savedId()}>
            {(entryId) => (
              <Menu>
                <MenuTrigger
                  data-variant="ghost"
                  data-icon-only=""
                  aria-label="More entry actions"
                  title="More actions"
                >
                  <Icon name="ellipsis" />
                </MenuTrigger>
                <MenuContent align="end" class="min-w-48">
                  <Show when={canSave()}>
                    <MenuItem disabled={busy()} onSelect={() => void run(() => form.submit())}>
                      <MenuItemIcon>
                        <Icon name="check" />
                      </MenuItemIcon>
                      Save draft
                      <MenuShortcut>⌘S</MenuShortcut>
                    </MenuItem>
                  </Show>
                  <Show when={isPublished() && can("content:publish")}>
                    <MenuItem disabled={busy()} onSelect={() => void onUnpublish()}>
                      <MenuItemIcon>
                        <Icon name="eye" />
                      </MenuItemIcon>
                      Unpublish
                    </MenuItem>
                  </Show>
                  <MenuItem
                    onSelect={() =>
                      void navigator.clipboard
                        .writeText(entryId())
                        .then(() => toast("Entry ID copied", { description: entryId() }))
                    }
                  >
                    <MenuItemIcon>
                      <Icon name="copy" />
                    </MenuItemIcon>
                    Copy ID
                  </MenuItem>
                  <Show when={can("content:delete")}>
                    <MenuSeparator />
                    <MenuItem
                      class="text-red-600 dark:text-red-400"
                      disabled={busy()}
                      data-agent-confirm="Deletes this entry, its published versions and every locale"
                      onSelect={() => void onDelete()}
                    >
                      <MenuItemIcon>
                        <Icon name="trash" />
                      </MenuItemIcon>
                      Delete entry
                    </MenuItem>
                  </Show>
                </MenuContent>
              </Menu>
            )}
          </Show>
          {props.end}
        </div>
      </div>
      <div class="flex flex-col items-start gap-8 px-5 pt-7 pb-16 sm:px-8 lg:flex-row lg:justify-center">
        <form
          class="flex w-full max-w-[45rem] min-w-0 flex-1 flex-col gap-6"
          aria-label={`${props.model.displayName} entry`}
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => form.submit());
          }}
          onKeyDown={(event) => {
            // ⌘S / Ctrl+S saves the draft, as the menu's shortcut says.
            if (event.key !== "s" || !(event.metaKey || event.ctrlKey)) return;
            event.preventDefault();
            if (canSave() && !busy()) void run(() => form.submit());
          }}
        >
          <Show when={workspace().environment.locales.length > 1}>
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <Select<string>
                value={props.locale}
                onValueChange={(locale) => {
                  if (locale) props.onLocaleChange(locale as string);
                }}
                itemToLabel={(code) =>
                  workspace().environment.locales.find((locale) => locale.code === code)
                    ?.displayName ?? String(code)
                }
              >
                <SelectTrigger
                  aria-label="Locale"
                  class="h-8 w-auto min-w-40 justify-start gap-2 text-[0.8125rem]"
                >
                  <Icon name="globe" class="size-3.5 text-muted" />
                  <SelectValue />
                  <Icon name="chevronsUpDown" class="ml-auto size-3.5 text-muted" />
                </SelectTrigger>
                <SelectContent>
                  <For each={workspace().environment.locales}>
                    {(locale) => (
                      <SelectItem value={locale.code}>
                        {locale.displayName}
                        <Show
                          when={props.entry && !props.entry.localizations.includes(locale.code)}
                        >
                          <span class="ml-2 text-xs text-muted">Not translated</span>
                        </Show>
                      </SelectItem>
                    )}
                  </For>
                </SelectContent>
              </Select>
              <span class="flex items-center gap-1 text-xs text-muted">
                Fields marked
                <Icon name="globe" class="size-3" label="localized" />
                hold a value per locale; the rest are shared.
              </span>
            </div>
          </Show>
          <For
            each={props.model.fields}
            fallback={
              <p class="rounded-lg border border-dashed border-zinc-300 p-8 text-center text-sm text-muted dark:border-zinc-700">
                This model has no fields yet.
              </p>
            }
          >
            {(field) => (
              // Focus inside a field is shared with the others who have the entry open; hover
              // and focus reveal its actions.
              <div
                class="group/field"
                onFocusIn={() => setFocusField(field.apiId)}
                onFocusOut={(event) => {
                  const next = event.relatedTarget;
                  if (!(next instanceof Node && event.currentTarget.contains(next))) {
                    setFocusField(null);
                  }
                }}
              >
                <FieldInput
                  field={field}
                  path={field.apiId}
                  value={form.values()[field.apiId]}
                  onValueChange={(next) => form.setValue(field.apiId, next)}
                  errors={form.errors()}
                  locale={props.locale}
                  addon={
                    <>
                      <Show when={savedId()}>
                        {(entryId) => <FieldPresence entryId={entryId()} field={field.apiId} />}
                      </Show>
                      <Show when={ASSISTED_TYPES[field.type] && canSave()}>
                        <AssistMenu
                          model={props.model}
                          field={field}
                          value={form.values()[field.apiId]}
                          values={() => form.values()}
                          locale={props.locale}
                          onUse={(value) => form.setValue(field.apiId, value)}
                        />
                      </Show>
                      {props.fieldAddon?.(field)}
                    </>
                  }
                />
              </div>
            )}
          </For>
        </form>
        {props.aside}
      </div>
      <AlertDialog controller={confirmDelete.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <div class="flex flex-col gap-4">
            <AlertDialogTitle class="text-base font-semibold">Delete this entry?</AlertDialogTitle>
            <AlertDialogDescription class="text-sm text-muted">
              “{title()}”, its drafts, published versions and every locale are removed. This can't
              be undone.
            </AlertDialogDescription>
            <div class="flex justify-end gap-2">
              <AlertDialogClose>Cancel</AlertDialogClose>
              <AlertDialogClose data-variant="destructive" value="confirm">
                Delete entry
              </AlertDialogClose>
            </div>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
