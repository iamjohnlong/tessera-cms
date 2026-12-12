import {
  type FieldGroupDef,
  type FieldGroupKind,
  type ModelDef,
  newId,
  toFieldApiId,
} from "@tessera-cms/core";
import { Icon, SwitchField, TextField } from "@tessera-cms/ui";
import { createSignal, For, Show } from "solid-js";
import { t } from "~/i18n";
import { createForm } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import { GROUP_KIND_META } from "./labels";
import { IssueList, useSchemaEdit } from "./schemaEdit";
import { FormSection, SchemaDrawer } from "./schemaUi";

interface GroupFormValues extends Record<string, unknown> {
  displayName: string;
  apiId: string;
  kind: FieldGroupKind;
  description: string;
  collapsed: boolean;
}

const toFormValues = (group: FieldGroupDef | undefined): GroupFormValues => ({
  displayName: group?.displayName ?? "",
  apiId: group?.apiId ?? "",
  kind: group?.kind ?? "section",
  description: group?.description ?? "",
  collapsed: group?.collapsed ?? false,
});

/**
 * Adds a field group (a tab or a section of the entry editor) to `model`, or edits `group`.
 * Groups are layout only: saving one never touches content.
 */
export function GroupDrawer(props: {
  model: ModelDef;
  group?: FieldGroupDef;
  triggerRef?: (element: HTMLButtonElement) => void;
}) {
  const workspace = useWorkspace();
  const edit = useSchemaEdit();
  const [open, setOpen] = createSignal(false);
  const [issues, setIssues] = createSignal<string[]>([]);
  const [apiIdEdited, setApiIdEdited] = createSignal(false);

  const form = createForm<GroupFormValues>({
    defaultValues: toFormValues(props.group),
    onSubmit: async (values) => {
      if (!values.displayName.trim()) {
        setIssues([]);
        form.setErrors({ displayName: t("common.enterAName") });
        return;
      }
      const description = values.description.trim();
      const group: FieldGroupDef = {
        id: props.group?.id ?? newId("grp"),
        apiId: values.apiId,
        displayName: values.displayName.trim(),
        kind: values.kind,
        ...(description ? { description } : {}),
        ...(values.kind === "section" && values.collapsed ? { collapsed: true } : {}),
      };
      const groups = props.model.groups ?? [];
      const model: ModelDef = {
        ...props.model,
        groups: props.group
          ? groups.map((existing) => (existing.id === group.id ? group : existing))
          : [...groups, group],
      };
      const snapshot = workspace().snapshot;
      const result = await edit(
        `${props.group ? t("common.update") : t("common.add")} group ${props.model.apiId}.${group.apiId}`,
        { ...snapshot, models: snapshot.models.map((m) => (m.id === model.id ? model : m)) },
        `${props.group ? t("common.updated") : t("common.added")} ${group.displayName}`,
      );
      if (result === null) return;
      setIssues(result);
      if (result.length === 0) setOpen(false);
    },
  });

  const onOpenChange = (next: boolean) => {
    if (next) {
      form.reset(toFormValues(props.group));
      setIssues([]);
      setApiIdEdited(props.group !== undefined);
    }
    setOpen(next);
  };

  const kind = () => form.values().kind;

  return (
    <SchemaDrawer
      trigger={
        props.group ? (
          <Icon name="pencil" class="size-3.5" />
        ) : (
          <>
            <Icon name="plus" class="size-3.5" />
            {t("groupDrawer.addGroup")}
          </>
        )
      }
      triggerLabel={
        props.group ? t("groupDrawer.editGroup", { apiId: props.group.apiId }) : undefined
      }
      triggerVariant={props.group ? "ghost" : "outline"}
      triggerSize="sm"
      triggerIconOnly={props.group !== undefined}
      triggerRef={props.triggerRef}
      title={
        props.group
          ? t("groupDrawer.edit", { displayName: props.group.displayName })
          : t("groupDrawer.addFieldGroup")
      }
      description={t("groupDrawer.groupsArrangeFieldsInTheEntry")}
      icon={
        <span class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-muted">
          <Icon name={GROUP_KIND_META[kind()].icon} class="size-[18px]" />
        </span>
      }
      open={open()}
      onOpenChange={onOpenChange}
      onSubmit={() => void form.submit()}
      submitLabel={props.group ? t("groupDrawer.saveGroup") : t("groupDrawer.addGroup")}
      submitting={form.isSubmitting()}
    >
      <FormSection title={t("common.kind")}>
        <fieldset class="grid grid-cols-2 gap-2">
          <legend class="sr-only">{t("common.kind")}</legend>
          <For each={["section", "tab"] as const}>
            {(value) => (
              <label class="flex cursor-pointer flex-col items-start gap-1.5 rounded-lg border border-line bg-surface p-3 shadow-xs transition-colors hover:border-zinc-300 has-checked:border-brand has-checked:bg-brand-soft has-checked:ring-1 has-checked:ring-brand has-focus-visible:outline-2 has-focus-visible:outline-brand dark:hover:border-zinc-700">
                <input
                  type="radio"
                  name="group-kind"
                  value={value}
                  class="sr-only"
                  checked={kind() === value}
                  onChange={() => form.setValue("kind", value)}
                />
                <Icon
                  name={GROUP_KIND_META[value].icon}
                  class={`size-4 ${kind() === value ? "text-brand" : "text-muted"}`}
                />
                <span class="text-[0.8125rem] font-medium">{GROUP_KIND_META[value].label}</span>
                <span class="text-xs text-muted">{GROUP_KIND_META[value].description}</span>
              </label>
            )}
          </For>
        </fieldset>
        <p class="text-xs text-muted">{t("groupDrawer.fieldsWithoutAGroupComeFirst")}</p>
      </FormSection>
      <FormSection title={t("common.basics")}>
        <div class="grid grid-cols-2 gap-3">
          <TextField
            label={t("common.displayName")}
            error={form.errors().displayName}
            value={form.values().displayName}
            onValueChange={(value) => {
              form.setValue("displayName", value);
              if (!apiIdEdited()) form.setValue("apiId", toFieldApiId(value));
            }}
          />
          <TextField
            label={t("common.apiId")}
            description={t("groupDrawer.namesTheGroupInTesseraConfig")}
            value={form.values().apiId}
            onValueChange={(value) => {
              setApiIdEdited(true);
              form.setValue("apiId", value);
            }}
          />
        </div>
        <TextField
          label={t("common.description")}
          description={t("groupDrawer.shownToEditorsUnderTheGroups")}
          value={form.values().description}
          onValueChange={(value) => form.setValue("description", value)}
        />
        <Show when={kind() === "section"}>
          <div class="rounded-lg border border-line px-3.5 py-3">
            <SwitchField
              label={t("groupDrawer.startCollapsed")}
              description={t("groupDrawer.editorsOpenItWhenTheyNeed")}
              checked={form.values().collapsed}
              onCheckedChange={(checked) => form.setValue("collapsed", checked)}
            />
          </div>
        </Show>
      </FormSection>
      <IssueList issues={issues()} />
    </SchemaDrawer>
  );
}
