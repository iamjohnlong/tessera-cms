import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { type FieldDef, isDeepEqual, type ModelDef } from "@tessera/core";
import { Badge, Button, SelectField } from "@tessera/ui";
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
  Timeline,
  TimelineConnector,
  TimelineDescription,
  TimelineItem,
  TimelineMarker,
  TimelineTitle,
} from "@ui-sdk/solid/timeline";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createEffect, createSignal, For, Loading, onCleanup, Show } from "solid-js";
import { Spinner } from "~/components/Spinner";
import { api, type Id } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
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
  saved: "All changes saved",
  pending: "Unsaved changes",
  saving: "Saving…",
  failed: "Not saved: check the highlighted fields",
} as const;

/**
 * The form for one entry in one locale: a field per model field, and Save draft, Publish,
 * Unpublish and Delete. A new entry (`entry` null) is created on its first save. The page and
 * the nested editor of a reference both use it; they decide what happens after creating or
 * deleting, and when the locale changes.
 */
export function EntryEditor(props: {
  model: ModelDef;
  entry: EntryView | null;
  locale: string;
  /** Shown before the title, e.g. a link back to the list. */
  breadcrumb?: JSX.Element;
  /** Extra actions before Delete, e.g. the preview. */
  actions?: JSX.Element;
  /** Shown next to each field's label, e.g. its comments. */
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

  return (
    <form
      class="flex min-w-0 flex-1 flex-col gap-4"
      aria-label={`${props.model.displayName} entry`}
      onSubmit={(event) => {
        event.preventDefault();
        void run(() => form.submit());
      }}
    >
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2">
          {props.breadcrumb}
          <h1 class="text-xl font-semibold">
            {props.entry || createdId() ? "Edit entry" : "New entry"}
          </h1>
          <Show when={props.entry}>
            <Badge tone={isPublished() ? "success" : "neutral"}>
              {isPublished() ? "PUBLISHED" : "DRAFT"}
            </Badge>
          </Show>
          <Show when={savedId()}>
            {(entryId) => (
              <PresenceAvatars
                entryId={entryId()}
                fieldName={(apiId) =>
                  props.model.fields.find((field) => field.apiId === apiId)?.displayName ?? apiId
                }
              />
            )}
          </Show>
          <Show when={autosaving()}>
            <span class="text-xs text-muted" role="status">
              {SAVE_STATE_LABELS[saveState()]}
            </span>
          </Show>
        </div>
        <div class="flex flex-wrap gap-2">
          {props.actions}
          <Show when={(props.entry || createdId()) && can("content:delete")}>
            <Button
              variant="destructive"
              disabled={busy()}
              data-agent-confirm="Deletes this entry, its published versions and every locale"
              onClick={() => void onDelete()}
            >
              Delete
            </Button>
          </Show>
          <Show when={isPublished() && can("content:publish")}>
            <Button variant="outline" disabled={busy()} onClick={() => void onUnpublish()}>
              Unpublish
            </Button>
          </Show>
          <Show when={canSave()} fallback={<Badge>read-only</Badge>}>
            <Button type="submit" variant="outline" disabled={busy()}>
              Save draft
            </Button>
            {/* Publishing saves the draft first. */}
            <Show when={can("content:publish")}>
              <Button variant="solid" disabled={busy()} onClick={() => void onPublish()}>
                Publish
              </Button>
            </Show>
          </Show>
        </div>
      </div>
      <Show when={workspace().environment.locales.length > 1}>
        <div class="w-64">
          <SelectField
            label="Locale"
            description="Localized fields hold a value per locale; the rest are shared."
            options={workspace().environment.locales.map((locale) => ({
              value: locale.code,
              label:
                props.entry && !props.entry.localizations.includes(locale.code)
                  ? `${locale.displayName} (not translated)`
                  : locale.displayName,
            }))}
            value={props.locale}
            onValueChange={(locale) => {
              if (locale) props.onLocaleChange(locale);
            }}
          />
        </div>
      </Show>
      <For
        each={props.model.fields}
        fallback={<p class="text-sm text-muted">This model has no fields yet.</p>}
      >
        {(field) => (
          // Focus inside a field is shared with the others who have the entry open.
          <div
            class="relative"
            onFocusIn={() => setFocusField(field.apiId)}
            onFocusOut={(event) => {
              const next = event.relatedTarget;
              if (!(next instanceof Node && event.currentTarget.contains(next))) {
                setFocusField(null);
              }
            }}
          >
            <div class="absolute top-0 right-0 flex items-center gap-2">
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
            </div>
            <FieldInput
              field={field}
              path={field.apiId}
              value={form.values()[field.apiId]}
              onValueChange={(next) => form.setValue(field.apiId, next)}
              errors={form.errors()}
              locale={props.locale}
            />
          </div>
        )}
      </For>
      <AlertDialog controller={confirmDelete.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <div class="flex flex-col gap-4">
            <AlertDialogTitle class="text-lg font-semibold">Delete this entry?</AlertDialogTitle>
            <AlertDialogDescription class="text-sm text-muted">
              Its drafts, published versions and every locale are removed.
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
    </form>
  );
}

export function EntryHistory(props: { entryId: Id<"entries"> }) {
  const versions = useQuery(() => convexQuery(api.entries.versions, { entryId: props.entryId }));
  return (
    <section aria-label="Versions">
      <h2 class="mb-3 text-sm font-semibold">Versions</h2>
      <Loading fallback={<Spinner />}>
        <Show
          when={versions.data.length > 0}
          fallback={<p class="text-xs text-muted">Published versions appear here.</p>}
        >
          <Timeline class="flex flex-col gap-3">
            <For each={versions.data}>
              {(version) => (
                <TimelineItem
                  value={`${version.revision}:${version.locale}`}
                  status="complete"
                  class="relative flex gap-2"
                >
                  <TimelineMarker />
                  <TimelineConnector />
                  <div class="flex flex-col">
                    <TimelineTitle class="text-sm">
                      Revision {version.revision} · {version.stage}
                    </TimelineTitle>
                    <TimelineDescription class="text-xs text-muted">
                      {/* "*" is the backend's document for fields that aren't localized. */}
                      {version.locale === "*" ? "Shared fields" : version.locale} ·{" "}
                      {new Date(version.createdAt).toLocaleString()}
                    </TimelineDescription>
                  </div>
                </TimelineItem>
              )}
            </For>
          </Timeline>
        </Show>
      </Loading>
      <h2 class="mt-6 mb-3 text-sm font-semibold">Draft history</h2>
      <Loading fallback={<Spinner />}>
        <DraftHistory entryId={props.entryId} />
      </Loading>
    </section>
  );
}

/** Who changed the draft and when: one snapshot per author per 5 minutes of editing. */
function DraftHistory(props: { entryId: Id<"entries"> }) {
  const history = useQuery(() => convexQuery(api.entries.draftHistory, { entryId: props.entryId }));
  const time = (at: number) =>
    new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return (
    <Show
      when={history.data.length > 0}
      fallback={<p class="text-xs text-muted">Saved drafts appear here.</p>}
    >
      <ul class="flex flex-col gap-2" aria-label="Draft history">
        <For each={history.data}>
          {(row) => (
            <li class="flex flex-col">
              <span class="text-sm">
                {row.byToken ? "API token" : (row.author ?? "Unknown user")}
              </span>
              <span class="text-xs text-muted">
                {row.locale} · {new Date(row.createdAt).toLocaleDateString()} {time(row.createdAt)}
                {row.updatedAt - row.createdAt >= 60_000 ? `–${time(row.updatedAt)}` : ""}
              </span>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}
