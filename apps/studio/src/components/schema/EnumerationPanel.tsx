import { useNavigate } from "@tanstack/solid-router";
import { type EnumerationDef, type EnumerationValue, newId } from "@tessera/core";
import { Button, FormDrawer, TextField } from "@tessera/ui";
import { createSignal, For, Show } from "solid-js";
import { createForm } from "~/lib/form";
import { toModelApiId } from "~/lib/naming";
import { useWorkspace } from "~/lib/workspace";
import { IssueList, useSchemaEdit } from "./schemaEdit";

export function EnumerationDetail(props: { enumeration: EnumerationDef }) {
  const workspace = useWorkspace();
  const edit = useSchemaEdit();
  const usedBy = () =>
    workspace().snapshot.models.flatMap((model) =>
      model.fields
        .filter((field) => field.config?.enumerationId === props.enumeration.id)
        .map((field) => `${model.apiId}.${field.apiId}`),
    );

  const remove = () => {
    const snapshot = workspace().snapshot;
    void edit(
      `Delete enumeration ${props.enumeration.apiId}`,
      {
        ...snapshot,
        enumerations: snapshot.enumerations.filter((e) => e.id !== props.enumeration.id),
      },
      `Deleted ${props.enumeration.displayName}`,
    );
  };

  return (
    <div class="flex flex-col gap-4">
      <div class="flex items-start justify-between gap-4">
        <div>
          <h1 class="text-xl font-semibold">{props.enumeration.displayName}</h1>
          <p class="font-mono text-xs text-muted">{props.enumeration.apiId}</p>
        </div>
        <Show when={workspace().permissions.includes("schema:write")}>
          <div class="flex gap-2">
            <Button
              variant="destructive"
              disabled={usedBy().length > 0}
              title={usedBy().length > 0 ? "Remove the fields that use it first" : undefined}
              onClick={remove}
            >
              Delete enumeration
            </Button>
            <EnumerationDrawer enumeration={props.enumeration} />
          </div>
        </Show>
      </div>
      <Show when={usedBy().length > 0}>
        <p class="text-sm text-muted">Used by {usedBy().join(", ")}</p>
      </Show>
      <table class="w-full border-collapse text-sm" aria-label="Values">
        <thead class="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
          <tr>
            <th class="px-3 py-2 font-medium">Value</th>
            <th class="px-3 py-2 font-medium">API ID</th>
          </tr>
        </thead>
        <tbody>
          <For each={props.enumeration.values}>
            {(value) => (
              <tr class="border-b border-line">
                <td class="px-3 py-2">{value.displayName}</td>
                <td class="px-3 py-2 font-mono">{value.apiId}</td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </div>
  );
}

interface EnumerationFormValues extends Record<string, unknown> {
  displayName: string;
  apiId: string;
  values: EnumerationValue[];
}

const emptyValue = (): EnumerationValue => ({ id: newId("val"), apiId: "", displayName: "" });

/** Creates an enumeration, or edits `enumeration` when given. Removing a value is destructive. */
export function EnumerationDrawer(props: { enumeration?: EnumerationDef }) {
  const workspace = useWorkspace();
  const edit = useSchemaEdit();
  const navigate = useNavigate({ from: "/projects/$slug/schema" });
  const [open, setOpen] = createSignal(false);
  const [issues, setIssues] = createSignal<string[]>([]);
  const [apiIdEdited, setApiIdEdited] = createSignal(false);

  const initialValues = (): EnumerationFormValues => ({
    displayName: props.enumeration?.displayName ?? "",
    apiId: props.enumeration?.apiId ?? "",
    values: props.enumeration?.values ?? [emptyValue()],
  });

  const form = createForm<EnumerationFormValues>({
    defaultValues: initialValues(),
    onSubmit: async (values) => {
      const enumeration: EnumerationDef = {
        id: props.enumeration?.id ?? newId("enm"),
        apiId: values.apiId,
        displayName: values.displayName.trim(),
        values: values.values
          .filter((value) => value.displayName.trim() || value.apiId)
          .map((value) => ({ ...value, displayName: value.displayName.trim() })),
      };
      const snapshot = workspace().snapshot;
      const enumerations = props.enumeration
        ? snapshot.enumerations.map((e) => (e.id === enumeration.id ? enumeration : e))
        : [...snapshot.enumerations, enumeration];
      const result = await edit(
        `${props.enumeration ? "Update" : "Create"} enumeration ${enumeration.apiId}`,
        { ...snapshot, enumerations },
        `${props.enumeration ? "Updated" : "Created"} ${enumeration.displayName}`,
      );
      if (result === null) return;
      setIssues(result);
      if (result.length > 0) return;
      setOpen(false);
      if (!props.enumeration) {
        await navigate({ search: (prev) => ({ ...prev, enum: enumeration.id, model: undefined }) });
      }
    },
  });

  const onOpenChange = (next: boolean) => {
    if (next) {
      form.reset(initialValues());
      setIssues([]);
      setApiIdEdited(props.enumeration !== undefined);
    }
    setOpen(next);
  };

  const setRow = (index: number, row: EnumerationValue) =>
    form.setValue(
      "values",
      form.values().values.map((value, i) => (i === index ? row : value)),
    );

  return (
    <FormDrawer
      trigger={props.enumeration ? "Edit enumeration" : "Add enumeration"}
      triggerVariant={props.enumeration ? "outline" : "solid"}
      title={props.enumeration ? `Edit ${props.enumeration.displayName}` : "Add enumeration"}
      open={open()}
      onOpenChange={onOpenChange}
      onSubmit={() => void form.submit()}
      submitLabel={props.enumeration ? "Save enumeration" : "Create enumeration"}
      submitting={form.isSubmitting()}
    >
      <TextField
        label="Display name"
        value={form.values().displayName}
        onValueChange={(value) => {
          form.setValue("displayName", value);
          if (!apiIdEdited()) form.setValue("apiId", toModelApiId(value));
        }}
      />
      <TextField
        label="API ID"
        description="The enum type name in the GraphQL API."
        value={form.values().apiId}
        onValueChange={(value) => {
          setApiIdEdited(true);
          form.setValue("apiId", value);
        }}
      />
      <fieldset class="flex flex-col gap-3">
        <legend class="mb-2 text-sm font-medium">Values</legend>
        {/* Keyed by value id, so a row keeps its inputs (and focus) while its object is replaced. */}
        <For each={form.values().values} keyed={(value) => value.id}>
          {(value, index) => (
            <div class="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
              <TextField
                label={`Value ${index() + 1}`}
                value={value().displayName}
                onValueChange={(displayName) =>
                  setRow(index(), {
                    ...value(),
                    displayName,
                    // The API ID follows the name until it's edited by hand.
                    apiId:
                      value().apiId === toModelApiId(value().displayName)
                        ? toModelApiId(displayName)
                        : value().apiId,
                  })
                }
              />
              <TextField
                label={`Value ${index() + 1} API ID`}
                value={value().apiId}
                onValueChange={(apiId) => setRow(index(), { ...value(), apiId })}
              />
              <Button
                variant="outline"
                aria-label={`Remove value ${index() + 1}`}
                onClick={() =>
                  form.setValue(
                    "values",
                    form.values().values.filter((_, i) => i !== index()),
                  )
                }
              >
                Remove
              </Button>
            </div>
          )}
        </For>
        <Button
          variant="outline"
          onClick={() => form.setValue("values", [...form.values().values, emptyValue()])}
        >
          Add value
        </Button>
      </fieldset>
      <IssueList issues={issues()} />
    </FormDrawer>
  );
}
