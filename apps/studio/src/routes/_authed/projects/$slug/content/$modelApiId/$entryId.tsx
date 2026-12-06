import { useQuery } from "@tanstack/solid-query";
import { createFileRoute, Link } from "@tanstack/solid-router";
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
import { z } from "zod";
import { PreviewPane } from "~/components/preview/PreviewPane";
import { Spinner } from "~/components/Spinner";
import { api, type Id } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { createForm, type FormErrors } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";

const searchSchema = z.object({
  locale: z.string().optional(),
  /** Shows the frontend's preview next to the editor. */
  preview: z.boolean().optional(),
});

export const Route = createFileRoute("/_authed/projects/$slug/content/$modelApiId/$entryId")({
  ssr: false,
  validateSearch: searchSchema,
  component: EntryPage,
});

type EntryView = NonNullable<FunctionReturnType<typeof api.entries.get>>;

/** How a field is edited. Lists (other than enum lists) and structured types use raw JSON. */
type Widget = "text" | "textarea" | "number" | "switch" | "date" | "datetime" | "enum" | "json";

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
  richText: "json",
  json: "json",
  location: "json",
  reference: "json",
  component: "json",
};

const widgetOf = (field: FieldDef): Widget =>
  field.list && field.type !== "enum" ? "json" : WIDGETS[field.type];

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

function EntryPage() {
  const workspace = useWorkspace();
  const params = Route.useParams();
  const search = Route.useSearch();
  const model = () =>
    workspace().snapshot.models.find((candidate) => candidate.apiId === params().modelApiId);
  const locale = () => search().locale ?? workspace().environment.defaultLocale;

  return (
    <Show when={model()} fallback={<p class="p-6 text-sm text-muted">This model doesn't exist.</p>}>
      {(current) => (
        <Show
          when={params().entryId !== "new"}
          fallback={<EntryEditor model={current()} entry={null} locale={locale()} />}
        >
          <ExistingEntry
            model={current()}
            entryId={params().entryId as Id<"entries">}
            locale={locale()}
          />
        </Show>
      )}
    </Show>
  );
}

function ExistingEntry(props: { model: ModelDef; entryId: Id<"entries">; locale: string }) {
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
          <For each={[`${entry().id}:${entry().locale}`]}>
            {() => <EntryEditor model={props.model} entry={entry()} locale={entry().locale} />}
          </For>
        )}
      </Show>
    </Loading>
  );
}

function EntryEditor(props: { model: ModelDef; entry: EntryView | null; locale: string }) {
  const workspace = useWorkspace();
  const params = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const previewOpen = () => search().preview === true && props.entry !== null;
  const entryTitle = () => {
    const titleField = props.model.fields.find((f) => f.id === props.model.titleFieldId);
    const title = titleField ? props.entry?.data[titleField.apiId] : undefined;
    return typeof title === "string" && title ? title : "Untitled";
  };
  const create = useConvexMutation(api.entries.create);
  const update = useConvexMutation(api.entries.update);
  const publish = useConvexMutation(api.entries.publish);
  const unpublish = useConvexMutation(api.entries.unpublish);
  const remove = useConvexMutation(api.entries.remove);
  const confirmDelete = createConfirm();
  const [busy, setBusy] = createSignal(false);
  // A new entry is created on its first save, but the page moves to its URL only once the
  // whole action succeeds: moving remounts the editor, which would drop inline errors.
  const [createdId, setCreatedId] = createSignal<Id<"entries"> | null>(null);

  const openCreated = async () => {
    const entryId = createdId();
    if (props.entry || !entryId) return;
    await navigate({
      to: "/projects/$slug/content/$modelApiId/$entryId",
      params: { ...params(), entryId },
      search: (prev) => prev,
      replace: true,
    });
  };

  const form = createForm<FormValues>({
    defaultValues: toFormValues(props.model, props.entry?.data ?? {}),
    onSubmit: async () => {
      if (!(await save())) return;
      toast("Draft saved");
      await openCreated();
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
        await openCreated();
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
      const entry = props.entry;
      if (!entry || !(await confirmDelete())) return;
      try {
        await remove({ entryId: entry.id });
        toast("Entry deleted");
        await navigate({
          to: "/projects/$slug/content/$modelApiId",
          params: { slug: params().slug, modelApiId: params().modelApiId },
          search: (prev) => ({ env: prev.env ?? "main" }),
        });
      } catch (error) {
        reportError(error);
      }
    });

  const enumOptions = (field: FieldDef) =>
    workspace()
      .snapshot.enumerations.find((e) => e.id === field.config?.enumerationId)
      ?.values.map((value) => ({ value: value.apiId, label: value.displayName })) ?? [];

  return (
    <div
      class={
        previewOpen()
          ? "grid grid-cols-1 items-start gap-6 p-6 xl:grid-cols-2"
          : "flex items-start gap-6 p-6"
      }
    >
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
            <Link
              to="/projects/$slug/content/$modelApiId"
              params={{ slug: params().slug, modelApiId: params().modelApiId }}
              search={(prev) => ({ env: prev.env ?? "main" })}
              class="text-sm text-muted hover:underline"
            >
              {props.model.displayName}
            </Link>
            <span class="text-muted">/</span>
            <h1 class="text-xl font-semibold">{props.entry ? "Edit entry" : "New entry"}</h1>
            <Show when={props.entry}>
              <Badge tone={isPublished() ? "success" : "neutral"}>
                {isPublished() ? "PUBLISHED" : "DRAFT"}
              </Badge>
            </Show>
          </div>
          <div class="flex gap-2">
            <Button
              variant="outline"
              aria-pressed={previewOpen() ? "true" : "false"}
              disabled={!props.entry}
              title={props.entry ? undefined : "Save the entry to preview it"}
              onClick={() =>
                void navigate({
                  search: (prev) => ({ ...prev, preview: prev.preview ? undefined : true }),
                })
              }
            >
              {previewOpen() ? "Close preview" : "Preview"}
            </Button>
            <Show when={props.entry}>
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
                if (locale) void navigate({ search: (prev) => ({ ...prev, locale }) });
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
      </form>
      <Show
        when={previewOpen() && props.entry}
        fallback={
          <Show when={props.entry}>{(entry) => <EntryHistory entryId={entry().id} />}</Show>
        }
      >
        {(entry) => (
          <div class="sticky top-20 flex h-[calc(100svh-6.5rem)] min-h-96 flex-col">
            <PreviewPane
              model={props.model}
              entry={entry()}
              locale={props.locale}
              title={entryTitle()}
            />
          </div>
        )}
      </Show>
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
    </div>
  );
}

function EntryHistory(props: { entryId: Id<"entries"> }) {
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
