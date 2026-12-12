import type { JSX } from "@solidjs/web";
import type { FieldDef, FieldGroupDef, ModelDef } from "@tessera-cms/core";
import { Badge, Icon } from "@tessera-cms/ui";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/solid/collapsible";
import { createEffect, createSignal, Show } from "solid-js";
import { t } from "~/i18n";
import type { FormErrors } from "~/lib/form";

export interface FieldSectionLayout {
  group: FieldGroupDef;
  fields: FieldDef[];
}

/** One tab of the editor: fields first, then titled sections. */
export interface FieldPanel {
  /** "content" for the fields without a tab; otherwise the tab group's id. */
  value: string;
  label: string;
  description?: string | undefined;
  fields: FieldDef[];
  sections: FieldSectionLayout[];
}

/**
 * How a model's fields are laid out by its groups. Ungrouped fields come first; with tab groups,
 * they and the sections share a leading "Content" tab and each tab group gets a tab of its own.
 * `sectionsOnly` renders tab groups as sections (inside components, so tabs never nest). Groups
 * without fields are left out. `tabs` is false when there is a single panel to show.
 */
export function fieldPanels(
  model: ModelDef,
  sectionsOnly = false,
): { tabs: boolean; panels: FieldPanel[] } {
  const groupIds = Object.fromEntries((model.groups ?? []).map((group) => [group.id, true]));
  const ungrouped = model.fields.filter((field) => !field.groupId || !groupIds[field.groupId]);
  const groups = (model.groups ?? [])
    .map((group) => ({
      group,
      fields: model.fields.filter((field) => field.groupId === group.id),
    }))
    .filter((entry) => entry.fields.length > 0);
  const tabbed = !sectionsOnly && groups.some((entry) => entry.group.kind === "tab");
  const sections = tabbed ? groups.filter((entry) => entry.group.kind === "section") : groups;
  const content: FieldPanel = {
    value: "content",
    label: t("common.content"),
    fields: ungrouped,
    sections,
  };
  if (!tabbed) return { tabs: false, panels: [content] };
  return {
    tabs: true,
    panels: [
      ...(ungrouped.length > 0 || sections.length > 0 ? [content] : []),
      ...groups
        .filter((entry) => entry.group.kind === "tab")
        .map((entry) => ({
          value: entry.group.id,
          label: entry.group.displayName,
          description: entry.group.description,
          fields: entry.fields,
          sections: [],
        })),
    ],
  };
}

/** The errors that belong to `fields`, nested values included; `prefix` is their parent's path. */
export function countErrors(errors: FormErrors, fields: readonly FieldDef[], prefix = ""): number {
  return Object.keys(errors).filter((path) =>
    fields.some((field) => {
      const own = `${prefix}${field.apiId}`;
      return path === own || path.startsWith(`${own}.`) || path.startsWith(`${own}[`);
    }),
  ).length;
}

/** Every field a panel shows, its sections' included. */
export const panelFields = (panel: FieldPanel) => [
  ...panel.fields,
  ...panel.sections.flatMap((section) => section.fields),
];

/** An error count on a tab or a closed section. */
export function ErrorCount(props: { count: number }) {
  return (
    <Show when={props.count > 0}>
      <Badge tone="danger">
        {props.count}
        <span class="sr-only">{t("fieldGroups.errors", { count: props.count })}</span>
      </Badge>
    </Show>
  );
}

/**
 * A titled group of fields that opens and closes; it starts closed when the group says so and
 * opens by itself when one of its fields gets an error. Closed fields stay mounted, so editors
 * keep their state.
 */
export function FieldSection(props: {
  group: FieldGroupDef;
  errors: number;
  /** Sections inside a component block sit on a tinted background and are quieter. */
  nested?: boolean;
  children: JSX.Element;
}) {
  const [open, setOpen] = createSignal(!props.group.collapsed);
  createEffect(
    () => props.errors > 0,
    (hasErrors) => {
      if (hasErrors) setOpen(true);
    },
  );
  return (
    <Collapsible
      open={open()}
      onOpenChange={(next) => setOpen(next)}
      class={`group/section flex flex-col rounded-xl border border-line ${props.nested ? "bg-surface/60" : "bg-surface shadow-xs"}`}
    >
      <CollapsibleTrigger
        class={`flex w-full items-center gap-2.5 rounded-xl border-0 bg-transparent text-start transition-colors hover:bg-canvas/60 ${props.nested ? "px-3 py-2" : "px-4 py-3"}`}
      >
        <Icon
          name="chevronDown"
          class="size-4 shrink-0 text-muted transition-transform group-data-closed/section:-rotate-90"
        />
        <span class="flex min-w-0 flex-1 flex-col">
          <span
            class={`truncate font-semibold text-ink ${props.nested ? "text-[0.8125rem]" : "text-[0.9375rem]"}`}
          >
            {props.group.displayName}
          </span>
          <Show when={props.group.description}>
            <span class="truncate text-xs font-normal text-muted">{props.group.description}</span>
          </Show>
        </span>
        <Show when={!open()}>
          <ErrorCount count={props.errors} />
        </Show>
      </CollapsibleTrigger>
      <CollapsiblePanel keepMounted>
        <div
          class={`flex flex-col border-t border-line ${props.nested ? "gap-5 px-3 py-4" : "gap-6 px-4 pt-5 pb-6"}`}
        >
          {props.children}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
