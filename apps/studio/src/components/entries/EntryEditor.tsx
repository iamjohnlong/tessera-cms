import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { type FieldDef, type FieldType, isDeepEqual, type ModelDef } from "@tessera/core";
import {
  Badge,
  Button,
  DateField,
  DateTimeField,
  MultiSelectField,
  NumberField,
  SelectField,
  SwitchField,
  TextAreaField,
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
  Timeline,
  TimelineConnector,
  TimelineDescription,
  TimelineItem,
  TimelineMarker,
  TimelineTitle,
} from "@ui-sdk/solid/timeline";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createSignal, For, Loading, Match, Show, Switch } from "solid-js";
import { AssetField } from "~/components/assets/AssetField";
import { RichTextEditor } from "~/components/richtext/RichTextEditor";
import { Spinner } from "~/components/Spinner";
import { api, type Id } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { createForm, type FormErrors } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import { ReferenceField } from "./ReferenceField";

export type EntryView = NonNullable<FunctionReturnType<typeof api.entries.get>>;

/** How a field is edited. Structured types without an editor of their own use raw JSON. */
type Widget =
  | "text"
  | "textarea"
  | "number"
  | "switch"
  | "date"
  | "datetime"
  | "enum"
  | "reference"
  | "asset"
  | "richText"
  | "json";

const WIDGETS: Record<FieldType, Widget> = {
  string: "text",
  slug: "text",
  email: "text",
  url: "text",
  color: "text",
  text: "textarea",
  markdown: "textarea",
  int: "number",
  float: "number",
  boolean: "switch",
  date: "date",
  datetime: "datetime",
  enum: "enum",
  richText: "richText",
  json: "json",
  location: "json",
  reference: "reference",
  asset: "asset",
  component: "json",
};

/** References, assets and enums edit lists themselves; other lists are edited as JSON. */
const LIST_WIDGETS: Partial<Record<FieldType, true>> = { enum: true, reference: true, asset: true };
const widgetOf = (field: FieldDef): Widget =>
  field.list && !LIST_WIDGETS[field.type] ? "json" : WIDGETS[field.type];

type FormValues = Record<string, unknown>;

/** API data → form values: JSON widgets hold their text, empty strings stand in for null. */
function toFormValues(model: ModelDef, data: Record<string, unknown>): FormValues {
  const values: FormValues = {};
  for (const field of model.fields) {
    const value = data[field.apiId] ?? null;
    switch (widgetOf(field)) {
      case "json":
        values[field.apiId] = value === null ? "" : JSON.stringify(value, null, 2);
        break;
      case "text":
      case "textarea":
        values[field.apiId] = value ?? "";
        break;
      case "switch":
        values[field.apiId] = value ?? false;
        break;
      case "enum":
      case "reference":
      case "asset":
        values[field.apiId] = value ?? (field.list ? [] : null);
        break;
      default:
        values[field.apiId] = value;
    }
  }
  return values;
}

/** Form values → API data; fails with field errors for JSON that doesn't parse. */
function toData(
  model: ModelDef,
  values: FormValues,
): { data: Record<string, unknown> } | { errors: FormErrors } {
  const data: Record<string, unknown> = {};
  const errors: FormErrors = {};
  for (const field of model.fields) {
    const value = values[field.apiId];
    const widget = widgetOf(field);
    if (widget === "json" && typeof value === "string") {
      if (!value.trim()) {
        data[field.apiId] = null;
        continue;
      }
      try {
        data[field.apiId] = JSON.parse(value);
      } catch {
        errors[field.apiId] = "Not valid JSON";
      }
    } else if ((widget === "text" || widget === "textarea") && value === "") {
      data[field.apiId] = null;
    } else {
      data[field.apiId] = value;
    }
  }
  return Object.keys(errors).length > 0 ? { errors } : { data };
}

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
  /** Called once a new entry's first save (and publish, when publishing) has succeeded. */
  onCreated: (entryId: Id<"entries">) => void | Promise<void>;
  onDeleted: () => void | Promise<void>;
  onLocaleChange: (locale: string) => void;
}) {
  const workspace = useWorkspace();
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
    defaultValues: toFormValues(props.model, props.entry?.data ?? {}),
    onSubmit: async () => {
      if (!(await save())) return;
      toast("Draft saved");
      await reportCreated();
    },
  });

  const isPublished = () => props.entry?.documentInStages.includes("PUBLISHED") ?? false;

  const reportError = (error: unknown) => {
    const appError = toAppError(error);
    const fieldErrors = fieldErrorsOf(appError);
    form.setErrors(fieldErrors);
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
  const loaded = toData(props.model, toFormValues(props.model, props.entry?.data ?? {}));
  let savedData: Record<string, unknown> = "data" in loaded ? loaded.data : {};

  /** Saves the draft; returns the entry id, or null when the save failed. */
  const save = async (): Promise<Id<"entries"> | null> => {
    const result = toData(props.model, form.values());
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
      reportError(error);
      return null;
    }
  };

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

  const enumOptions = (field: FieldDef) =>
    workspace()
      .snapshot.enumerations.find((e) => e.id === field.config?.enumerationId)
      ?.values.map((value) => ({ value: value.apiId, label: value.displayName })) ?? [];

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
        </div>
        <div class="flex flex-wrap gap-2">
          {props.actions}
          <Show when={props.entry || createdId()}>
            <Button variant="destructive" disabled={busy()} onClick={() => void onDelete()}>
              Delete
            </Button>
          </Show>
          <Show when={isPublished()}>
            <Button variant="outline" disabled={busy()} onClick={() => void onUnpublish()}>
              Unpublish
            </Button>
          </Show>
          <Button type="submit" variant="outline" disabled={busy()}>
            Save draft
          </Button>
          <Button variant="solid" disabled={busy()} onClick={() => void onPublish()}>
            Publish
          </Button>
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
        {(field) => {
          const common = () => ({
            label: field.displayName,
            name: field.apiId,
            required: field.required,
            error: form.errors()[field.apiId],
            description: field.description,
          });
          const value = () => form.values()[field.apiId];
          return (
            <Switch>
              <Match when={widgetOf(field) === "text"}>
                <TextField
                  {...common()}
                  value={String(value() ?? "")}
                  onValueChange={(next) => form.setValue(field.apiId, next)}
                />
              </Match>
              <Match when={widgetOf(field) === "textarea"}>
                <TextAreaField
                  {...common()}
                  value={String(value() ?? "")}
                  onValueChange={(next) => form.setValue(field.apiId, next)}
                />
              </Match>
              <Match when={widgetOf(field) === "number"}>
                <NumberField
                  {...common()}
                  step={field.type === "int" ? 1 : undefined}
                  value={typeof value() === "number" ? (value() as number) : null}
                  onValueChange={(next) => form.setValue(field.apiId, next)}
                />
              </Match>
              <Match when={widgetOf(field) === "switch"}>
                <SwitchField
                  {...common()}
                  checked={value() === true}
                  onCheckedChange={(next) => form.setValue(field.apiId, next)}
                />
              </Match>
              <Match when={widgetOf(field) === "date"}>
                <DateField
                  {...common()}
                  value={typeof value() === "string" ? (value() as string) : null}
                  onValueChange={(next) => form.setValue(field.apiId, next)}
                />
              </Match>
              <Match when={widgetOf(field) === "datetime"}>
                <DateTimeField
                  {...common()}
                  value={typeof value() === "string" ? (value() as string) : null}
                  onValueChange={(next) => form.setValue(field.apiId, next)}
                />
              </Match>
              <Match when={widgetOf(field) === "enum" && field.list}>
                <MultiSelectField
                  {...common()}
                  options={enumOptions(field)}
                  value={Array.isArray(value()) ? (value() as string[]) : []}
                  onValueChange={(next) => form.setValue(field.apiId, next)}
                />
              </Match>
              <Match when={widgetOf(field) === "enum"}>
                <SelectField
                  {...common()}
                  options={enumOptions(field)}
                  value={typeof value() === "string" ? (value() as string) : null}
                  onValueChange={(next) => form.setValue(field.apiId, next)}
                />
              </Match>
              <Match when={widgetOf(field) === "reference"}>
                <ReferenceField
                  {...common()}
                  field={field}
                  locale={props.locale}
                  value={value()}
                  onValueChange={(next) => form.setValue(field.apiId, next)}
                />
              </Match>
              <Match when={widgetOf(field) === "asset"}>
                <AssetField
                  {...common()}
                  field={field}
                  value={value()}
                  onValueChange={(next) => form.setValue(field.apiId, next)}
                />
              </Match>
              <Match when={widgetOf(field) === "richText"}>
                <RichTextEditor
                  {...common()}
                  field={field}
                  locale={props.locale}
                  value={value()}
                  onValueChange={(next) => form.setValue(field.apiId, next)}
                />
              </Match>
              <Match when={widgetOf(field) === "json"}>
                <TextAreaField
                  {...common()}
                  description={field.description ?? "JSON"}
                  rows={6}
                  value={String(value() ?? "")}
                  onValueChange={(next) => form.setValue(field.apiId, next)}
                />
              </Match>
            </Switch>
          );
        }}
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
    <aside class="w-64 shrink-0" aria-label="Versions">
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
    </aside>
  );
}
