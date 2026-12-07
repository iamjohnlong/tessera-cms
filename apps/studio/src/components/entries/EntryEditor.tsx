import type { JSX } from "@solidjs/web";
import { useQuery, useQueryClient } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { type FieldDef, isDeepEqual, type ModelDef } from "@tessera/core";
import { Badge, Button, Icon, IconButton, StatusBadge } from "@tessera/ui";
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
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/solid/tabs";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createEffect, createMemo, createSignal, For, Loading, onCleanup, Show } from "solid-js";
import { Spinner, SpinnerIcon } from "~/components/Spinner";
import { api, type Id } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { entryStatus } from "~/lib/status";
import { useWorkspace } from "~/lib/workspace";
import { ASSISTED_TYPES, AssistMenu } from "./AssistMenu";
import { type CopyMode, CopyToLocalesDialog } from "./CopyToLocales";
import {
  countErrors,
  ErrorCount,
  type FieldPanel,
  FieldSection,
  fieldPanels,
  panelFields,
} from "./FieldGroups";
import { FieldInput } from "./FieldInput";
import { type FormValues, toData, toFormValues } from "./formValues";
import { CompareCell } from "./LocaleCompare";
import { LocalePublishDialog, LocaleStatusFeed, type LocaleStatusRow } from "./LocalePublishing";
import { isTranslatable } from "./locales";
import { FieldPresence, PresenceAvatars, usePresence } from "./Presence";
import { TranslationReview } from "./TranslationReview";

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

/** A tab of the field groups' tab bar: an underline in the brand colour when selected. */
const FIELD_TAB_CLASS =
  "-mb-px inline-flex shrink-0 items-center gap-1.5 border-0 border-b-2 border-transparent bg-transparent px-0.5 pb-2.5 text-[0.8125rem] font-medium whitespace-nowrap text-muted transition-colors hover:text-ink aria-selected:border-brand aria-selected:text-ink";

/**
 * The form for one entry in one locale under a sticky bar: the live title, status and autosave
 * state, then Publish (all locales, or chosen ones) and a menu with Save draft, Unpublish, Copy
 * ID and Delete. In a locale other than the default, fields can be copied or AI-translated from
 * the default locale, and the page can show another locale's values beside the fields. A new
 * entry (`entry` null) is created on its first save. The page and the nested editor of a
 * reference both use it; they decide what happens after creating or deleting, and when the
 * locale changes.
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
  /** The locale shown beside the fields for reference, when comparing. */
  compareLocale?: string | undefined;
  /** Turns comparing on (with a locale) or off; without it the editor doesn't offer comparing. */
  onCompareChange?: (locale: string | undefined) => void;
}) {
  const workspace = useWorkspace();
  const can = (permission: string) => workspace().permissions.some((held) => held === permission);
  // A new entry is created on its first save; an existing one is updated.
  const canSave = () => can(props.entry || createdId() ? "content:update" : "content:create");
  const create = useConvexMutation(api.entries.create);
  const update = useConvexMutation(api.entries.update);
  const publish = useConvexMutation(api.entries.publish);
  const copyToLocales = useConvexMutation(api.localization.copyToLocales);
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
  const queryClient = useQueryClient();
  const locales = () => workspace().environment.locales;
  const defaultLocale = () => workspace().environment.defaultLocale;
  const languageOf = (code: string) =>
    locales().find((locale) => locale.code === code)?.displayName ?? code;
  // Copying and translating start from the default locale's draft, so they're for the others.
  const fromDefault = () => Boolean(savedId()) && canSave() && props.locale !== defaultLocale();
  // Copying out to the other locales is done from the default locale's draft.
  const toOthers = () =>
    Boolean(savedId()) && canSave() && props.locale === defaultLocale() && locales().length > 1;
  const [localeRows, setLocaleRows] = createSignal<LocaleStatusRow[]>([]);
  /** The localized fields this locale has values of its own for; undefined until loaded. */
  const translatedHere = () => localeRows().find((row) => row.locale === props.locale)?.translated;
  /** Whether `field` shows a fallback locale's value, this locale having none of its own. */
  const isInherited = (field: FieldDef) => {
    const own = translatedHere();
    const shown = props.entry?.data[field.apiId];
    return (
      field.localized &&
      own !== undefined &&
      !own.includes(field.apiId) &&
      shown !== undefined &&
      shown !== null &&
      shown !== ""
    );
  };
  const [localeMode, setLocaleMode] = createSignal<"publish" | "unpublish">("publish");
  const [localeOpen, setLocaleOpen] = createSignal(false);
  const [translateFields, setTranslateFields] = createSignal<string[]>([]);
  const [translateOpen, setTranslateOpen] = createSignal(false);
  const [copyFields, setCopyFields] = createSignal<FieldDef[]>([]);
  const [copyMode, setCopyMode] = createSignal<CopyMode>("fill");
  const [copyOpen, setCopyOpen] = createSignal(false);
  // The other column of side-by-side editing: the chosen locale, or another one while the
  // chosen one is being edited.
  const compareLocale = () => {
    const chosen = props.compareLocale;
    if (!chosen) return undefined;
    return chosen !== props.locale && locales().some((locale) => locale.code === chosen)
      ? chosen
      : locales().find((locale) => locale.code !== props.locale)?.code;
  };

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

  /**
   * Puts `data` (API values by field apiId) in the form. Each is saved even when it equals the
   * value shown through a fallback locale, since it becomes this locale's own.
   */
  const applyValues = (data: Record<string, unknown>) => {
    const values = toFormValues(props.model, workspace().snapshot, data);
    for (const apiId of Object.keys(data)) form.setValue(apiId, values[apiId]);
    savedData = Object.fromEntries(Object.entries(savedData).filter(([key]) => !(key in data)));
    if (autosaving()) void autosave();
  };

  /** The default locale's draft, fresh from the server. */
  const defaultDraft = async () => {
    const entryId = savedId();
    if (!entryId) return null;
    return await queryClient.query({
      ...convexQuery(api.entries.get, { entryId, stage: "DRAFT", locale: defaultLocale() }),
      staleTime: 0,
    });
  };

  const copyFromDefault = async (field: FieldDef) => {
    const source = await defaultDraft();
    applyValues({ [field.apiId]: source?.data[field.apiId] ?? null });
    toast(`Copied ${field.displayName} from ${languageOf(defaultLocale())}`);
  };

  /** Copies the default locale's values into the localized fields this locale has none for. */
  const fillFromDefault = async () => {
    const own = translatedHere();
    if (!own) return;
    const source = await defaultDraft();
    const current = toData(props.model, workspace().snapshot, form.values());
    const data = Object.fromEntries(
      props.model.fields.flatMap((field) => {
        const value = source?.data[field.apiId];
        // Fields typed into since the last save keep what was typed.
        const untouched =
          "data" in current && isDeepEqual(current.data[field.apiId], savedData[field.apiId]);
        const filled =
          value !== undefined &&
          value !== null &&
          value !== "" &&
          !(Array.isArray(value) && value.length === 0);
        return field.localized && !own.includes(field.apiId) && untouched && filled
          ? [[field.apiId, value]]
          : [];
      }),
    );
    const count = Object.keys(data).length;
    if (count === 0) {
      toast(`Every field has a ${languageOf(props.locale)} value`);
      return;
    }
    applyValues(data);
    toast(
      `Filled ${count === 1 ? "1 field" : `${count} fields`} from ${languageOf(defaultLocale())}`,
    );
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  /** Saves the draft, then publishes it: every locale, or only `chosen`. */
  const onPublish = (chosen?: string[]) =>
    run(async () => {
      const entryId = await save();
      if (!entryId) return;
      try {
        await publish({ entryId, ...(chosen ? { locales: chosen } : {}) });
        toast(chosen ? `Published ${chosen.map(languageOf).join(", ")}` : "Published");
        await reportCreated();
      } catch (error) {
        reportError(error);
      }
    });

  /** Takes the entry out of PUBLISHED: entirely, or only `chosen`. */
  const onUnpublish = (chosen?: string[]) =>
    run(async () => {
      const entry = props.entry;
      if (!entry) return;
      try {
        await unpublish({ entryId: entry.id, ...(chosen ? { locales: chosen } : {}) });
        toast(chosen ? `Unpublished ${chosen.map(languageOf).join(", ")}` : "Unpublished");
      } catch (error) {
        reportError(error);
      }
    });

  const openLocaleDialog = (mode: "publish" | "unpublish") => {
    setLocaleMode(mode);
    setLocaleOpen(true);
  };
  const openTranslation = (apiIds: string[]) => {
    setTranslateFields(apiIds);
    setTranslateOpen(true);
  };
  const openCopy = (fields: FieldDef[], mode: CopyMode) => {
    setCopyFields(fields);
    setCopyMode(mode);
    setCopyOpen(true);
  };

  /** Saves the draft, then copies `copyFields` from it into `targets`. */
  const onCopyToLocales = (mode: CopyMode, targets: string[]) =>
    run(async () => {
      const entryId = await save();
      if (!entryId) return;
      try {
        const written = await copyToLocales({
          entryId,
          fieldApiIds: copyFields().map((field) => field.apiId),
          mode,
          locales: targets,
        });
        const changed = written.filter((row) => row.fields.length > 0);
        toast(
          changed.length > 0
            ? `Copied to ${changed.map((row) => languageOf(row.locale)).join(", ")}`
            : "Nothing to copy: the other locales keep their own values",
        );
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

  // Tabs and sections from the model's field groups; a single panel when it has no tabs.
  const fieldLayout = createMemo(() => fieldPanels(props.model));
  const [activeTab, setActiveTab] = createSignal("content");
  // The selected tab, or the first when the selected one is gone (e.g. its group was removed).
  const shownTab = () => {
    const panels = fieldLayout().panels;
    return panels.some((panel) => panel.value === activeTab())
      ? activeTab()
      : (panels[0]?.value ?? "content");
  };
  // When errors appear and the open tab has none, show the first tab that does: publishing
  // with a missing required field in another tab lands on it.
  createEffect(
    () => form.errors(),
    (errors) => {
      const { tabs, panels } = fieldLayout();
      if (!tabs) return;
      const open = panels.find((panel) => panel.value === shownTab());
      if (open && countErrors(errors, panelFields(open)) > 0) return;
      const failing = panels.find((panel) => countErrors(errors, panelFields(panel)) > 0);
      if (failing) setActiveTab(failing.value);
    },
  );

  /** One field: its input with presence, copy, translate and AI actions, and the compare cell. */
  const renderField = (field: FieldDef) => (
    // Beside each field while comparing: its value in the other locale.
    <div class={compareLocale() ? "grid items-start gap-x-8 gap-y-2 lg:grid-cols-2" : "contents"}>
      {/* Focus inside a field is shared with the others who have the entry open; hover
                and focus reveal its actions. */}
      <div
        class="group/field min-w-0"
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
          inherited={isInherited(field)}
          addon={
            <>
              <Show when={savedId()}>
                {(entryId) => <FieldPresence entryId={entryId()} field={field.apiId} />}
              </Show>
              <Show when={fromDefault() && field.localized}>
                <IconButton
                  icon="copy"
                  variant="ghost"
                  size="sm"
                  label={`Copy ${field.displayName} from ${languageOf(defaultLocale())}`}
                  class="opacity-0 transition-opacity group-focus-within/field:opacity-100 group-hover/field:opacity-100 focus-visible:opacity-100"
                  disabled={busy()}
                  onClick={() => void copyFromDefault(field)}
                />
              </Show>
              <Show when={toOthers() && field.localized}>
                <IconButton
                  icon="layers"
                  variant="ghost"
                  size="sm"
                  label={`Copy ${field.displayName} to all locales`}
                  class="opacity-0 transition-opacity group-focus-within/field:opacity-100 group-hover/field:opacity-100 focus-visible:opacity-100"
                  disabled={busy()}
                  onClick={() => openCopy([field], "overwrite")}
                />
              </Show>
              <Show
                when={
                  (ASSISTED_TYPES[field.type] || (fromDefault() && isTranslatable(field))) &&
                  canSave()
                }
              >
                <AssistMenu
                  model={props.model}
                  field={field}
                  value={form.values()[field.apiId]}
                  values={() => form.values()}
                  locale={props.locale}
                  onUse={(value) => form.setValue(field.apiId, value)}
                  translateFrom={languageOf(defaultLocale())}
                  onTranslate={
                    fromDefault() && isTranslatable(field)
                      ? () => openTranslation([field.apiId])
                      : undefined
                  }
                />
              </Show>
              {props.fieldAddon?.(field)}
            </>
          }
        />
      </div>
      <Show when={compareLocale()}>
        {(code) => (
          <Show when={savedId()}>
            {(entryId) => <CompareCell entryId={entryId()} field={field} locale={code()} />}
          </Show>
        )}
      </Show>
    </div>
  );

  /** A panel's fields, then its sections. */
  const renderPanel = (panel: FieldPanel) => (
    <>
      <For each={panel.fields}>{(field) => renderField(field)}</For>
      <For each={panel.sections}>
        {(section) => (
          <FieldSection group={section.group} errors={countErrors(form.errors(), section.fields)}>
            <For each={section.fields}>{(field) => renderField(field)}</For>
          </FieldSection>
        )}
      </For>
    </>
  );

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
          <Show when={Boolean(props.onCompareChange) && savedId() && locales().length > 1}>
            <IconButton
              icon="columns"
              variant="ghost"
              label="Compare locale"
              aria-pressed={props.compareLocale ? "true" : "false"}
              class={props.compareLocale ? "bg-brand-soft text-brand" : ""}
              onClick={() =>
                props.onCompareChange?.(
                  props.compareLocale
                    ? undefined
                    : props.locale === defaultLocale()
                      ? locales().find((locale) => locale.code !== props.locale)?.code
                      : defaultLocale(),
                )
              }
            />
          </Show>
          {props.actions}
          {/* A new entry doesn't autosave: its first save is explicit. */}
          <Show when={!savedId() && canSave()}>
            <Button disabled={busy()} onClick={() => void run(() => form.submit())}>
              Save draft
            </Button>
          </Show>
          {/* Publishing saves the draft first; with several locales, some can be chosen. */}
          <Show when={canSave() && can("content:publish")}>
            <div class="flex items-center">
              <Button
                variant="solid"
                class={savedId() && locales().length > 1 ? "rounded-r-none" : ""}
                disabled={busy()}
                onClick={() => void onPublish()}
              >
                Publish
              </Button>
              <Show when={savedId() && locales().length > 1}>
                <Menu>
                  <MenuTrigger
                    data-variant="solid"
                    data-icon-only=""
                    aria-label="Publish options"
                    title="Publish options"
                    disabled={busy()}
                    class="w-7 rounded-l-none border-l border-l-white/25"
                  >
                    <Icon name="chevronDown" />
                  </MenuTrigger>
                  <MenuContent align="end" class="min-w-56">
                    <MenuItem onSelect={() => void onPublish()}>
                      <MenuItemIcon>
                        <Icon name="send" />
                      </MenuItemIcon>
                      Publish all locales
                    </MenuItem>
                    <MenuItem onSelect={() => openLocaleDialog("publish")}>
                      <MenuItemIcon>
                        <Icon name="globe" />
                      </MenuItemIcon>
                      Publish selected locales…
                    </MenuItem>
                  </MenuContent>
                </Menu>
              </Show>
            </div>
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
                      {locales().length > 1 ? "Unpublish all locales" : "Unpublish"}
                    </MenuItem>
                    <Show when={locales().length > 1}>
                      <MenuItem disabled={busy()} onSelect={() => openLocaleDialog("unpublish")}>
                        <MenuItemIcon>
                          <Icon name="globe" />
                        </MenuItemIcon>
                        Unpublish selected locales…
                      </MenuItem>
                    </Show>
                  </Show>
                  <Show when={fromDefault()}>
                    <MenuSeparator />
                    <MenuItem
                      disabled={busy() || !props.model.fields.some(isTranslatable)}
                      onSelect={() =>
                        openTranslation(
                          props.model.fields.filter(isTranslatable).map((field) => field.apiId),
                        )
                      }
                    >
                      <MenuItemIcon>
                        <Icon name="sparkles" />
                      </MenuItemIcon>
                      Translate entry
                    </MenuItem>
                    <MenuItem disabled={busy()} onSelect={() => void fillFromDefault()}>
                      <MenuItemIcon>
                        <Icon name="copy" />
                      </MenuItemIcon>
                      Fill empty fields from {languageOf(defaultLocale())}
                    </MenuItem>
                    <MenuSeparator />
                  </Show>
                  <Show when={toOthers() && props.model.fields.some((field) => field.localized)}>
                    <MenuSeparator />
                    <MenuItem
                      disabled={busy()}
                      onSelect={() =>
                        openCopy(
                          props.model.fields.filter((field) => field.localized),
                          "fill",
                        )
                      }
                    >
                      <MenuItemIcon>
                        <Icon name="globe" />
                      </MenuItemIcon>
                      Copy all fields to every locale…
                    </MenuItem>
                    <MenuSeparator />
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
          class={`flex w-full min-w-0 flex-1 flex-col gap-6 ${compareLocale() ? "max-w-[88rem]" : "max-w-[45rem]"}`}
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
              <Show when={compareLocale()}>
                {(code) => (
                  <Select<string>
                    value={code()}
                    onValueChange={(locale) => {
                      if (locale) props.onCompareChange?.(locale as string);
                    }}
                    itemToLabel={(value) => languageOf(String(value))}
                  >
                    <SelectTrigger
                      aria-label="Compare with"
                      class="h-8 w-auto min-w-40 justify-start gap-2 text-[0.8125rem]"
                    >
                      <Icon name="columns" class="size-3.5 text-muted" />
                      <SelectValue />
                      <Icon name="chevronsUpDown" class="ml-auto size-3.5 text-muted" />
                    </SelectTrigger>
                    <SelectContent>
                      <For each={locales().filter((locale) => locale.code !== props.locale)}>
                        {(locale) => (
                          <SelectItem value={locale.code}>{locale.displayName}</SelectItem>
                        )}
                      </For>
                    </SelectContent>
                  </Select>
                )}
              </Show>
              <span class="flex items-center gap-1 text-xs text-muted">
                Fields marked
                <Icon name="globe" class="size-3" label="localized" />
                hold a value per locale; the rest are shared.
              </span>
            </div>
          </Show>
          <Show
            when={props.model.fields.length > 0}
            fallback={
              <p class="rounded-lg border border-dashed border-zinc-300 p-8 text-center text-sm text-muted dark:border-zinc-700">
                This model has no fields yet.
              </p>
            }
          >
            <Show
              when={fieldLayout().tabs}
              fallback={renderPanel(fieldLayout().panels[0] as FieldPanel)}
            >
              <Tabs<string>
                value={shownTab()}
                onValueChange={(value) => value && setActiveTab(value)}
                class="flex flex-col"
              >
                <TabsList
                  aria-label="Field groups"
                  class="flex gap-5 overflow-x-auto border-b border-line"
                >
                  <For each={fieldLayout().panels}>
                    {(panel) => (
                      <TabsTab value={panel.value} class={FIELD_TAB_CLASS}>
                        {panel.label}
                        <ErrorCount count={countErrors(form.errors(), panelFields(panel))} />
                      </TabsTab>
                    )}
                  </For>
                </TabsList>
                <For each={fieldLayout().panels}>
                  {(panel) => (
                    <TabsPanel value={panel.value} keepMounted class="flex flex-col gap-6 pt-6">
                      <Show when={panel.description}>
                        <p class="-mt-2 text-[0.8125rem] text-muted">{panel.description}</p>
                      </Show>
                      {renderPanel(panel)}
                    </TabsPanel>
                  )}
                </For>
              </Tabs>
            </Show>
          </Show>
        </form>
        <Show when={!compareLocale()}>{props.aside}</Show>
      </div>
      <Show when={savedId()}>
        {(entryId) => (
          <>
            <Loading fallback={null}>
              <LocaleStatusFeed entryId={entryId()} onChange={setLocaleRows} />
            </Loading>
            <LocalePublishDialog
              entryId={entryId()}
              mode={localeMode()}
              locale={props.locale}
              open={localeOpen()}
              onOpenChange={setLocaleOpen}
              onConfirm={(chosen) =>
                localeMode() === "publish" ? onPublish(chosen) : onUnpublish(chosen)
              }
            />
            <TranslationReview
              entryId={entryId()}
              model={props.model}
              sourceLocale={defaultLocale()}
              targetLocale={props.locale}
              fieldApiIds={translateFields()}
              open={translateOpen()}
              onOpenChange={setTranslateOpen}
              onApply={applyValues}
            />
            <CopyToLocalesDialog
              entryId={entryId()}
              fields={copyFields()}
              mode={copyMode()}
              open={copyOpen()}
              onOpenChange={setCopyOpen}
              onConfirm={onCopyToLocales}
            />
          </>
        )}
      </Show>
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
