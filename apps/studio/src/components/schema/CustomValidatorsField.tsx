import { useQuery } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { convexQuery } from "@tessera-cms/convex-solid";
import { MultiSelectField, Skeleton } from "@tessera-cms/ui";
import { Loading, Show } from "solid-js";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";
import { FormSection } from "./schemaUi";

/**
 * A field's custom validators (FS-07, docs/CUSTOM-VALIDATORS.md): the environment's validators,
 * from Settings → Validators, that the field's values must pass.
 */
export function CustomValidatorsSection(props: {
  value: string[];
  onChange: (value: string[]) => void;
}) {
  const workspace = useWorkspace();
  return (
    <FormSection
      title={t("customValidatorsField.customValidation")}
      description={t("customValidatorsField.yourOwnChecksWrittenInTypescript")}
    >
      <Loading fallback={<Skeleton class="h-9 w-full" />}>
        <ValidatorPicker value={props.value} onChange={props.onChange} />
      </Loading>
      <Link
        to="/projects/$slug/settings"
        params={{ slug: workspace().project.slug }}
        search={{ section: "validators" }}
        class="link self-start text-xs"
      >
        {t("customValidatorsField.manageValidators")}
      </Link>
    </FormSection>
  );
}

function ValidatorPicker(props: { value: string[]; onChange: (value: string[]) => void }) {
  const workspace = useWorkspace();
  const validators = useQuery(() =>
    convexQuery(api.validators.list, { environmentId: workspace().environment._id }),
  );
  return (
    <Show when={validators.data}>
      {(list) => (
        <MultiSelectField
          label={t("common.validators")}
          placeholder={
            list().length > 0 ? t("common.none") : t("customValidatorsField.noValidatorsYet")
          }
          options={list().map((validator) => ({
            value: validator.validatorId,
            label: validator.name,
          }))}
          value={props.value}
          onValueChange={props.onChange}
        />
      )}
    </Show>
  );
}
