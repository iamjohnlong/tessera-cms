import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import {
  CONDITION_FIELD_TYPES,
  CONTENT_ACTION_INFO,
  CONTENT_ACTIONS,
  type ConditionOp,
  type ContentAction,
  type ContentRule,
  type FieldAccess,
  type FieldAccessLevel,
  type FieldDef,
  STAGED_ACTIONS,
} from "@tessera-cms/core";
import {
  Button,
  Icon,
  IconButton,
  MultiSelectField,
  NumberField,
  SelectField,
  TextField,
} from "@tessera-cms/ui";
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from "@ui-sdk/solid/drawer";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Show } from "solid-js";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { roleText } from "~/lib/permissionText";
import { useWorkspace } from "~/lib/workspace";
import { FormError } from "./parts";

/**
 * Content rules (SEC-03) and field access (SEC-04) of a custom role: which content its members
 * may act on, and which fields they can't see or change. See docs/PERMISSIONS.md.
 */

export interface RoleWithAccess {
  _id: Id<"roles">;
  name: string;
  permissions: string[];
  publishStages?: string[];
  contentRules?: ContentRule[];
  fieldAccess?: FieldAccess[];
}

/** "2 content rules · 3 fields limited", under a role's permissions; nothing without either. */
export function RoleAccessSummary(props: { role: RoleWithAccess }) {
  const parts = () =>
    [
      props.role.contentRules?.length
        ? t("roleAccess.content", { count: props.role.contentRules.length })
        : "",
      props.role.fieldAccess?.length
        ? t("roleAccess.limited", { count: props.role.fieldAccess.length })
        : "",
    ].filter(Boolean);
  return (
    <Show when={parts().length > 0}>
      <span class="inline-flex items-center gap-1 text-xs text-brand">
        <Icon name="filter" class="size-3" />
        {parts().join(" · ")}
      </span>
    </Show>
  );
}

const OPS: { value: ConditionOp; label: string }[] = [
  {
    value: "eq",
    get label() {
      return t("roleAccess.is");
    },
  },
  {
    value: "not",
    get label() {
      return t("common.isNot");
    },
  },
  {
    value: "in",
    get label() {
      return t("roleAccess.isOneOf");
    },
  },
];

const CONDITION_TYPES: Partial<Record<string, true>> = Object.fromEntries(
  CONDITION_FIELD_TYPES.map((type) => [type, true]),
);

const LEVELS: { value: FieldAccessLevel | "visible"; label: string }[] = [
  {
    value: "visible",
    get label() {
      return t("roleAccess.visible");
    },
  },
  {
    value: "readOnly",
    get label() {
      return t("common.readOnly");
    },
  },
  {
    value: "hidden",
    get label() {
      return t("roleAccess.hidden");
    },
  },
];

/**
 * Which custom role's content rules and field access an API token follows; a member whose own
 * role is limited must choose one no broader than theirs.
 */
export function TokenRoleField(props: {
  value: Id<"roles"> | "";
  onValueChange: (value: Id<"roles"> | "") => void;
}) {
  const workspace = useWorkspace();
  const roles = useQuery(() => convexQuery(api.roles.list, { projectId: workspace().project._id }));
  const custom = () => (roles.isSuccess ? roles.data.filter((role) => !role.system) : []);
  return (
    <SelectField
      label={t("roleAccess.contentRules")}
      description={t("roleAccess.followACustomRolesContentRules")}
      options={[
        { value: "none", label: t("roleAccess.noneEveryEntryAndField") },
        ...custom().map((role) => ({ value: role._id, label: roleText(role.name) })),
      ]}
      value={props.value || "none"}
      onValueChange={(value) =>
        props.onValueChange(custom().find((role) => role._id === value)?._id ?? "")
      }
    />
  );
}

/** A condition being edited: `text` holds what's typed for text, number and list values. */
interface DraftCondition {
  key: string;
  fieldId: string;
  op: ConditionOp;
  value: unknown;
  text: string;
}

/** A rule being edited; empty lists mean "every". */
interface DraftRule {
  key: string;
  actions: ContentAction[];
  modelIds: string[];
  locales: string[];
  stages: string[];
  environments: string[];
  where: DraftCondition[];
}

const draftOf = (rule: ContentRule): DraftRule => ({
  key: crypto.randomUUID(),
  actions: [...rule.actions],
  modelIds: [...(rule.modelIds ?? [])],
  locales: [...(rule.locales ?? [])],
  stages: [...(rule.stages ?? [])],
  environments: [...(rule.environments ?? [])],
  where: (rule.where ?? []).map((condition) => ({
    key: crypto.randomUUID(),
    ...condition,
    text: Array.isArray(condition.value)
      ? condition.value.join(", ")
      : condition.value === undefined || condition.value === null
        ? ""
        : String(condition.value),
  })),
});

/** A condition's value as the API takes it, from what the editor holds for `field`. */
function conditionValue(field: FieldDef | undefined, condition: DraftCondition): unknown {
  const numeric = field?.type === "int" || field?.type === "float";
  const textual = !numeric && field?.type !== "enum" && field?.type !== "boolean";
  if (condition.op === "in" && (textual || numeric)) {
    const items = condition.text
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    return numeric ? items.map(Number) : items;
  }
  return textual ? condition.text.trim() : condition.value;
}

/** The trigger and sheet editing one custom role's content rules and field access. */
export function RoleAccessDrawer(props: { role: RoleWithAccess }) {
  const workspace = useWorkspace();
  const update = useConvexMutation(api.roles.update);
  const environments = useQuery(() =>
    convexQuery(api.environments.listByProject, { projectId: workspace().project._id }),
  );
  const [open, setOpen] = createSignal(false);
  const [tab, setTab] = createSignal<"rules" | "fields">("rules");
  const [rules, setRules] = createSignal<DraftRule[]>([]);
  const [access, setAccess] = createSignal<FieldAccess[]>([]);
  const [modelId, setModelId] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [saving, setSaving] = createSignal(false);

  const snapshot = () => workspace().snapshot;
  const models = () => snapshot().models.filter((model) => model.kind !== "component");
  const modelOptions = () =>
    models().map((model) => ({ value: model.id, label: model.displayName }));
  const localeOptions = () =>
    workspace().environment.locales.map((locale) => ({
      value: locale.code,
      label: `${locale.displayName} (${locale.code})`,
    }));
  const stageOptions = () =>
    workspace().environment.stages.map((stage) => ({
      value: stage.apiId,
      label: stage.displayName,
    }));
  const environmentOptions = () =>
    (environments.isSuccess ? environments.data : [workspace().environment]).map((environment) => ({
      value: environment.apiId,
      label: environment.displayName,
    }));
  const allowsAction = (action: ContentAction) =>
    props.role.permissions.includes(CONTENT_ACTION_INFO[action].permission);

  const patchRule = (key: string, patch: Partial<DraftRule>) =>
    setRules(rules().map((rule) => (rule.key === key ? { ...rule, ...patch } : rule)));
  const patchCondition = (rule: DraftRule, key: string, patch: Partial<DraftCondition>) =>
    patchRule(rule.key, {
      where: rule.where.map((condition) =>
        condition.key === key ? { ...condition, ...patch } : condition,
      ),
    });

  const onOpenChange = (next: boolean) => {
    if (next) {
      setRules((props.role.contentRules ?? []).map(draftOf));
      setAccess([...(props.role.fieldAccess ?? [])]);
      setModelId(models()[0]?.id ?? null);
      setTab("rules");
      setError(null);
    }
    setOpen(next);
  };

  const onSave = async () => {
    const contentRules = rules().map((rule): ContentRule => {
      const model = snapshot().models.find((candidate) => candidate.id === rule.modelIds[0]);
      return {
        actions: rule.actions,
        ...(rule.modelIds.length > 0 ? { modelIds: rule.modelIds } : {}),
        ...(rule.locales.length > 0 ? { locales: rule.locales } : {}),
        ...(rule.stages.length > 0 ? { stages: rule.stages } : {}),
        ...(rule.environments.length > 0 ? { environments: rule.environments } : {}),
        ...(rule.where.length > 0
          ? {
              where: rule.where.map((condition) => ({
                fieldId: condition.fieldId,
                op: condition.op,
                value: conditionValue(
                  model?.fields.find((field) => field.id === condition.fieldId),
                  condition,
                ),
              })),
            }
          : {}),
      };
    });
    setSaving(true);
    setError(null);
    try {
      await update({
        roleId: props.role._id,
        name: roleText(props.role.name),
        permissions: props.role.permissions,
        ...(props.role.publishStages ? { publishStages: props.role.publishStages } : {}),
        contentRules,
        fieldAccess: access(),
      });
      toast(t("roleAccess.contentAccessSaved"), { description: roleText(props.role.name) });
      setOpen(false);
    } catch (cause) {
      setError(toAppError(cause).message);
    } finally {
      setSaving(false);
    }
  };

  const levelOf = (field: FieldDef) =>
    access().find((entry) => entry.modelId === modelId() && entry.fieldId === field.id)?.access ??
    "visible";
  const setLevel = (field: FieldDef, level: string) => {
    const others = access().filter(
      (entry) => !(entry.modelId === modelId() && entry.fieldId === field.id),
    );
    const model = modelId();
    setAccess(
      (level === "hidden" || level === "readOnly") && model
        ? [...others, { modelId: model, fieldId: field.id, access: level }]
        : others,
    );
  };

  return (
    <Drawer side="end" open={open()} onOpenChange={onOpenChange}>
      <DrawerTrigger
        data-variant="ghost"
        data-size="sm"
        aria-label={t("roleAccess.contentAccessOf", { name: roleText(props.role.name) })}
      >
        {t("common.access")}
      </DrawerTrigger>
      <DrawerBackdrop />
      <DrawerContent class="w-[min(46rem,95vw)] max-w-none gap-0 p-0">
        <form
          class="flex h-full min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void onSave();
          }}
        >
          <header class="flex flex-col gap-3 border-b border-line px-6 py-5">
            <div class="flex flex-col gap-1">
              <DrawerTitle class="text-base font-semibold tracking-tight">
                {t("roleAccess.contentAccess", { name: roleText(props.role.name) })}
              </DrawerTitle>
              <DrawerDescription class="text-[0.8125rem] text-muted">
                {t("roleAccess.narrowWhatThisRolesPermissionsAllow")}
              </DrawerDescription>
            </div>
            <SegmentedControl<string>
              aria-label={t("roleAccess.contentAccess2")}
              value={tab()}
              onValueChange={(value) => {
                if (value === "rules" || value === "fields") setTab(value);
              }}
              class="self-start"
            >
              <SegmentedControlIndicator />
              <SegmentedControlItem value="rules" class="h-[1.625rem] gap-1.5 px-2.5">
                <Trans
                  message="roleAccess.contentRules2"
                  values={{ count: rules().length }}
                  tags={{
                    span: (children) => (
                      <span class="text-xs text-muted tabular-nums">{children}</span>
                    ),
                  }}
                />
              </SegmentedControlItem>
              <SegmentedControlItem value="fields" class="h-[1.625rem] gap-1.5 px-2.5">
                <Trans
                  message="roleAccess.fieldAccess"
                  values={{ count: access().length }}
                  tags={{
                    span: (children) => (
                      <span class="text-xs text-muted tabular-nums">{children}</span>
                    ),
                  }}
                />
              </SegmentedControlItem>
            </SegmentedControl>
          </header>

          <div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-5">
            <Show when={tab() === "rules"}>
              <p class="m-0 rounded-lg bg-canvas px-3 py-2.5 text-[0.8125rem] text-muted">
                {t("roleAccess.anActionNoRuleNamesWorks")}
              </p>
              <For each={rules()} keyed={(rule) => rule.key}>
                {(rule, index) => {
                  const ruleModel = () =>
                    rule().modelIds.length === 1
                      ? snapshot().models.find((model) => model.id === rule().modelIds[0])
                      : undefined;
                  const conditionFields = () =>
                    ruleModel()?.fields.filter((field) => CONDITION_TYPES[field.type]) ?? [];
                  return (
                    <section
                      class="flex flex-col gap-4 rounded-xl border border-line bg-surface p-4 shadow-xs"
                      aria-label={t("roleAccess.rule", { value: index() + 1 })}
                    >
                      <div class="flex items-center justify-between gap-3">
                        <span class="text-sm font-semibold">
                          {t("roleAccess.rule", { value: index() + 1 })}
                        </span>
                        <IconButton
                          icon="trash"
                          variant="ghost"
                          size="sm"
                          label={t("roleAccess.removeRule", { value: index() + 1 })}
                          onClick={() => setRules(rules().filter((r) => r.key !== rule().key))}
                        />
                      </div>
                      <fieldset class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
                        <legend class="mb-2 p-0 text-[0.8125rem] font-medium">
                          {t("common.actions")}
                        </legend>
                        <div class="flex flex-wrap gap-1.5">
                          <For each={CONTENT_ACTIONS}>
                            {(action) => {
                              const on = () => rule().actions.includes(action);
                              return (
                                <button
                                  type="button"
                                  aria-pressed={on() ? "true" : "false"}
                                  disabled={!allowsAction(action)}
                                  title={
                                    allowsAction(action)
                                      ? undefined
                                      : t("roleAccess.theRoleDoesntHave", {
                                          permission: CONTENT_ACTION_INFO[action].permission,
                                        })
                                  }
                                  class={`inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[0.8125rem] ring-1 ring-inset transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                                    on()
                                      ? "bg-brand-soft text-brand ring-brand/30"
                                      : "text-ink ring-line hover:bg-canvas"
                                  }`}
                                  onClick={() =>
                                    patchRule(rule().key, {
                                      actions: on()
                                        ? rule().actions.filter((a) => a !== action)
                                        : [...rule().actions, action],
                                    })
                                  }
                                >
                                  <Show when={on()}>
                                    <Icon name="check" class="size-3" />
                                  </Show>
                                  {CONTENT_ACTION_INFO[action].label}
                                </button>
                              );
                            }}
                          </For>
                        </div>
                      </fieldset>
                      <div class="grid gap-3 sm:grid-cols-2">
                        <MultiSelectField
                          label={t("common.models")}
                          placeholder={t("common.everyModel")}
                          options={modelOptions()}
                          value={rule().modelIds}
                          onValueChange={(modelIds) =>
                            patchRule(rule().key, {
                              modelIds,
                              // Conditions test one model's fields.
                              where: modelIds.length === 1 ? rule().where : [],
                            })
                          }
                        />
                        <MultiSelectField
                          label={t("common.locales")}
                          placeholder={t("common.everyLocale")}
                          options={localeOptions()}
                          value={rule().locales}
                          onValueChange={(locales) => patchRule(rule().key, { locales })}
                        />
                        <MultiSelectField
                          label={t("common.stages")}
                          placeholder={t("common.everyStage")}
                          description={
                            rule().actions.some((action) => STAGED_ACTIONS[action])
                              ? t("roleAccess.forReadingPublishingAndUnpublishing")
                              : t("roleAccess.onlyReadingPublishingAndUnpublishingUse")
                          }
                          options={stageOptions()}
                          value={rule().stages}
                          onValueChange={(stages) => patchRule(rule().key, { stages })}
                        />
                        <MultiSelectField
                          label={t("common.environments")}
                          placeholder={t("roleAccess.everyEnvironment")}
                          options={environmentOptions()}
                          value={rule().environments}
                          onValueChange={(environments) => patchRule(rule().key, { environments })}
                        />
                      </div>
                      <fieldset class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
                        <legend class="mb-2 p-0 text-[0.8125rem] font-medium">
                          <Trans
                            message="roleAccess.onlyWhenInTheLocaleActed"
                            tags={{
                              span: (children) => (
                                <span class="ms-1.5 font-normal text-muted">{children}</span>
                              ),
                            }}
                          />
                        </legend>
                        <Show
                          when={ruleModel()}
                          fallback={
                            <p class="m-0 text-xs text-muted">
                              {t("roleAccess.chooseExactlyOneModelToAdd")}
                            </p>
                          }
                        >
                          <For each={rule().where} keyed={(condition) => condition.key}>
                            {(condition, conditionIndex) => {
                              const field = () =>
                                conditionFields().find((f) => f.id === condition().fieldId);
                              const enumOptions = () =>
                                snapshot()
                                  .enumerations.find((e) => e.id === field()?.config?.enumerationId)
                                  ?.values.map((value) => ({
                                    value: value.apiId,
                                    label: value.displayName,
                                  })) ?? [];
                              const label = (part: string) =>
                                t("roleAccess.condition", { value: conditionIndex() + 1, part });
                              const set = (patch: Partial<DraftCondition>) =>
                                patchCondition(rule(), condition().key, patch);
                              return (
                                <div class="grid grid-cols-[minmax(0,1fr)_8rem_minmax(0,1.3fr)_auto] items-end gap-2">
                                  <SelectField
                                    label={label("field")}
                                    options={conditionFields().map((f) => ({
                                      value: f.id,
                                      label: `${f.displayName}${f.localized ? t("roleAccess.localized") : ""}`,
                                    }))}
                                    value={condition().fieldId || null}
                                    onValueChange={(fieldId) =>
                                      set({ fieldId: fieldId ?? "", value: null, text: "" })
                                    }
                                  />
                                  <SelectField
                                    label={label("operator")}
                                    options={OPS}
                                    value={condition().op}
                                    onValueChange={(op) => {
                                      const next = OPS.find((o) => o.value === op)?.value;
                                      if (next) set({ op: next, value: next === "in" ? [] : null });
                                    }}
                                  />
                                  <Show
                                    when={field()}
                                    fallback={
                                      <TextField
                                        label={label("value")}
                                        value=""
                                        placeholder={t("roleAccess.chooseAFieldFirst")}
                                        disabled
                                        onValueChange={() => {}}
                                      />
                                    }
                                  >
                                    {(chosen) => (
                                      <Show
                                        when={chosen().type === "enum"}
                                        fallback={
                                          <Show
                                            when={chosen().type === "boolean"}
                                            fallback={
                                              <Show
                                                when={
                                                  condition().op !== "in" &&
                                                  (chosen().type === "int" ||
                                                    chosen().type === "float")
                                                }
                                                fallback={
                                                  <TextField
                                                    label={label("value")}
                                                    placeholder={
                                                      condition().op === "in"
                                                        ? t("roleAccess.commaSeparatedValues")
                                                        : chosen().type === "reference"
                                                          ? t("roleAccess.entryId")
                                                          : t("common.value")
                                                    }
                                                    value={condition().text}
                                                    onValueChange={(text) => set({ text })}
                                                  />
                                                }
                                              >
                                                <NumberField
                                                  label={label("value")}
                                                  value={
                                                    typeof condition().value === "number"
                                                      ? Number(condition().value)
                                                      : null
                                                  }
                                                  onValueChange={(value) => set({ value })}
                                                />
                                              </Show>
                                            }
                                          >
                                            <SelectField
                                              label={label("value")}
                                              options={[
                                                { value: "true", label: t("common.yes") },
                                                { value: "false", label: t("common.no") },
                                              ]}
                                              value={
                                                typeof condition().value === "boolean"
                                                  ? String(condition().value)
                                                  : null
                                              }
                                              onValueChange={(value) =>
                                                set({ value: value === "true" })
                                              }
                                            />
                                          </Show>
                                        }
                                      >
                                        <Show
                                          when={condition().op === "in"}
                                          fallback={
                                            <SelectField
                                              label={label("value")}
                                              options={enumOptions()}
                                              value={
                                                typeof condition().value === "string"
                                                  ? String(condition().value)
                                                  : null
                                              }
                                              onValueChange={(value) => set({ value })}
                                            />
                                          }
                                        >
                                          <MultiSelectField
                                            label={label("values")}
                                            options={enumOptions()}
                                            value={[condition().value]
                                              .flat()
                                              .filter((item) => typeof item === "string")}
                                            onValueChange={(value) => set({ value })}
                                          />
                                        </Show>
                                      </Show>
                                    )}
                                  </Show>
                                  <IconButton
                                    icon="x"
                                    variant="ghost"
                                    size="sm"
                                    class="mb-1"
                                    label={t("roleAccess.removeCondition", {
                                      value: conditionIndex() + 1,
                                    })}
                                    onClick={() =>
                                      patchRule(rule().key, {
                                        where: rule().where.filter(
                                          (c) => c.key !== condition().key,
                                        ),
                                      })
                                    }
                                  />
                                </div>
                              );
                            }}
                          </For>
                          <div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={conditionFields().length === 0}
                              onClick={() =>
                                patchRule(rule().key, {
                                  where: [
                                    ...rule().where,
                                    {
                                      key: crypto.randomUUID(),
                                      fieldId: conditionFields()[0]?.id ?? "",
                                      op: "eq",
                                      value: null,
                                      text: "",
                                    },
                                  ],
                                })
                              }
                            >
                              <Icon name="plus" />
                              {t("roleAccess.addCondition")}
                            </Button>
                          </div>
                        </Show>
                      </fieldset>
                    </section>
                  );
                }}
              </For>
              <div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    setRules([
                      ...rules(),
                      {
                        key: crypto.randomUUID(),
                        actions: [],
                        modelIds: [],
                        locales: [],
                        stages: [],
                        environments: [],
                        where: [],
                      },
                    ])
                  }
                >
                  <Icon name="plus" />
                  {t("roleAccess.addRule")}
                </Button>
              </div>
            </Show>

            <Show when={tab() === "fields"}>
              <p class="m-0 rounded-lg bg-canvas px-3 py-2.5 text-[0.8125rem] text-muted">
                {t("roleAccess.hiddenFieldsAreLeftOutOf")}
              </p>
              <SelectField
                label={t("common.model")}
                options={models().map((model) => {
                  const limited = access().filter((entry) => entry.modelId === model.id).length;
                  return {
                    value: model.id,
                    label:
                      limited > 0
                        ? t("roleAccess.limited2", { displayName: model.displayName, limited })
                        : model.displayName,
                  };
                })}
                value={modelId()}
                onValueChange={setModelId}
              />
              <Show when={snapshot().models.find((model) => model.id === modelId())}>
                {(model) => (
                  <ul class="m-0 flex list-none flex-col divide-y divide-line rounded-lg border border-line p-0">
                    <For each={model().fields}>
                      {(field) => (
                        <li class="flex items-center gap-3 px-3 py-2">
                          <div class="flex min-w-0 flex-1 flex-col">
                            <span class="truncate text-sm">{field.displayName}</span>
                            <span class="truncate font-mono text-xs text-muted">
                              {field.apiId} · {field.type}
                            </span>
                          </div>
                          <SegmentedControl<string>
                            aria-label={t("roleAccess.accessTo", {
                              displayName: field.displayName,
                            })}
                            value={levelOf(field)}
                            onValueChange={(level) => {
                              if (level) setLevel(field, level);
                            }}
                          >
                            <SegmentedControlIndicator />
                            <For each={LEVELS}>
                              {(level) => (
                                <SegmentedControlItem
                                  value={level.value}
                                  class="h-[1.625rem] px-2.5 text-xs"
                                >
                                  {level.label}
                                </SegmentedControlItem>
                              )}
                            </For>
                          </SegmentedControl>
                        </li>
                      )}
                    </For>
                  </ul>
                )}
              </Show>
            </Show>
            <FormError message={error()} />
          </div>

          <footer class="flex justify-end gap-2 border-t border-line bg-canvas/60 px-6 py-3.5">
            <DrawerClose>{t("common.cancel")}</DrawerClose>
            <Button type="submit" variant="solid" disabled={saving()}>
              {t("roleAccess.saveAccess")}
            </Button>
          </footer>
        </form>
      </DrawerContent>
    </Drawer>
  );
}
