import { type Infer, v } from "convex/values";
import { applyOps, SchemaError, type SchemaIssue } from "./applyOps";
import { CONDITION_KEYS } from "./conditions";
import { API_ID_PATTERN, newId } from "./ids";
import { pluralize } from "./naming";
import type { SchemaOp } from "./ops";
import type {
  EnumerationDef,
  FieldConfig,
  FieldDef,
  FieldGroupDef,
  ModelDef,
  SchemaSnapshot,
  TaxonomyDef,
} from "./schemaTypes";

/**
 * Schema import (MOD-12): copy models, components, enumerations and taxonomies from another
 * schema (another project or environment, or a starter template) into this one, as ops for a
 * draft changeset. Picked items pull in what they need (referenced models, components,
 * enumerations, taxonomies). Every copy gets new ids, so it's independent of its source. A name
 * that's taken is resolved by renaming the copy with a number suffix, or by merging into the
 * existing element when their shapes agree (only missing fields or values are added).
 */

export type SchemaImportKind = "model" | "singleton" | "component" | "enumeration" | "taxonomy";

/** How to resolve a name conflict, by the source item's apiId. */
export const schemaImportResolutionV = v.union(
  v.object({
    action: v.literal("rename"),
    apiId: v.optional(v.string()),
    pluralApiId: v.optional(v.string()),
  }),
  v.object({ action: v.literal("merge") }),
);
export type SchemaImportResolution = Infer<typeof schemaImportResolutionV>;

export interface SchemaImportConflict {
  /** The existing element whose name the item's apiId (or plural apiId) takes. */
  existingId: string;
  existingApiId: string;
  existingKind: SchemaImportKind;
  /** Whether merging into it works: same kind, and shared fields agree on type and list. */
  mergeable: boolean;
  /** Why it can't be merged. */
  reason?: string;
}

export interface SchemaImportItem {
  kind: SchemaImportKind;
  sourceId: string;
  apiId: string;
  displayName: string;
  /** Picked by the person (dependencies can be picked too). */
  selected: boolean;
  /** apiIds of the items that need this one; empty when only picked. */
  requiredBy: string[];
  conflict: SchemaImportConflict | null;
  action: "create" | "rename" | "merge";
  /** The name the item gets here (the existing element's when merged). */
  targetApiId: string;
  targetPluralApiId?: string;
  /** Merges: the field (or enumeration value) apiIds added to the existing element. */
  adds: string[];
}

export interface SchemaImportPlan {
  items: SchemaImportItem[];
  ops: SchemaOp[];
  /** Why the ops don't apply, from `applyOps`; empty when they do. */
  issues: SchemaIssue[];
}

type SourceElement =
  | { kind: "model"; def: ModelDef }
  | { kind: "enumeration"; def: EnumerationDef }
  | { kind: "taxonomy"; def: TaxonomyDef };

const kindOf = (element: SourceElement): SchemaImportKind =>
  element.kind === "model" ? element.def.kind : element.kind;

/** What a model's fields point at: models, components, enumerations and taxonomies (ids). */
function dependenciesOf(model: ModelDef): string[] {
  return model.fields.flatMap((field) => [
    ...(field.config?.allowedModelIds ?? []),
    ...(field.config?.allowedComponentIds ?? []),
    ...(field.config?.enumerationId ? [field.config.enumerationId] : []),
    ...(field.config?.taxonomyId ? [field.config.taxonomyId] : []),
  ]);
}

/**
 * The plan for importing `selection` (source apiIds) from `source` into `target`, with
 * `resolutions` for the conflicts (rename by default). Pure, except for the new ids.
 */
export function planSchemaImport(
  source: SchemaSnapshot,
  target: SchemaSnapshot,
  selection: readonly string[],
  resolutions: Readonly<Record<string, SchemaImportResolution>> = {},
): SchemaImportPlan {
  const issues: SchemaIssue[] = [];
  const elements = new Map<string, SourceElement>();
  for (const def of source.models) elements.set(def.id, { kind: "model", def });
  for (const def of source.enumerations) elements.set(def.id, { kind: "enumeration", def });
  for (const def of source.taxonomies ?? []) elements.set(def.id, { kind: "taxonomy", def });
  const byApiId = new Map([...elements.values()].map((element) => [element.def.apiId, element]));

  // Picked items, then what they need, transitively; source order is kept.
  const requiredBy = new Map<string, string[]>();
  const picked = new Set<string>();
  const queue: string[] = [];
  for (const apiId of selection) {
    const element = byApiId.get(apiId);
    if (!element) {
      issues.push({ opIndex: -1, path: apiId, message: `The source has no "${apiId}"` });
      continue;
    }
    picked.add(element.def.id);
    queue.push(element.def.id);
  }
  const included = new Set(queue);
  while (queue.length > 0) {
    const element = elements.get(queue.shift() as string);
    if (element?.kind !== "model") continue;
    for (const id of dependenciesOf(element.def)) {
      if (!elements.has(id) || id === element.def.id) continue;
      requiredBy.set(id, [...new Set([...(requiredBy.get(id) ?? []), element.def.apiId])]);
      if (!included.has(id)) {
        included.add(id);
        queue.push(id);
      }
    }
  }
  const chosen = [...elements.values()].filter((element) => included.has(element.def.id));

  // Names taken here: by existing elements, then by the copies as they're named.
  const existing = new Map<string, { id: string; apiId: string; kind: SchemaImportKind }>();
  for (const model of target.models) {
    const owner = { id: model.id, apiId: model.apiId, kind: model.kind };
    existing.set(model.apiId, owner);
    existing.set(model.pluralApiId, owner);
  }
  for (const enumeration of target.enumerations) {
    existing.set(enumeration.apiId, {
      id: enumeration.id,
      apiId: enumeration.apiId,
      kind: "enumeration",
    });
  }
  for (const taxonomy of target.taxonomies ?? []) {
    existing.set(taxonomy.apiId, { id: taxonomy.id, apiId: taxonomy.apiId, kind: "taxonomy" });
  }
  const claimed = new Set(existing.keys());
  const namesOf = (element: SourceElement) =>
    element.kind === "model" ? [element.def.apiId, element.def.pluralApiId] : [element.def.apiId];

  const items = new Map<string, SchemaImportItem>();
  for (const element of chosen) {
    const clash = namesOf(element)
      .map((name) => existing.get(name))
      .find(Boolean);
    const conflict = clash ? conflictWith(element, clash, target) : null;
    items.set(element.def.id, {
      kind: kindOf(element),
      sourceId: element.def.id,
      apiId: element.def.apiId,
      displayName: element.def.displayName,
      selected: picked.has(element.def.id),
      requiredBy: requiredBy.get(element.def.id) ?? [],
      conflict,
      action: "create",
      targetApiId: element.def.apiId,
      ...(element.kind === "model" ? { targetPluralApiId: element.def.pluralApiId } : {}),
      adds: [],
    });
    if (!conflict) for (const name of namesOf(element)) claimed.add(name);
  }

  // Conflicts: merge when asked and possible, else rename (as asked, or with a free suffix).
  const suffixes = new Map<string, number>();
  for (const element of chosen) {
    const item = items.get(element.def.id) as SchemaImportItem;
    const conflict = item.conflict;
    if (!conflict) continue;
    const resolution = resolutions[item.apiId] ?? { action: "rename" };
    if (resolution.action === "merge") {
      if (conflict.mergeable) {
        item.action = "merge";
        item.targetApiId = conflict.existingApiId;
        delete item.targetPluralApiId;
        item.adds = mergeAdds(element, conflict.existingId, target);
        continue;
      }
      issues.push({
        opIndex: -1,
        path: item.apiId,
        message: `Can't merge "${item.apiId}" into "${conflict.existingApiId}": ${conflict.reason}`,
      });
    }
    item.action = "rename";
    if (resolution.action === "rename" && resolution.apiId) {
      const names = [
        resolution.apiId,
        ...(element.kind === "model"
          ? [resolution.pluralApiId ?? pluralize(resolution.apiId)]
          : []),
      ];
      for (const name of names) {
        if (!API_ID_PATTERN.test(name)) {
          issues.push({ opIndex: -1, path: item.apiId, message: `"${name}" isn't a valid apiId` });
        } else if (claimed.has(name)) {
          issues.push({ opIndex: -1, path: item.apiId, message: `"${name}" is taken too` });
        }
        claimed.add(name);
      }
      item.targetApiId = resolution.apiId;
      if (element.kind === "model") item.targetPluralApiId = names[1];
      continue;
    }
    let suffix = 2;
    while (namesOf(element).some((name) => claimed.has(`${name}${suffix}`))) suffix += 1;
    for (const name of namesOf(element)) claimed.add(`${name}${suffix}`);
    suffixes.set(element.def.id, suffix);
    item.targetApiId = `${element.def.apiId}${suffix}`;
    if (element.kind === "model") item.targetPluralApiId = `${element.def.pluralApiId}${suffix}`;
  }

  // Ids: new for copies, the existing element's for merges.
  const idMap = new Map<string, string>();
  for (const item of items.values()) {
    const prefix = item.kind === "enumeration" ? "enm" : item.kind === "taxonomy" ? "tax" : "mdl";
    idMap.set(
      item.sourceId,
      item.action === "merge" ? (item.conflict as SchemaImportConflict).existingId : newId(prefix),
    );
  }

  const ops: SchemaOp[] = [];
  for (const element of chosen) {
    const item = items.get(element.def.id) as SchemaImportItem;
    const id = idMap.get(element.def.id) as string;
    const suffix = suffixes.get(element.def.id);
    const displayName =
      suffix === undefined ? element.def.displayName : `${element.def.displayName} ${suffix}`;
    if (element.kind === "taxonomy") {
      if (item.action === "merge") continue;
      ops.push({
        op: "createTaxonomy",
        taxonomy: { ...element.def, id, apiId: item.targetApiId, displayName },
      });
    } else if (element.kind === "enumeration") {
      if (item.action === "merge") {
        if (item.adds.length === 0) continue;
        const current = target.enumerations.find((candidate) => candidate.id === id);
        ops.push({
          op: "updateEnumeration",
          enumerationId: id,
          patch: {
            values: [
              ...(current?.values ?? []),
              ...element.def.values
                .filter((value) => item.adds.includes(value.apiId))
                .map((value) => ({ ...value, id: newId("val") })),
            ],
          },
        });
        continue;
      }
      ops.push({
        op: "createEnumeration",
        enumeration: {
          ...element.def,
          id,
          apiId: item.targetApiId,
          displayName,
          values: element.def.values.map((value) => ({ ...value, id: newId("val") })),
        },
      });
    }
  }

  // Every copied field's id first: an inverse field (inverse.ts) names a field of another model.
  const fieldIdsByModel = new Map<string, Map<string, string>>();
  for (const element of chosen) {
    if (element.kind !== "model") continue;
    const merged =
      items.get(element.def.id)?.action === "merge"
        ? target.models.find((candidate) => candidate.id === idMap.get(element.def.id))
        : undefined;
    fieldIdsByModel.set(
      element.def.id,
      new Map(
        element.def.fields.map((field) => [
          field.id,
          merged?.fields.find((other) => other.apiId === field.apiId)?.id ?? newId("fld"),
        ]),
      ),
    );
  }
  for (const [sourceModelId, ids] of fieldIdsByModel) {
    for (const [sourceFieldId, id] of ids) idMap.set(`${sourceModelId}.${sourceFieldId}`, id);
  }

  for (const element of chosen) {
    if (element.kind !== "model") continue;
    const item = items.get(element.def.id) as SchemaImportItem;
    const modelId = idMap.get(element.def.id) as string;
    const model = element.def;
    const fieldIds = fieldIdsByModel.get(model.id) as Map<string, string>;
    if (item.action !== "merge") {
      const groupIds = new Map((model.groups ?? []).map((group) => [group.id, newId("grp")]));
      const suffix = suffixes.get(model.id);
      const { titleFieldId, groups, ...rest } = model;
      const title = titleFieldId === undefined ? undefined : fieldIds.get(titleFieldId);
      ops.push({
        op: "createModel",
        model: {
          ...rest,
          id: modelId,
          apiId: item.targetApiId,
          pluralApiId: item.targetPluralApiId ?? model.pluralApiId,
          displayName: suffix === undefined ? model.displayName : `${model.displayName} ${suffix}`,
          fields: model.fields.map((field) => copyField(field, fieldIds, groupIds, idMap)),
          ...(title ? { titleFieldId: title } : {}),
          ...(groups
            ? {
                groups: groups.map((group) => ({ ...group, id: groupIds.get(group.id) as string })),
              }
            : {}),
        },
      });
      continue;
    }
    // Merge: shared fields keep the existing ones; missing fields (and their groups) are added.
    const current = target.models.find((candidate) => candidate.id === modelId) as ModelDef;
    const groupIds = new Map<string, string>();
    for (const group of model.groups ?? []) {
      const match = current.groups?.find((other) => other.apiId === group.apiId);
      groupIds.set(group.id, match?.id ?? newId("grp"));
    }
    const createdGroups = new Set<string>();
    for (const field of model.fields) {
      if (!item.adds.includes(field.apiId)) continue;
      const group = model.groups?.find((candidate) => candidate.id === field.groupId);
      if (group && !current.groups?.some((other) => other.apiId === group.apiId)) {
        if (!createdGroups.has(group.id)) {
          createdGroups.add(group.id);
          const copy: FieldGroupDef = { ...group, id: groupIds.get(group.id) as string };
          ops.push({ op: "createGroup", modelId, group: copy });
        }
      }
      ops.push({ op: "addField", modelId, field: copyField(field, fieldIds, groupIds, idMap) });
    }
  }

  try {
    applyOps(target, ops);
  } catch (error) {
    if (!(error instanceof SchemaError)) throw error;
    issues.push(...error.issues);
  }
  return { items: [...items.values()], ops, issues };
}

/** Why `element` can or can't merge into the existing element whose name it takes. */
function conflictWith(
  element: SourceElement,
  clash: { id: string; apiId: string; kind: SchemaImportKind },
  target: SchemaSnapshot,
): SchemaImportConflict {
  const base = { existingId: clash.id, existingApiId: clash.apiId, existingKind: clash.kind };
  const kind = kindOf(element);
  if (kind !== clash.kind) {
    return { ...base, mergeable: false, reason: `"${clash.apiId}" here is a ${clash.kind}` };
  }
  if (element.kind !== "model") return { ...base, mergeable: true };
  if (clash.apiId !== element.def.apiId) {
    return {
      ...base,
      mergeable: false,
      reason: `only its plural "${element.def.pluralApiId}" matches "${clash.apiId}"`,
    };
  }
  const current = target.models.find((model) => model.id === clash.id) as ModelDef;
  for (const field of element.def.fields) {
    const other = current.fields.find((candidate) => candidate.apiId === field.apiId);
    if (other && (other.type !== field.type || other.list !== field.list)) {
      const shape = (def: FieldDef) => `${def.type}${def.list ? " list" : ""}`;
      return {
        ...base,
        mergeable: false,
        reason: `field "${field.apiId}" is ${shape(field)} there and ${shape(other)} here`,
      };
    }
  }
  return { ...base, mergeable: true };
}

/** What merging adds: missing fields of a model, missing values of an enumeration. */
function mergeAdds(element: SourceElement, existingId: string, target: SchemaSnapshot): string[] {
  if (element.kind === "model") {
    const current = target.models.find((model) => model.id === existingId);
    return element.def.fields
      .filter((field) => !current?.fields.some((other) => other.apiId === field.apiId))
      .map((field) => field.apiId);
  }
  if (element.kind === "enumeration") {
    const current = target.enumerations.find((enumeration) => enumeration.id === existingId);
    return element.def.values
      .filter((value) => !current?.values.some((other) => other.apiId === value.apiId))
      .map((value) => value.apiId);
  }
  return [];
}

/**
 * A field copied into the target: new ids, its references remapped to the copies (or merge
 * targets). Values that name source entries or terms (reference and asset initial values, a
 * taxonomy subtree) don't carry over.
 */
function copyField(
  field: FieldDef,
  fieldIds: ReadonlyMap<string, string>,
  groupIds: ReadonlyMap<string, string>,
  idMap: ReadonlyMap<string, string>,
): FieldDef {
  const { config, initialValue, groupId, ...rest } = field;
  const mapId = (id: string) => idMap.get(id) ?? id;
  let copied: FieldConfig | undefined;
  if (config) {
    const { rootTermId: _term, ...kept } = config;
    copied = { ...kept };
    if (config.allowedModelIds) copied.allowedModelIds = config.allowedModelIds.map(mapId);
    // Two-way references: the owning field's copy (ids of other models' fields: `model.field`).
    if (config.inverseOf) {
      const { modelId, fieldId } = config.inverseOf;
      copied.inverseOf = { modelId: mapId(modelId), fieldId: mapId(`${modelId}.${fieldId}`) };
    }
    if (config.allowedComponentIds) {
      copied.allowedComponentIds = config.allowedComponentIds.map(mapId);
    }
    if (config.enumerationId) copied.enumerationId = mapId(config.enumerationId);
    if (config.taxonomyId) copied.taxonomyId = mapId(config.taxonomyId);
    if (config.slugSourceFieldId) {
      copied.slugSourceFieldId = fieldIds.get(config.slugSourceFieldId) ?? config.slugSourceFieldId;
    }
    for (const key of CONDITION_KEYS) {
      const condition = config[key];
      if (!condition) continue;
      copied[key] = {
        ...condition,
        rules: condition.rules.map((rule) => ({
          ...rule,
          fieldId: fieldIds.get(rule.fieldId) ?? rule.fieldId,
        })),
      };
    }
  }
  const keepsInitial =
    initialValue !== undefined &&
    field.type !== "reference" &&
    field.type !== "asset" &&
    field.type !== "taxonomy";
  const group = groupId === undefined ? undefined : groupIds.get(groupId);
  return {
    ...rest,
    id: fieldIds.get(field.id) as string,
    ...(keepsInitial ? { initialValue } : {}),
    ...(copied && Object.keys(copied).length > 0 ? { config: copied } : {}),
    ...(group ? { groupId: group } : {}),
  };
}
