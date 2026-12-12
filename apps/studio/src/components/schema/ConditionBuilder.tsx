import {
  COMPARABLE_CONDITION_TYPES,
  type FieldCondition,
  type FieldConditionOp,
  type FieldConditionRule,
  type FieldDef,
  type ModelDef,
} from "@tessera-cms/core";
import { Button, IconButton, SwitchField } from "@tessera-cms/ui";
import { Input } from "@ui-sdk/solid/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { createSignal, For, Show } from "solid-js";
import { t } from "~/i18n";
import { useWorkspace } from "~/lib/workspace";
import { FormSection } from "./schemaUi";

/**
 * Conditional fields (MOD-14) in the field drawer: "Show when…" decides whether editors see the
 * field (hidden fields keep their values but aren't validated), "Required when…" whether it must
 * have a value to publish. Rules read other fields of the same model or component.
 */

const OP_LABELS: Record<FieldConditionOp, string> = {
  eq: "is",
  get not() {
    return t("common.isNot");
  },
  get in() {
    return t("conditionBuilder.isOneOf");
  },
  get isEmpty() {
    return t("conditionBuilder.isEmpty");
  },
  get isNotEmpty() {
    return t("conditionBuilder.hasAValue");
  },
};

const VALUE_OPS: Record<FieldConditionOp, boolean> = {
  eq: true,
  not: true,
  in: true,
  isEmpty: false,
  isNotEmpty: false,
};

/** The value a new rule on `field` starts with, for an operator that takes one. */
function startValue(field: FieldDef, op: FieldConditionOp, firstEnumValue: string | undefined) {
  const kind = COMPARABLE_CONDITION_TYPES[field.type];
  const one =
    field.type === "enum" ? firstEnumValue : kind === "boolean" ? true : kind === "number" ? 0 : "";
  return op === "in" ? (one === undefined ? [] : [one]) : one;
}

export function ConditionsSection(props: {
  model: ModelDef;
  /** The field being edited; absent while adding one. */
  fieldId: string | undefined;
  showWhen: FieldCondition | null;
  requiredWhen: FieldCondition | null;
  onShowWhenChange: (condition: FieldCondition | null) => void;
  onRequiredWhenChange: (condition: FieldCondition | null) => void;
  /** The field is always required, so "required when" adds nothing. */
  alwaysRequired: boolean;
}) {
  const others = () => props.model.fields.filter((field) => field.id !== props.fieldId);
  return (
    <FormSection
      title={t("conditionBuilder.conditions")}
      description={t("conditionBuilder.showOrRequireThisFieldDepending")}
    >
      <Show
        when={others().length > 0}
        fallback={
          <p class="m-0 text-xs text-muted">
            {t("conditionBuilder.addAnotherFieldToBaseConditions")}
          </p>
        }
      >
        <ConditionEditor
          label={t("conditionBuilder.showWhen")}
          description={t("conditionBuilder.editorsSeeTheFieldOnlyWhen")}
          fields={others()}
          condition={props.showWhen}
          onChange={(condition) => props.onShowWhenChange(condition)}
        />
        <ConditionEditor
          label={t("conditionBuilder.requiredWhen")}
          description={
            props.alwaysRequired
              ? t("conditionBuilder.theFieldIsAlwaysRequiredTurn")
              : t("conditionBuilder.theFieldMustHaveAValue")
          }
          fields={others()}
          condition={props.requiredWhen}
          onChange={(condition) => props.onRequiredWhenChange(condition)}
        />
      </Show>
    </FormSection>
  );
}

function ConditionEditor(props: {
  label: string;
  description: string;
  fields: FieldDef[];
  condition: FieldCondition | null;
  onChange: (condition: FieldCondition | null) => void;
}) {
  const workspace = useWorkspace();
  const enumValues = (field: FieldDef | undefined) =>
    workspace().snapshot.enumerations.find((e) => e.id === field?.config?.enumerationId)?.values ??
    [];
  const newRule = (): FieldConditionRule => {
    const field = props.fields.find((f) => COMPARABLE_CONDITION_TYPES[f.type]) ?? props.fields[0];
    if (!field) return { fieldId: "", op: "isNotEmpty" };
    const op: FieldConditionOp = COMPARABLE_CONDITION_TYPES[field.type] ? "eq" : "isNotEmpty";
    const value = VALUE_OPS[op] ? startValue(field, op, enumValues(field)[0]?.apiId) : undefined;
    return { fieldId: field.id, op, ...(value === undefined ? {} : { value }) };
  };
  const rules = () => props.condition?.rules ?? [];
  const setRules = (next: FieldConditionRule[]) =>
    props.onChange(
      next.length === 0 ? null : { match: props.condition?.match ?? "all", rules: next },
    );

  return (
    <div class="flex flex-col gap-3 rounded-lg border border-line px-3.5 py-3">
      <SwitchField
        label={props.label}
        description={props.description}
        checked={props.condition !== null}
        onCheckedChange={(checked) =>
          props.onChange(checked ? { match: "all", rules: [newRule()] } : null)
        }
      />
      <Show when={props.condition}>
        {(condition) => (
          <div class="flex flex-col gap-2">
            <Show when={rules().length > 1}>
              <div class="flex items-center gap-2 text-xs text-muted">
                <span>{t("common.when")}</span>
                <Select<"all" | "any">
                  value={condition().match}
                  onValueChange={(value) => {
                    if (value === "all" || value === "any")
                      props.onChange({ ...condition(), match: value });
                  }}
                  itemToLabel={(value) =>
                    value === "any"
                      ? t("conditionBuilder.anyRuleHolds")
                      : t("conditionBuilder.allRulesHold")
                  }
                >
                  <SelectTrigger
                    aria-label={t("conditionBuilder.match", { label: props.label })}
                    class="h-7 min-w-0 text-xs"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("conditionBuilder.allRulesHold")}</SelectItem>
                    <SelectItem value="any">{t("conditionBuilder.anyRuleHolds")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </Show>
            <ul
              class="m-0 flex list-none flex-col gap-2 p-0"
              aria-label={t("conditionBuilder.rules", { label: props.label })}
            >
              <For
                each={rules().map((rule, index) => ({ rule, index }))}
                keyed={(row) => row.index}
              >
                {(row) => (
                  <RuleRow
                    label={t("conditionBuilder.rule", {
                      label: props.label,
                      value: row().index + 1,
                    })}
                    rule={row().rule}
                    fields={props.fields}
                    enumValues={enumValues}
                    onChange={(rule) =>
                      setRules(rules().map((old, index) => (index === row().index ? rule : old)))
                    }
                    onRemove={() => setRules(rules().filter((_, index) => index !== row().index))}
                  />
                )}
              </For>
            </ul>
            <div>
              <Button size="sm" variant="ghost" onClick={() => setRules([...rules(), newRule()])}>
                {t("conditionBuilder.addRule")}
              </Button>
            </div>
          </div>
        )}
      </Show>
    </div>
  );
}

function RuleRow(props: {
  label: string;
  rule: FieldConditionRule;
  fields: FieldDef[];
  enumValues: (field: FieldDef | undefined) => { apiId: string; displayName: string }[];
  onChange: (rule: FieldConditionRule) => void;
  onRemove: () => void;
}) {
  const field = () => props.fields.find((candidate) => candidate.id === props.rule.fieldId);
  const kind = () => {
    const current = field();
    return current ? COMPARABLE_CONDITION_TYPES[current.type] : undefined;
  };
  const ops = (): FieldConditionOp[] =>
    kind() ? ["eq", "not", "in", "isEmpty", "isNotEmpty"] : ["isEmpty", "isNotEmpty"];
  const options = () => props.enumValues(field());
  // A list typed as text ("a, b") keeps what's typed; the rule gets the parsed values.
  const [listText, setListText] = createSignal(
    Array.isArray(props.rule.value) ? props.rule.value.join(", ") : "",
  );
  const parse = (text: string): unknown =>
    kind() === "number" ? (text.trim() === "" ? undefined : Number(text)) : text;
  const restart = (fieldId: string, op: FieldConditionOp) => {
    const next = props.fields.find((candidate) => candidate.id === fieldId);
    if (!next) return;
    const value = VALUE_OPS[op]
      ? startValue(next, op, props.enumValues(next)[0]?.apiId)
      : undefined;
    setListText(Array.isArray(value) ? value.join(", ") : "");
    props.onChange({ fieldId, op, ...(value === undefined ? {} : { value }) });
  };
  const singleText = () =>
    props.rule.value === undefined || props.rule.value === null ? "" : String(props.rule.value);
  const valueLabel = (value: string) =>
    kind() === "boolean"
      ? value === "true"
        ? t("common.on")
        : t("common.off")
      : (options().find((option) => option.apiId === value)?.displayName ?? value);

  return (
    <li class="flex flex-wrap items-center gap-1.5">
      <Select<string>
        value={props.rule.fieldId}
        onValueChange={(value) => {
          if (typeof value !== "string") return;
          const next = props.fields.find((candidate) => candidate.id === value);
          const comparable = next && COMPARABLE_CONDITION_TYPES[next.type];
          restart(value, comparable || !VALUE_OPS[props.rule.op] ? props.rule.op : "isNotEmpty");
        }}
        itemToLabel={(value) => props.fields.find((f) => f.id === value)?.displayName ?? value}
      >
        <SelectTrigger
          aria-label={t("conditionBuilder.field", { label: props.label })}
          class="h-8 min-w-0 flex-1 text-[0.8125rem]"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <For each={props.fields}>
            {(option) => <SelectItem value={option.id}>{option.displayName}</SelectItem>}
          </For>
        </SelectContent>
      </Select>
      <Select<FieldConditionOp>
        value={props.rule.op}
        onValueChange={(value) => {
          const op = ops().find((candidate) => candidate === value);
          if (op) restart(props.rule.fieldId, op);
        }}
        itemToLabel={(value) => OP_LABELS[value]}
      >
        <SelectTrigger
          aria-label={t("conditionBuilder.operator", { label: props.label })}
          class="h-8 w-28 text-[0.8125rem]"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <For each={ops()}>{(op) => <SelectItem value={op}>{OP_LABELS[op]}</SelectItem>}</For>
        </SelectContent>
      </Select>
      <Show when={VALUE_OPS[props.rule.op]}>
        <Show
          when={field()?.type === "enum" || kind() === "boolean"}
          fallback={
            <Input
              aria-label={t("conditionBuilder.value", { label: props.label })}
              placeholder={props.rule.op === "in" ? "a, b, c" : t("common.value")}
              class="h-8 min-w-0 flex-1 text-[0.8125rem]"
              value={props.rule.op === "in" ? listText() : singleText()}
              onValueChange={(text) => {
                if (props.rule.op !== "in")
                  return props.onChange({ ...props.rule, value: parse(text) });
                setListText(text);
                const values = text
                  .split(",")
                  .map((item) => item.trim())
                  .filter(Boolean)
                  .map(parse);
                props.onChange({ ...props.rule, value: values });
              }}
            />
          }
        >
          <Show
            when={props.rule.op === "in"}
            fallback={
              <Select<string>
                value={singleText()}
                onValueChange={(value) => {
                  if (typeof value !== "string") return;
                  props.onChange({
                    ...props.rule,
                    value: kind() === "boolean" ? value === "true" : value,
                  });
                }}
                placeholder={t("common.choose")}
                itemToLabel={valueLabel}
              >
                <SelectTrigger
                  aria-label={t("conditionBuilder.value", { label: props.label })}
                  class="h-8 min-w-0 flex-1 text-[0.8125rem]"
                >
                  <SelectValue />
                </SelectTrigger>
                <ValueItems boolean={kind() === "boolean"} options={options()} />
              </Select>
            }
          >
            <Select<string>
              multiple
              value={Array.isArray(props.rule.value) ? props.rule.value.map(String) : []}
              onValueChange={(value) =>
                props.onChange({
                  ...props.rule,
                  value: (Array.isArray(value) ? value : []).map((item) =>
                    kind() === "boolean" ? item === "true" : item,
                  ),
                })
              }
              placeholder={t("common.choose")}
              itemToLabel={valueLabel}
            >
              <SelectTrigger
                aria-label={t("conditionBuilder.values", { label: props.label })}
                class="h-8 min-w-0 flex-1 text-[0.8125rem]"
              >
                <SelectValue />
              </SelectTrigger>
              <ValueItems boolean={kind() === "boolean"} options={options()} />
            </Select>
          </Show>
        </Show>
      </Show>
      <IconButton
        icon="x"
        variant="ghost"
        size="sm"
        label={t("conditionBuilder.remove", { label: props.label })}
        onClick={() => props.onRemove()}
      />
    </li>
  );
}

/** The choices of a value select: On/Off for booleans, else the enumeration's values. */
function ValueItems(props: {
  boolean: boolean;
  options: { apiId: string; displayName: string }[];
}) {
  return (
    <SelectContent>
      <Show
        when={props.boolean}
        fallback={
          <For each={props.options}>
            {(option) => <SelectItem value={option.apiId}>{option.displayName}</SelectItem>}
          </For>
        }
      >
        <SelectItem value="true">{t("common.on")}</SelectItem>
        <SelectItem value="false">{t("common.off")}</SelectItem>
      </Show>
    </SelectContent>
  );
}
