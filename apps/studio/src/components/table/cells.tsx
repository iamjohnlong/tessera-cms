import { useConvexMutation } from "@tessera-cms/convex-solid";
import {
  type FieldDef,
  type FieldType,
  isExternalReferenceValue,
  type ModelDef,
  parseRichText,
  richTextToPlainText,
  type SystemColumn,
} from "@tessera-cms/core";
import { CheckboxControl, RelativeTime, StatusBadge } from "@tessera-cms/ui";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Match, Show, Switch } from "solid-js";
import { CustomStageBadges } from "~/components/stages/stageParts";
import { TaxonomyCellText } from "~/components/taxonomies/TaxonomyField";
import { StepCell } from "~/components/workflows/workflowParts";
import { locale, t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { entryStatus } from "~/lib/status";
import { useWorkspace } from "~/lib/workspace";

export const SYSTEM_LABELS: Record<SystemColumn, string> = {
  get updatedAt() {
    return t("common.updated");
  },
  get createdAt() {
    return t("common.created");
  },
  get publishedAt() {
    return t("common.published");
  },
  get stages() {
    return t("common.status");
  },
  get workflowStep() {
    return t("tableCells.step");
  },
};

export interface Row {
  id: Id<"entries">;
  createdAt: number;
  updatedAt: number;
  publishedAt: number | null;
  documentInStages: string[];
  /** Whether the draft's content differs from what's published (lib/entryView.ts). */
  changed: boolean;
  /** Review workflows: the step the entry is in (convex/contentTable.ts). */
  workflowStep?: string | null;
  data: Record<string, unknown>;
}

/** A field value as short text for a table cell. */
export function cellText(
  field: FieldDef,
  value: unknown,
  enumLabel: (value: string) => string,
): string {
  // Remote fields are fetched by the Content API only, never for lists: they show a dash.
  if (value === null || value === undefined || field.type === "remote") return "";
  // External references show the labels cached when they were picked.
  if (field.type === "externalReference") {
    return (Array.isArray(value) ? value : [value])
      .filter(isExternalReferenceValue)
      .map((reference) => reference.label ?? reference.id)
      .join(", ");
  }
  if (Array.isArray(value)) {
    if (field.type === "reference") return t("tableCells.entries", { count: value.length });
    if (field.type === "asset") return t("tableCells.files", { count: value.length });
    if (field.type === "component") {
      return value
        .map((item) =>
          item && typeof item === "object" && "component" in item ? String(item.component) : "",
        )
        .join(", ");
    }
    return value
      .map((item) => (field.type === "enum" ? enumLabel(String(item)) : String(item)))
      .join(", ");
  }
  switch (field.type) {
    case "boolean":
      return value === true ? t("common.yes") : t("common.no");
    case "datetime":
      return typeof value === "string" ? new Date(value).toLocaleString(locale()) : "";
    case "enum":
      return enumLabel(String(value));
    case "reference":
      return t("tableCells.entries", { count: 1 });
    case "asset":
      return t("tableCells.files", { count: 1 });
    case "richText": {
      const parsed = parseRichText(value);
      return "document" in parsed ? richTextToPlainText(parsed.document).slice(0, 200) : "";
    }
    case "component":
      return typeof value === "object" && "component" in value ? String(value.component) : "";
    case "location":
      return typeof value === "object" && "lat" in value && "lng" in value
        ? `${value.lat}, ${value.lng}`
        : "";
    case "json":
      return JSON.stringify(value).slice(0, 120);
    default:
      return String(value);
  }
}

/** How a field is edited in its cell; fields without one open the entry to edit. */
type InlineKind = "text" | "number" | "boolean" | "date" | "enum";

const INLINE_KINDS: Partial<Record<FieldType, InlineKind>> = {
  string: "text",
  slug: "text",
  email: "text",
  url: "text",
  color: "text",
  text: "text",
  int: "number",
  float: "number",
  boolean: "boolean",
  date: "date",
  enum: "enum",
};

export const inlineKindOf = (field: FieldDef): InlineKind | undefined =>
  field.list ? undefined : INLINE_KINDS[field.type];

export function useEnumLabels() {
  const workspace = useWorkspace();
  return (field: FieldDef) => {
    const values =
      workspace().snapshot.enumerations.find((e) => e.id === field.config?.enumerationId)?.values ??
      [];
    return {
      values,
      label: (apiId: string) => values.find((value) => value.apiId === apiId)?.displayName ?? apiId,
    };
  };
}

/** A system column's cell: the entry's one status, or a time relative to now. */
export function SystemCell(props: { column: SystemColumn; row: Row }) {
  const time = () => {
    const column = props.column;
    return column === "stages" || column === "workflowStep" ? null : props.row[column];
  };
  return (
    <Switch
      fallback={
        <Show when={time()} fallback={<span class="text-muted/50">—</span>}>
          {(current) => (
            <RelativeTime time={current()} class="whitespace-nowrap text-[0.8125rem] text-muted" />
          )}
        </Show>
      }
    >
      <Match when={props.column === "stages"}>
        <span class="inline-flex items-center gap-1">
          <StatusBadge
            status={entryStatus(props.row)}
            title={t("tableCells.in", {
              documentInStages: props.row.documentInStages
                .map((stage) => stage.toLowerCase())
                .join(t("common.and")),
            })}
          />
          <CustomStageBadges stages={props.row.documentInStages} />
        </span>
      </Match>
      <Match when={props.column === "workflowStep"}>
        <StepCell stepId={props.row.workflowStep} />
      </Match>
    </Switch>
  );
}

/**
 * A field's cell. Editable cells (simple fields, in the draft, with permission) turn into an
 * input on click; Enter or leaving the input saves the draft, Escape cancels.
 */
export function FieldCell(props: {
  model: ModelDef;
  field: FieldDef;
  row: Row;
  locale: string;
  editable: boolean;
}) {
  const update = useConvexMutation(api.entries.update);
  const enums = useEnumLabels();
  const [editing, setEditing] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const value = () => props.row.data[props.field.apiId] ?? null;
  const kind = () => (props.editable ? inlineKindOf(props.field) : undefined);
  const text = () => cellText(props.field, value(), enums(props.field).label);

  const save = async (next: unknown) => {
    setEditing(false);
    if (next === value() || (next === "" && value() === null)) return;
    setSaving(true);
    try {
      await update({
        entryId: props.row.id,
        locale: props.locale,
        data: { [props.field.apiId]: next === "" ? null : next },
      });
    } catch (error) {
      toast(t("tableCells.couldntSave", { displayName: props.field.displayName }), {
        description: toAppError(error).message,
      });
    } finally {
      setSaving(false);
    }
  };

  const time = () => {
    const current = value();
    const parsed =
      props.field.type === "datetime" && typeof current === "string" ? Date.parse(current) : NaN;
    return Number.isNaN(parsed) ? undefined : parsed;
  };

  return (
    <Switch
      fallback={
        <Show
          when={time()}
          fallback={
            <Show when={text()} fallback={<span class="text-muted/50">—</span>}>
              <span class="line-clamp-2 break-words" title={text()}>
                <Show when={props.field.type === "color" && typeof value() === "string"}>
                  <span
                    class="me-1.5 inline-block size-3 rounded-sm border border-line align-middle"
                    style={{ "background-color": String(value()) }}
                  />
                </Show>
                {text()}
              </span>
            </Show>
          }
        >
          {(current) => <RelativeTime time={current()} class="whitespace-nowrap" />}
        </Show>
      }
    >
      {/* Taxonomies: each term's path, "Guides › Setup". */}
      <Match when={props.field.type === "taxonomy"}>
        <TaxonomyCellText field={props.field} value={value()} locale={props.locale} />
      </Match>
      <Match when={kind() === "boolean"}>
        <CheckboxControl
          label={props.field.displayName}
          checked={value() === true}
          disabled={saving()}
          onCheckedChange={(checked) => void save(checked)}
        />
      </Match>
      <Match when={kind() && editing()}>
        <InlineInput
          kind={kind() ?? "text"}
          label={props.field.displayName}
          value={value()}
          options={enums(props.field).values.map((v) => ({ value: v.apiId, label: v.displayName }))}
          onCommit={(next) => void save(next)}
          onCancel={() => setEditing(false)}
        />
      </Match>
      <Match when={kind()}>
        <button
          type="button"
          class={`-mx-1 block min-h-6 w-full rounded px-1 text-start hover:bg-slate-100 dark:hover:bg-slate-800 ${saving() ? "opacity-50" : ""}`}
          aria-label={t("tableCells.edit", {
            displayName: props.field.displayName,
            text: text() || t("tableCells.empty"),
          })}
          onClick={() => setEditing(true)}
        >
          <span class="line-clamp-2 break-words">{text()}</span>
        </button>
      </Match>
    </Switch>
  );
}

function InlineInput(props: {
  kind: InlineKind;
  label: string;
  value: unknown;
  options: { value: string; label: string }[];
  onCommit: (value: unknown) => void;
  onCancel: () => void;
}) {
  let done = false;
  const commit = (raw: string) => {
    if (done) return;
    done = true;
    if (props.kind === "number") props.onCommit(raw.trim() === "" ? null : Number(raw));
    else props.onCommit(raw === "" ? null : raw);
  };
  const cancel = () => {
    done = true;
    props.onCancel();
  };
  const inputClass =
    "w-full min-w-24 rounded border border-indigo-500 bg-white px-1.5 py-0.5 text-sm outline-none dark:bg-slate-950";
  return (
    <Show
      when={props.kind === "enum"}
      fallback={
        <input
          ref={(el) => queueMicrotask(() => el.focus())}
          class={inputClass}
          aria-label={props.label}
          type={props.kind === "number" ? "number" : props.kind === "date" ? "date" : "text"}
          value={props.value === null || props.value === undefined ? "" : String(props.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit(event.currentTarget.value);
            } else if (event.key === "Escape") {
              event.preventDefault();
              cancel();
            }
          }}
          onBlur={(event) => commit(event.currentTarget.value)}
        />
      }
    >
      <select
        ref={(el) => queueMicrotask(() => el.focus())}
        class={inputClass}
        aria-label={props.label}
        value={typeof props.value === "string" ? props.value : ""}
        onChange={(event) => commit(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            cancel();
          }
        }}
        onBlur={(event) => commit(event.currentTarget.value)}
      >
        <option value="">—</option>
        <For each={props.options}>
          {(option) => <option value={option.value}>{option.label}</option>}
        </For>
      </select>
    </Show>
  );
}
