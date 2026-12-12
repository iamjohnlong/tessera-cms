import {
  type FieldConditionState,
  type FieldDef,
  fieldConditionStates,
  type ModelDef,
} from "@tessera-cms/core";
import { createMemo } from "solid-js";
import { type FormValues, widgetOf } from "./formValues";

/**
 * Conditional fields (MOD-14) in the editor: each field's state for the form as it is, so fields
 * appear and disappear as values change. JSON widgets hold text, read here as parsed (text that
 * doesn't parse reads as empty). Empty when the model has no conditions: every field shows, as
 * required as its definition says.
 */
export function formConditionStates(
  model: ModelDef,
  values: FormValues,
): Record<string, FieldConditionState> {
  if (!model.fields.some((field) => field.config?.showWhen || field.config?.requiredWhen)) {
    return {};
  }
  const data: Record<string, unknown> = {};
  for (const field of model.fields) {
    const value = values[field.apiId];
    if (widgetOf(field) !== "json" || typeof value !== "string") {
      data[field.apiId] = value;
      continue;
    }
    try {
      data[field.apiId] = value.trim() ? JSON.parse(value) : null;
    } catch {
      data[field.apiId] = null;
    }
  }
  return fieldConditionStates(model, data);
}
/**
 * `field` as the editor shows it: required when its conditions say so. The object changes only
 * when that flips, so inputs don't re-render on every keystroke.
 */
export function createConditionalField(
  field: FieldDef,
  states: () => Record<string, FieldConditionState>,
): () => FieldDef {
  const required = createMemo(() => states()[field.apiId]?.required ?? field.required);
  return createMemo(() =>
    required() === field.required ? field : { ...field, required: required() },
  );
}
