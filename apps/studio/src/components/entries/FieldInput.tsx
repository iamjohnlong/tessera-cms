import type { JSX } from "@solidjs/web";
import { type FieldDef, jsonSchemaIssues, slugTemplateToApiIds } from "@tessera-cms/core";
import { Icon } from "@tessera-cms/ui";
import { DateInput } from "@ui-sdk/solid/date-input";
import {
  DatePicker,
  DatePickerContent,
  DatePickerInput,
  DatePickerTrigger,
} from "@ui-sdk/solid/date-picker";
import { Field, FieldDescription, FieldError, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
} from "@ui-sdk/solid/number-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { SwitchThumb, Switch as Toggle } from "@ui-sdk/solid/switch";
import { Textarea } from "@ui-sdk/solid/textarea";
import { createEffect, createSignal, For, Match, Show, Switch } from "solid-js";
import { AppFieldInput, useFieldApp } from "~/components/apps/EntryApps";
import { AssetField } from "~/components/assets/AssetField";
import {
  ExternalReferenceField,
  RemoteFieldCard,
  type SavedEntry,
} from "~/components/remote/RemoteEntryFields";
import { RichTextEditor } from "~/components/richtext/RichTextEditor";
import { TaxonomyField } from "~/components/taxonomies/TaxonomyField";
import { t } from "~/i18n";
import type { FormErrors } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import { CodeField } from "./CodeField";
import { ComponentField } from "./ComponentField";
import { widgetOf } from "./formValues";
import { InverseReferenceField } from "./InverseReferenceField";
import { textDirection } from "./locales";
import { ReferenceField } from "./ReferenceField";

/** JSON text is checked this long after the last keystroke. */
const JSON_CHECK_DELAY_MS = 400;

/** A field's name with its required marker, for the label element the widget renders. */
export function FieldName(props: { field: FieldDef }) {
  return (
    <>
      {props.field.displayName}
      <Show when={props.field.required}>
        <span class="ms-0.5 text-red-500" aria-hidden="true" title={t("common.required")}>
          *
        </span>
      </Show>
    </>
  );
}

/**
 * A field's label row: `label` (the widget's label element), the locale it's edited in when the
 * field is localized (noting when the value shown is a fallback locale's), and `addon` on the
 * right: the field's actions and who else is in it.
 */
export function FieldHeading(props: {
  field: FieldDef;
  locale: string;
  label: JSX.Element;
  addon?: JSX.Element;
  /** The locale has no value of its own: the one shown comes from a fallback locale. */
  inherited?: boolean | undefined;
}) {
  return (
    <div data-field-heading class="flex min-h-7 min-w-0 items-center gap-2">
      {props.label}
      <Show when={props.field.localized}>
        <span
          class={`inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-px text-[11px] font-medium text-muted uppercase ${
            props.inherited
              ? "border border-dashed border-zinc-300 dark:border-zinc-600"
              : "ring-1 ring-line ring-inset"
          }`}
          title={
            props.inherited
              ? t("fieldInput.noValueYetShowingItsFallback", { locale: props.locale })
              : t("fieldInput.localizedThisFieldHoldsAValue")
          }
        >
          <Icon name="globe" class="size-3" />
          {props.locale}
        </span>
        <Show when={props.inherited}>
          <span class="shrink-0 text-xs text-muted">{t("fieldInput.fallback")}</span>
        </Show>
      </Show>
      {/* FS-08: a deprecated field still edits, with a warning saying what replaces it. */}
      <Show when={props.field.deprecated}>
        <span
          class="inline-flex shrink-0 items-center gap-1 rounded-md bg-amber-50 px-1.5 py-px text-[11px] font-medium text-amber-700 ring-1 ring-amber-200 ring-inset dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/20"
          title={props.field.deprecationReason ?? t("fieldInput.thisFieldIsDeprecated")}
        >
          <Icon name="triangleAlert" class="size-3" />
          {t("common.deprecated")}
        </span>
        <Show when={props.field.deprecationReason}>
          {(reason) => <span class="min-w-0 truncate text-xs text-muted">{reason()}</span>}
        </Show>
      </Show>
      <div class="ms-auto flex shrink-0 items-center gap-0.5">{props.addon}</div>
    </div>
  );
}

/** A field's helper text and error, below its control. */
export function FieldFooter(props: { id: string; description?: string; error?: string }) {
  return (
    <>
      <Show when={props.description}>
        <p id={`${props.id}-description`} class="m-0 text-xs text-muted">
          {props.description}
        </p>
      </Show>
      <Show when={props.error}>
        <p id={`${props.id}-error`} role="alert" class="m-0 text-xs text-red-600 dark:text-red-400">
          {props.error}
        </p>
      </Show>
    </>
  );
}

/**
 * The editor for one field's form value, by field type, under a label row with the field's name,
 * required marker, locale and `addon` (its actions). `path` names the value the way the API
 * reports errors (`seo.metaTitle`, `blocks[2].title`); `errors` holds every error of the form,
 * so blocks can show their nested fields' errors.
 */
export function FieldInput(props: {
  field: FieldDef;
  path: string;
  value: unknown;
  onValueChange: (value: unknown) => void;
  errors: FormErrors;
  locale: string;
  addon?: JSX.Element;
  /** The value shown is a fallback locale's: this locale has none of its own. */
  inherited?: boolean | undefined;
  /**
   * The saved entry, for remote fields' previews and suggested references; absent inside
   * components and for new entries.
   */
  entry?: SavedEntry | null;
}) {
  const workspace = useWorkspace();
  const widget = () => widgetOf(props.field);
  // JSON fields: errors inside the value (JSON Schema, FT-09) show on the field, and so do the
  // schema's complaints about the text as it's typed, before any save.
  const nestedErrors = () =>
    Object.entries(props.errors)
      .filter(([path]) => path.startsWith(`${props.path}.`) || path.startsWith(`${props.path}[`))
      .map(([, message]) => message);
  const schemaErrors = () => {
    const schema = props.field.config?.jsonSchema;
    const source = text();
    if (widget() !== "json" || schema === undefined || !source?.trim()) return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(source);
    } catch {
      return [];
    }
    return jsonSchemaIssues(schema, parsed, props.path, props.field.displayName).map(
      (issue) => issue.message,
    );
  };
  const error = () =>
    props.errors[props.path] ??
    (widget() === "json" || widget() === "code"
      ? [...new Set([...nestedErrors(), ...schemaErrors()])].join(" ") || syntaxError()
      : undefined);
  // Slugs (FT-04): the template by apiId, or the source field's name, for the field's hint.
  const slugHint = () => {
    const { snapshot } = workspace();
    const model = snapshot.models.find((candidate) =>
      candidate.fields.some((field) => field.id === props.field.id),
    );
    const config = props.field.config;
    if (!model) return undefined;
    if (config?.slugTemplate) {
      return t("fieldInput.madeFromWhileEmptyAndKept", {
        slugTemplate: slugTemplateToApiIds(model, snapshot, config.slugTemplate),
      });
    }
    const source = model.fields.find((field) => field.id === config?.slugSourceFieldId);
    return source
      ? t("fieldInput.madeFromSourceOnSaveWhileEmpty", { field: source.displayName })
      : undefined;
  };
  const text = () => (typeof props.value === "string" ? props.value : null);
  // JSON text that doesn't parse says so once typing pauses, not only on save.
  const [settledText, setSettledText] = createSignal<string | null>(null);
  createEffect(
    () => (widget() === "json" ? text() : null),
    (value) => {
      const timer = window.setTimeout(() => setSettledText(value), JSON_CHECK_DELAY_MS);
      return () => window.clearTimeout(timer);
    },
  );
  const syntaxError = () => {
    const source = text();
    if (widget() !== "json" || !source?.trim() || settledText() !== source) return undefined;
    try {
      JSON.parse(source);
      return undefined;
    } catch {
      return t("fieldInput.notValidJson");
    }
  };
  const enumOptions = () =>
    workspace()
      .snapshot.enumerations.find((e) => e.id === props.field.config?.enumerationId)
      ?.values.map((value) => ({ value: value.apiId, label: value.displayName })) ?? [];
  const enumLabel = (value: string) =>
    enumOptions().find((option) => option.value === value)?.label ?? value;
  const common = () => ({
    label: props.field.displayName,
    name: props.path,
    required: props.field.required,
    error: error(),
    description: props.field.description,
  });
  // A localized value is written in the locale's direction; shared values (slugs, URLs) and the
  // labels around them stay left to right.
  const dir = () => (props.field.localized ? textDirection(props.locale) : undefined);
  // Apps: a field assigned to an app's field location is edited in its frame (components/apps).
  const fieldApp = useFieldApp(() => props.field);

  return (
    <Switch>
      <Match when={fieldApp()}>
        {(at) => (
          <AppFieldInput
            at={at()}
            field={props.field}
            path={props.path}
            value={props.value}
            onValueChange={props.onValueChange}
            errors={props.errors}
            locale={props.locale}
            addon={props.addon}
            inherited={props.inherited}
          />
        )}
      </Match>
      {/* Two-way references: the inverse side lists, and saves, the owning entries. */}
      <Match when={props.field.config?.inverseOf}>
        <InverseReferenceField
          label={props.field.displayName}
          name={props.path}
          description={props.field.description}
          field={props.field}
          locale={props.locale}
          entryId={props.entry?.id ?? null}
          addon={props.addon}
        />
      </Match>
      <Match when={widget() === "reference"}>
        <ReferenceField
          {...common()}
          field={props.field}
          locale={props.locale}
          value={props.value}
          onValueChange={props.onValueChange}
          addon={props.addon}
          entryId={props.entry?.id ?? null}
        />
      </Match>
      <Match when={widget() === "asset"}>
        <AssetField
          {...common()}
          field={props.field}
          locale={props.locale}
          value={props.value}
          onValueChange={props.onValueChange}
          addon={props.addon}
        />
      </Match>
      {/* Code fields (FT-19): the code editor, highlighting the field's language. */}
      <Match when={widget() === "code"}>
        <CodeField
          field={props.field}
          path={props.path}
          value={text() ?? ""}
          onValueChange={(value) => props.onValueChange(value)}
          locale={props.locale}
          addon={props.addon}
          inherited={props.inherited}
          error={error()}
        />
      </Match>
      <Match when={widget() === "richText"}>
        <RichTextEditor
          {...common()}
          field={props.field}
          locale={props.locale}
          inherited={props.inherited}
          value={props.value}
          onValueChange={props.onValueChange}
          addon={props.addon}
          dir={dir()}
          errors={props.errors}
        />
      </Match>
      <Match when={widget() === "taxonomy"}>
        <TaxonomyField
          {...common()}
          field={props.field}
          locale={props.locale}
          value={props.value}
          onValueChange={props.onValueChange}
          addon={props.addon}
        />
      </Match>
      <Match when={widget() === "remote"}>
        <RemoteFieldCard
          field={props.field}
          name={props.path}
          locale={props.locale}
          description={props.field.description}
          entry={props.entry ?? null}
          addon={props.addon}
        />
      </Match>
      <Match when={widget() === "externalReference"}>
        <ExternalReferenceField
          {...common()}
          field={props.field}
          locale={props.locale}
          value={props.value}
          onValueChange={props.onValueChange}
          addon={props.addon}
        />
      </Match>
      <Match when={widget() === "component"}>
        <ComponentField
          {...common()}
          field={props.field}
          errors={props.errors}
          locale={props.locale}
          value={props.value}
          onValueChange={props.onValueChange}
          addon={props.addon}
          inherited={props.inherited}
        />
      </Match>
      <Match when={widget() === "switch"}>
        {/* A row: the name and help on the left, the switch on the right. */}
        <Field
          name={props.path}
          class="flex-row items-center justify-between gap-4 rounded-lg border border-line px-3.5 py-3 shadow-xs"
        >
          <span class="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-start">
            <FieldHeading
              field={props.field}
              locale={props.locale}
              inherited={props.inherited}
              addon={props.addon}
              label={
                <FieldLabel class="text-sm font-medium">
                  <FieldName field={props.field} />
                </FieldLabel>
              }
            />
            <Show when={props.field.description}>
              <FieldDescription class="text-xs text-muted">
                {props.field.description}
              </FieldDescription>
            </Show>
          </span>
          <Toggle
            checked={props.value === true}
            onCheckedChange={(checked) => props.onValueChange(checked)}
          >
            <SwitchThumb />
          </Toggle>
        </Field>
      </Match>
      <Match when>
        <Field
          name={props.path}
          invalid={error() ? true : undefined}
          class="flex min-w-0 flex-col gap-1.5"
        >
          <FieldHeading
            field={props.field}
            locale={props.locale}
            inherited={props.inherited}
            addon={props.addon}
            label={
              <FieldLabel class="text-sm font-medium">
                <FieldName field={props.field} />
              </FieldLabel>
            }
          />
          <Switch>
            <Match when={widget() === "text"}>
              <Input
                value={text() ?? ""}
                onValueChange={(value) => props.onValueChange(value)}
                required={props.field.required}
                placeholder={props.field.placeholder}
                dir={dir()}
              />
            </Match>
            <Match when={widget() === "textarea"}>
              <Textarea
                value={text() ?? ""}
                onValueChange={(value) => props.onValueChange(value)}
                rows={4}
                required={props.field.required}
                placeholder={props.field.placeholder}
                dir={dir()}
              />
            </Match>
            <Match when={widget() === "json"}>
              <Textarea
                class="font-mono text-[0.8125rem]"
                spellcheck={false}
                value={text() ?? ""}
                onValueChange={(value) => props.onValueChange(value)}
                rows={6}
                required={props.field.required}
                placeholder={props.field.placeholder}
              />
            </Match>
            <Match when={widget() === "number"}>
              {/* A Number Input snaps a typed value to its step grid, so a float gets a step
                  finer than any value an editor types (19.99 stays 19.99) and no step buttons,
                  which would move it by that step. */}
              <NumberInput
                value={typeof props.value === "number" ? props.value : null}
                onValueChange={(value) => props.onValueChange(value)}
                step={props.field.type === "int" ? 1 : 1e-9}
                largeStep={props.field.type === "int" ? undefined : 1}
                required={props.field.required}
              >
                {/* Fit to the controls: a wider group draws its shadow past them. */}
                <NumberInputGroup class="w-fit max-w-56">
                  <Show when={props.field.type === "int"}>
                    <NumberInputDecrement
                      aria-label={t("fieldInput.decrease", {
                        displayName: props.field.displayName,
                      })}
                    />
                  </Show>
                  <NumberInputControl
                    class={
                      props.field.type === "int" ? undefined : "w-40 rounded-lg px-3 text-start"
                    }
                  />
                  <Show when={props.field.type === "int"}>
                    <NumberInputIncrement
                      aria-label={t("fieldInput.increase", {
                        displayName: props.field.displayName,
                      })}
                    />
                  </Show>
                </NumberInputGroup>
              </NumberInput>
            </Match>
            <Match when={widget() === "date"}>
              <DatePicker
                value={text()}
                onValueChange={(value) =>
                  props.onValueChange(typeof value === "string" ? value : null)
                }
                required={props.field.required}
              >
                {/* No gap: the trigger sits inside the input's end, so the box spans the
                    whole cap and lines up with a date & time field's. */}
                <div class="flex max-w-72 items-center">
                  <DatePickerInput />
                  <DatePickerTrigger
                    aria-label={t("fieldInput.choose", { displayName: props.field.displayName })}
                  />
                </div>
                {/* Empty, it renders the calendar the trigger opens. */}
                <DatePickerContent />
              </DatePicker>
            </Match>
            <Match when={widget() === "datetime"}>
              {/* A UTC ISO time with `Z`; the input edits local wall-clock time. */}
              <DateInput
                class="max-w-72"
                granularity="minute"
                value={text() ? toLocalInput(text() ?? "") : null}
                onValueChange={(value) =>
                  props.onValueChange(value ? new Date(value).toISOString() : null)
                }
                required={props.field.required}
              />
            </Match>
            <Match when={widget() === "enum" && props.field.list}>
              <Select<string>
                multiple
                value={
                  Array.isArray(props.value)
                    ? props.value.filter((item): item is string => typeof item === "string")
                    : []
                }
                onValueChange={(value) => props.onValueChange((value as string[] | null) ?? [])}
                placeholder={props.field.placeholder ?? t("common.choose")}
                itemToLabel={enumLabel}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <For each={enumOptions()}>
                    {(option) => <SelectItem value={option.value}>{option.label}</SelectItem>}
                  </For>
                </SelectContent>
              </Select>
            </Match>
            <Match when={widget() === "enum"}>
              <Select<string>
                value={text()}
                onValueChange={(value) => props.onValueChange(value as string | null)}
                placeholder={props.field.placeholder ?? t("common.choose")}
                itemToLabel={enumLabel}
                required={props.field.required}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <For each={enumOptions()}>
                    {(option) => <SelectItem value={option.value}>{option.label}</SelectItem>}
                  </For>
                </SelectContent>
              </Select>
            </Match>
          </Switch>
          <Show
            when={
              props.field.description ?? slugHint() ?? (widget() === "json" ? "JSON" : undefined)
            }
          >
            {(description) => (
              <FieldDescription class="text-xs text-muted">{description()}</FieldDescription>
            )}
          </Show>
          <FieldError class="text-xs text-red-600 dark:text-red-400">
            {(state) => error() || state.message}
          </FieldError>
        </Field>
      </Match>
    </Switch>
  );
}

/** An ISO time as the local `YYYY-MM-DDTHH:mm` the date input edits; null when it isn't one. */
function toLocalInput(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
