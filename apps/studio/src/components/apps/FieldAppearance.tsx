import { findLocation } from "@tessera/app-sdk/manifest";
import { useConvexMutation } from "@tessera/convex-solid";
import type { FieldDef, ModelDef } from "@tessera/core";
import { SelectField } from "@tessera/ui";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, Show } from "solid-js";
import { FormSection } from "~/components/schema/schemaUi";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { useEnvironmentApps } from "./apps";

const BUILT_IN = "builtin";

/**
 * A field's Appearance in the field drawer (docs/APPS.md): its built-in editor or an installed
 * app's field location that takes its type. Saved as soon as it's chosen; the schema itself
 * doesn't change. Shown only when an app could edit the field.
 */
export function FieldAppearance(props: { model: ModelDef; field: FieldDef }) {
  const workspace = useWorkspace();
  const apps = useEnvironmentApps();
  const assign = useConvexMutation(api.apps.assignField);
  const [saving, setSaving] = createSignal(false);
  const candidates = () =>
    apps().installations.filter((app) => {
      const location = findLocation(app.manifest, "field");
      return (
        location?.fieldTypes?.includes(props.field.type) && (!props.field.list || location.lists)
      );
    });
  const current = () =>
    apps().assignments.find(
      (assignment) =>
        assignment.modelId === props.model.id && assignment.fieldId === props.field.id,
    )?.installationId ?? null;
  const options = () => [
    { value: BUILT_IN, label: "Built-in editor" },
    ...candidates().map((app) => ({ value: app._id, label: app.manifest.name })),
  ];

  return (
    <Show when={candidates().length > 0 || current()}>
      <FormSection
        title="Appearance"
        description="How editors fill in this field. Saved right away; the schema doesn't change."
      >
        <SelectField
          label="Editor"
          options={options()}
          value={current() ?? BUILT_IN}
          disabled={saving() || !workspace().permissions.includes("schema:write")}
          onValueChange={(value) => {
            const installation = candidates().find((app) => app._id === value);
            if ((installation?._id ?? null) === current()) return;
            setSaving(true);
            assign({
              environmentId: workspace().environment._id,
              modelId: props.model.id,
              fieldId: props.field.id,
              installationId: installation?._id ?? null,
            })
              .then(() =>
                toast(
                  installation
                    ? `${props.field.displayName} is edited with ${installation.manifest.name}`
                    : `${props.field.displayName} uses its built-in editor`,
                ),
              )
              .catch((error: unknown) =>
                toast("Couldn't change the editor", { description: toAppError(error).message }),
              )
              .finally(() => setSaving(false));
          }}
        />
      </FormSection>
    </Show>
  );
}
