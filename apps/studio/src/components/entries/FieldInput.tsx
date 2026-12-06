import type { FieldDef } from "@tessera/core";
import {
  DateField,
  DateTimeField,
  MultiSelectField,
  NumberField,
  SelectField,
  SwitchField,
  TextAreaField,
  TextField,
} from "@tessera/ui";
import { Match, Switch } from "solid-js";
import { AssetField } from "~/components/assets/AssetField";
import { RichTextEditor } from "~/components/richtext/RichTextEditor";
import type { FormErrors } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import { ComponentField } from "./ComponentField";
import { widgetOf } from "./formValues";
import { ReferenceField } from "./ReferenceField";

/**
 * The editor for one field's form value, by field type. `path` names the value the way the API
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
}) {
  const workspace = useWorkspace();
  const common = () => ({
    label: props.field.displayName,
    name: props.path,
    required: props.field.required,
    error: props.errors[props.path],
    description: props.field.description,
  });
  const widget = () => widgetOf(props.field);
  const text = () => (typeof props.value === "string" ? props.value : null);
  const enumOptions = () =>
    workspace()
      .snapshot.enumerations.find((e) => e.id === props.field.config?.enumerationId)
      ?.values.map((value) => ({ value: value.apiId, label: value.displayName })) ?? [];

  return (
    <Switch>
      <Match when={widget() === "text"}>
        <TextField {...common()} value={text() ?? ""} onValueChange={props.onValueChange} />
      </Match>
      <Match when={widget() === "textarea"}>
        <TextAreaField {...common()} value={text() ?? ""} onValueChange={props.onValueChange} />
      </Match>
      <Match when={widget() === "number"}>
        <NumberField
          {...common()}
          step={props.field.type === "int" ? 1 : undefined}
          value={typeof props.value === "number" ? props.value : null}
          onValueChange={props.onValueChange}
        />
      </Match>
      <Match when={widget() === "switch"}>
        <SwitchField
          {...common()}
          checked={props.value === true}
          onCheckedChange={props.onValueChange}
        />
      </Match>
      <Match when={widget() === "date"}>
        <DateField {...common()} value={text()} onValueChange={props.onValueChange} />
      </Match>
      <Match when={widget() === "datetime"}>
        <DateTimeField {...common()} value={text()} onValueChange={props.onValueChange} />
      </Match>
      <Match when={widget() === "enum" && props.field.list}>
        <MultiSelectField
          {...common()}
          options={enumOptions()}
          value={
            Array.isArray(props.value)
              ? props.value.filter((item): item is string => typeof item === "string")
              : []
          }
          onValueChange={props.onValueChange}
        />
      </Match>
      <Match when={widget() === "enum"}>
        <SelectField
          {...common()}
          options={enumOptions()}
          value={text()}
          onValueChange={props.onValueChange}
        />
      </Match>
      <Match when={widget() === "reference"}>
        <ReferenceField
          {...common()}
          field={props.field}
          locale={props.locale}
          value={props.value}
          onValueChange={props.onValueChange}
        />
      </Match>
      <Match when={widget() === "asset"}>
        <AssetField
          {...common()}
          field={props.field}
          value={props.value}
          onValueChange={props.onValueChange}
        />
      </Match>
      <Match when={widget() === "richText"}>
        <RichTextEditor
          {...common()}
          field={props.field}
          locale={props.locale}
          value={props.value}
          onValueChange={props.onValueChange}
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
        />
      </Match>
      <Match when={widget() === "json"}>
        <TextAreaField
          {...common()}
          description={props.field.description ?? "JSON"}
          rows={6}
          value={text() ?? ""}
          onValueChange={props.onValueChange}
        />
      </Match>
    </Switch>
  );
}
