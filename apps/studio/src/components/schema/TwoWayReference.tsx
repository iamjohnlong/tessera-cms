import {
  cardinalityLabel,
  type FieldDef,
  humanizeApiId,
  type ModelDef,
  newId,
  pairOfInverse,
  pairsOfOwner,
  type SchemaSnapshot,
  toFieldApiId,
} from "@tessera/core";
import { Badge, SelectField, SwitchField, TextField } from "@tessera/ui";
import { For, Show } from "solid-js";
import { useWorkspace } from "~/lib/workspace";
import { FormSection } from "./schemaUi";

/**
 * Two-way references in the schema builder (docs/SCHEMA.md): a reference field can have an
 * inverse field on each model it references. The drawer of the owning field declares them;
 * they're created, renamed and deleted with it, in the same changeset.
 */

/** The inverse field a reference field has (or gets) on one model it references. */
export interface InverseSetting {
  enabled: boolean;
  displayName: string;
  apiId: string;
  /** Whether an entry of the referenced model can be linked from many entries. */
  list: boolean;
  /** The apiId was typed, so it no longer follows the display name. */
  apiIdEdited: boolean;
}

/** By the id of the referenced model. */
export type InverseSettings = Record<string, InverseSetting>;

/** The inverse fields `field` of `model` has now. */
export function inverseSettingsOf(
  snapshot: SchemaSnapshot,
  model: ModelDef,
  field: FieldDef | undefined,
): InverseSettings {
  if (!field) return {};
  return Object.fromEntries(
    pairsOfOwner(snapshot, model.id, field.id).map((pair) => [
      pair.inverseModel.id,
      {
        enabled: true,
        displayName: pair.inverse.displayName,
        apiId: pair.inverse.apiId,
        list: pair.inverse.list,
        apiIdEdited: true,
      },
    ]),
  );
}

/** What a model's inverse of a field of `owner` is called until someone names it. */
function defaultSetting(owner: ModelDef): InverseSetting {
  const displayName = humanizeApiId(owner.pluralApiId);
  return {
    enabled: false,
    displayName,
    apiId: toFieldApiId(displayName),
    list: true,
    apiIdEdited: false,
  };
}

/**
 * `next` with the inverse fields of `field` (of the model `ownerId`) as `settings` say: added
 * on the models that turned one on, renamed where it changed, and removed where it's off or the
 * field stopped referencing the model.
 */
export function withInverseFields(
  next: SchemaSnapshot,
  ownerId: string,
  field: FieldDef,
  settings: InverseSettings,
): SchemaSnapshot {
  const allowed = field.type === "reference" ? (field.config?.allowedModelIds ?? []) : [];
  const isInverse = (other: FieldDef) =>
    other.config?.inverseOf?.modelId === ownerId && other.config.inverseOf.fieldId === field.id;
  return {
    ...next,
    models: next.models.map((model) => {
      const setting = allowed.includes(model.id) ? settings[model.id] : undefined;
      const existing = model.fields.find(isInverse);
      if (!setting?.enabled) {
        return existing
          ? { ...model, fields: model.fields.filter((other) => !isInverse(other)) }
          : model;
      }
      const named = {
        apiId: setting.apiId,
        displayName: setting.displayName.trim(),
        list: setting.list,
      };
      if (existing) {
        return {
          ...model,
          fields: model.fields.map((other) => (isInverse(other) ? { ...other, ...named } : other)),
        };
      }
      const inverse: FieldDef = {
        id: newId("fld"),
        ...named,
        type: "reference",
        required: false,
        unique: false,
        localized: false,
        visibility: "readWrite",
        filterable: false,
        searchable: false,
        config: { allowedModelIds: [ownerId], inverseOf: { modelId: ownerId, fieldId: field.id } },
      };
      return { ...model, fields: [...model.fields, inverse] };
    }),
  };
}

/**
 * The owning field's "Two-way reference" section: per referenced model, whether it shows the
 * link back, under which name, and whether one of its entries takes one or many.
 */
export function TwoWaySection(props: {
  model: ModelDef;
  /** The owning field as the form has it. */
  list: boolean;
  allowedModelIds: readonly string[];
  value: InverseSettings;
  onValueChange: (value: InverseSettings) => void;
}) {
  const workspace = useWorkspace();
  const targets = () =>
    workspace().snapshot.models.filter((model) => props.allowedModelIds.includes(model.id));
  const settingOf = (target: ModelDef) => props.value[target.id] ?? defaultSetting(props.model);
  const set = (target: ModelDef, patch: Partial<InverseSetting>) =>
    props.onValueChange({ ...props.value, [target.id]: { ...settingOf(target), ...patch } });
  const cardinality = (inverseList: boolean) =>
    props.list ? (inverseList ? "n:m" : "1:n") : inverseList ? "n:1" : "1:1";

  return (
    <Show when={targets().length > 0}>
      <FormSection
        title="Two-way reference"
        description={`The links are stored here, on ${props.model.displayName}. A referenced model can show them too, as a field that lists the ${props.model.displayName} entries pointing at each of its entries. That field stores nothing, so both sides always agree.`}
      >
        <div class="flex flex-col divide-y divide-line rounded-lg border border-line">
          <For each={targets()}>
            {(target) => (
              <div class="flex flex-col gap-3 px-3.5 py-3">
                <SwitchField
                  label={`Show on ${target.displayName}`}
                  description={`Adds an inverse field to ${target.displayName}. Editing it there saves the ${props.model.displayName} entries.`}
                  checked={settingOf(target).enabled}
                  onCheckedChange={(enabled) => set(target, { enabled })}
                />
                <Show when={settingOf(target).enabled}>
                  <div class="grid grid-cols-2 gap-3">
                    <TextField
                      label={`Field name on ${target.displayName}`}
                      value={settingOf(target).displayName}
                      onValueChange={(displayName) =>
                        set(target, {
                          displayName,
                          ...(settingOf(target).apiIdEdited
                            ? {}
                            : { apiId: toFieldApiId(displayName) }),
                        })
                      }
                    />
                    <TextField
                      label={`API ID on ${target.displayName}`}
                      value={settingOf(target).apiId}
                      onValueChange={(apiId) => set(target, { apiId, apiIdEdited: true })}
                    />
                  </div>
                  <SelectField
                    label={`A ${target.displayName} entry is linked from`}
                    description={`${props.model.displayName} → ${target.displayName} is ${cardinality(settingOf(target).list)}.${
                      settingOf(target).list
                        ? ""
                        : ` A ${target.displayName} entry that's already linked can't be linked from a second ${props.model.displayName} entry.`
                    }`}
                    options={[
                      { value: "many", label: `Many ${props.model.displayName} entries` },
                      { value: "one", label: `One ${props.model.displayName} entry` },
                    ]}
                    value={settingOf(target).list ? "many" : "one"}
                    onValueChange={(value) => set(target, { list: value !== "one" })}
                  />
                </Show>
              </div>
            )}
          </For>
        </div>
      </FormSection>
    </Show>
  );
}

/** In the drawer of an inverse field: what it is, and where its links are stored. */
export function InverseFieldNote(props: { model: ModelDef; field: FieldDef }) {
  const workspace = useWorkspace();
  const pair = () => pairOfInverse(workspace().snapshot, props.model, props.field);
  return (
    <Show when={pair()}>
      {(found) => (
        <div class="flex flex-col gap-1.5 rounded-lg border border-line bg-canvas/50 px-3 py-2.5 text-xs text-muted">
          <span class="flex items-center gap-2 text-[0.8125rem] font-medium text-ink">
            Inverse of {found().ownerModel.displayName} › {found().owner.displayName}
            <Badge tone="neutral">{cardinalityLabel(found())}</Badge>
          </span>
          <span>
            This field stores nothing. It lists the {found().ownerModel.displayName} entries whose “
            {found().owner.displayName}” points at the entry, and editing it saves those entries.
            Deleting it keeps the links, as a one-way reference; deleting “
            {found().owner.displayName}” on {found().ownerModel.displayName} deletes this field too.
          </span>
        </div>
      )}
    </Show>
  );
}

/** On a field's row: the other side of its two-way reference, when it has one. */
export function PairBadge(props: { field: FieldDef; class: string }) {
  const workspace = useWorkspace();
  const model = () =>
    workspace().snapshot.models.find((candidate) =>
      candidate.fields.some((field) => field.id === props.field.id),
    );
  const inverseOf = () => {
    const holder = model();
    return holder ? pairOfInverse(workspace().snapshot, holder, props.field) : null;
  };
  const owned = () => {
    const holder = model();
    return holder && props.field.type === "reference" && !props.field.config?.inverseOf
      ? pairsOfOwner(workspace().snapshot, holder.id, props.field.id)
      : [];
  };
  return (
    <>
      <Show when={inverseOf()}>
        {(pair) => (
          <span
            class={`${props.class} whitespace-nowrap`}
            title={`Stores nothing: lists the ${pair().ownerModel.displayName} entries whose “${pair().owner.displayName}” points at the entry (${cardinalityLabel(pair())})`}
          >
            Inverse of {pair().ownerModel.apiId}.{pair().owner.apiId}
          </span>
        )}
      </Show>
      <For each={owned()}>
        {(pair) => (
          <span
            class={`${props.class} whitespace-nowrap`}
            title={`Two-way reference (${cardinalityLabel(pair)}): ${pair.inverseModel.displayName} lists these entries in “${pair.inverse.displayName}”`}
          >
            Two-way ⇄ {pair.inverseModel.apiId}.{pair.inverse.apiId}
          </span>
        )}
      </For>
    </>
  );
}
