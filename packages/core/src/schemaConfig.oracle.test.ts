/**
 * This oracle owns `resolveConfig`'s `keepUndeclared` promise, the one the Management SDK's
 * `schema.plan` and `schema.applyConfig` rest on: a config may describe part of the schema, and
 * what it leaves out stays as it is. It owns `src/schemaConfig.ts#resolveConfig` and its call
 * tree, judged on the schema it resolves and on the plan `planSchema` makes from it.
 *
 * ```ts
 * const desired = resolveConfig(config, live, { keepUndeclared: true });
 * desired                        // ⊇ every live model, field, enumeration and value the config leaves out, unchanged
 * planSchema(live, desired).ops  // deletes only declared fields whose type the config changes
 * planSchema(applied, resolveConfig(config, applied, { keepUndeclared: true })).ops  // → []
 * ```
 *
 * The easy case to get wrong is a field the config names anew without an id. `f0n` is a new
 * field, and `f0`, which the config no longer names, is a live field it leaves out: it stays.
 * A resolver that keeps only the elements of models the config doesn't mention, or that
 * matches the new name to the old field, loses content or renames what the config didn't.
 *
 * Keeps what it leaves out: every live model, field (of declared models too), enumeration and
 * enumeration value the config doesn't declare is in the resolved schema under its id, equal
 * to its live self, in its live order among the other kept elements; and the plan deletes no
 * model and no enumeration, and exactly the declared fields whose type changes (a type change
 * is delete + add, `ops.ts`). `ResolveOptions.keepUndeclared`: "Keep what the config leaves
 * out: live models, fields, groups, enumerations, their values and taxonomies stay as they
 * are"; packages/management/README.md: "Unlike `tessera apply`, these never delete". When it
 * breaks, a script that declares one model deletes the rest of the schema and its content.
 *
 * Declares what it says: every declared model, field, enumeration and value is in the
 * resolved schema as the config states it, with flags it leaves out off, visibility
 * `readWrite`, names it gives as apiIds resolved to the ids of declared or kept elements, its
 * fields and values in the config's order; an element named by its id, or by a live apiId,
 * keeps the live id; one named anew gets a new id. When it breaks, a script's model comes out
 * different from what it declared, or a reference points at the wrong model.
 *
 * Settles: the plan applies, and resolving the same config against the applied schema plans
 * nothing (packages/management/README.md: "Run again: no ops, nothing sent"). When it breaks,
 * every run of a sync script sends a changeset.
 *
 * The model reads only the recipe: the expected kept elements are the live ones the config
 * recipe doesn't declare, and the expected declared elements are written out from the
 * recipe's choices, with "new" for ids the resolver makes up. Histories are a live schema of
 * three model slots of three fields and two enumerations, and a config recipe that declares
 * some of them, renames by id, names anew, retypes, flips flags, adds a field, a model and an
 * enumeration, and names live models and enumerations it leaves out. Constructed histories
 * enter each of those on every run.
 *
 * Limits: groups, taxonomies, conditions, slug sources and templates, inverse fields, initial
 * values, validations and descriptions aren't generated; model kinds never change; display
 * names and plural apiIds are always given, so their defaults aren't judged. The order of
 * kept elements is judged among themselves, and of declared ones among themselves, not where
 * a kept element lands between declared ones. Without `keepUndeclared` (`tessera apply`) the
 * config is the whole schema; that path isn't judged here.
 */
import { differs, type Observation, oracleProperty, pass, violation } from "@tanstack/oracles";
import fc from "fast-check";
import { applyOps } from "./applyOps";
import { type FieldInput, type ModelInput, resolveConfig, type SchemaConfig } from "./schemaConfig";
import { planSchema } from "./schemaPlan";
import type { EnumerationDef, FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";

// ---------------------------------------------------------------------------------------------
// The grammar: a live schema recipe and a config recipe over it, both plain choices. Every
// config the recipe can make is valid against its live schema, so a refusal is a finding.

const MODEL_SLOTS = 3;
const FIELD_SLOTS = 3;
const ENUM_SLOTS = 2;
const VALUE_SLOTS = 3;

const LIVE_TYPES = ["string", "int", "boolean", "text", "enum", "reference", "component"] as const;
type LiveType = (typeof LIVE_TYPES)[number];
/** What a config may retype a field to. */
const SIMPLE_TYPES = ["string", "int", "boolean", "text"] as const;
const KINDS = ["model", "singleton", "component"] as const;
const localizable = (type: string) => type !== "reference" && type !== "component";

interface LiveField {
  present: boolean;
  type: number;
  list: boolean;
  required: boolean;
  localized: boolean;
  target: number;
}
interface LiveModel {
  present: boolean;
  kind: number;
  /** A field slot, or FIELD_SLOTS for none. */
  title: number;
  fields: LiveField[];
}
interface LiveEnum {
  present: boolean;
  /** One less than the number of values. */
  values: number;
}
interface LiveRecipe {
  models: LiveModel[];
  enums: LiveEnum[];
}
interface FieldDecl {
  declare: boolean;
  /** 0 by its live apiId, 1 by its id, 2 by its id under a new apiId, 3 a new apiId without id. */
  match: number;
  /** 0 as live, 1 required flipped, 2 list flipped, 3 localized flipped, 4 retyped. */
  change: number;
  retype: number;
}
interface ModelDecl {
  declare: boolean;
  /** 0 by its live apiId, 1 by its id, 2 by its id under a new apiId. */
  match: number;
  fields: FieldDecl[];
  /** An added field: 0 none, 1 a string, 2 a reference to a live model, 3 an enum field. */
  extra: number;
  extraTarget: number;
  /** Title the model by its first declared single string field. */
  title: boolean;
}
interface EnumDecl {
  declare: boolean;
  /** Which live values it declares, one bit per value. */
  keep: number;
  /** Adds the value V9. */
  add: boolean;
}
interface NewModelDecl {
  present: boolean;
  /** 0 model, 1 component. */
  kind: number;
  target: number;
}
interface ConfigRecipe {
  models: ModelDecl[];
  enums: EnumDecl[];
  newModel: NewModelDecl;
  newEnum: boolean;
}
interface History {
  live: LiveRecipe;
  config: ConfigRecipe;
}

const slots = <T>(item: fc.Arbitrary<T>, length: number) =>
  fc.array(item, { minLength: length, maxLength: length });
const histories: fc.Arbitrary<History> = fc.record({
  live: fc.record({
    models: slots(
      fc.record({
        present: fc.boolean(),
        kind: fc.nat({ max: KINDS.length - 1 }),
        title: fc.nat({ max: FIELD_SLOTS }),
        fields: slots(
          fc.record({
            present: fc.boolean(),
            type: fc.nat({ max: LIVE_TYPES.length - 1 }),
            list: fc.boolean(),
            required: fc.boolean(),
            localized: fc.boolean(),
            target: fc.nat({ max: 5 }),
          }),
          FIELD_SLOTS,
        ),
      }),
      MODEL_SLOTS,
    ),
    enums: slots(
      fc.record({ present: fc.boolean(), values: fc.nat({ max: VALUE_SLOTS - 1 }) }),
      ENUM_SLOTS,
    ),
  }),
  config: fc.record({
    models: slots(
      fc.record({
        declare: fc.boolean(),
        match: fc.nat({ max: 2 }),
        fields: slots(
          fc.record({
            declare: fc.boolean(),
            match: fc.nat({ max: 3 }),
            change: fc.nat({ max: 4 }),
            retype: fc.nat({ max: SIMPLE_TYPES.length - 1 }),
          }),
          FIELD_SLOTS,
        ),
        extra: fc.nat({ max: 3 }),
        extraTarget: fc.nat({ max: 5 }),
        title: fc.boolean(),
      }),
      MODEL_SLOTS,
    ),
    enums: slots(
      fc.record({
        declare: fc.boolean(),
        keep: fc.nat({ max: 2 ** VALUE_SLOTS - 1 }),
        add: fc.boolean(),
      }),
      ENUM_SLOTS,
    ),
    newModel: fc.record({
      present: fc.boolean(),
      kind: fc.nat({ max: 1 }),
      target: fc.nat({ max: 5 }),
    }),
    newEnum: fc.boolean(),
  }),
});

/** `slot` when it's one of `choices`, else a choice picked by it. */
const prefer = (choices: readonly number[], slot: number) =>
  choices.includes(slot) ? slot : (choices[slot % choices.length] as number);
const slotOf = (id: string) => Number(id.split("_")[1]);

/** A valid live schema; choices the rules forbid fall back to a plain string field. */
function buildLive(recipe: LiveRecipe): SchemaSnapshot {
  const enumerations: EnumerationDef[] = recipe.enums.flatMap((e, i) =>
    e.present
      ? [
          {
            id: `enm_${i}`,
            apiId: `E${i}`,
            displayName: `Enum ${i}`,
            values: Array.from({ length: e.values + 1 }, (_, k) => ({
              id: `val_${i}_${k}`,
              apiId: `V${k}`,
              displayName: `V${k}`,
            })),
          },
        ]
      : [],
  );
  const present = recipe.models.flatMap((model, i) => (model.present ? [{ model, i }] : []));
  const kindOf = (model: LiveModel) => KINDS[model.kind] ?? "model";
  const targets = present.filter((s) => kindOf(s.model) !== "component").map((s) => s.i);
  const components = present.filter((s) => kindOf(s.model) === "component").map((s) => s.i);
  const enumSlots = enumerations.map((e) => slotOf(e.id));
  const models = present.map(({ model, i }): ModelDef => {
    // Only models and singletons hold component fields, so no component contains itself.
    const holder = kindOf(model) !== "component";
    const fields = model.fields.flatMap((field, j): FieldDef[] => {
      if (!field.present) return [];
      let type: LiveType = LIVE_TYPES[field.type] ?? "string";
      if (
        (type === "enum" && enumSlots.length === 0) ||
        (type === "reference" && targets.length === 0) ||
        (type === "component" && (!holder || components.length === 0))
      ) {
        type = "string";
      }
      const def: FieldDef = {
        id: `fld_${i}_${j}`,
        apiId: `f${j}`,
        displayName: `Field ${j}`,
        type,
        list: field.list,
        required: field.required,
        unique: false,
        localized: field.localized && localizable(type),
        visibility: "readWrite",
        filterable: false,
        searchable: false,
      };
      const slot = field.target;
      if (type === "enum") def.config = { enumerationId: `enm_${prefer(enumSlots, slot)}` };
      if (type === "reference") def.config = { allowedModelIds: [`mdl_${prefer(targets, slot)}`] };
      if (type === "component") {
        def.config = { allowedComponentIds: [`mdl_${prefer(components, slot)}`] };
      }
      return [def];
    });
    const def: ModelDef = {
      id: `mdl_${i}`,
      apiId: `M${i}`,
      pluralApiId: `P${i}`,
      displayName: `Model ${i}`,
      kind: kindOf(model),
      fields,
    };
    const title = fields.find((field) => field.id === `fld_${i}_${model.title}`);
    if (title?.type === "string" && !title.list) def.titleFieldId = title.id;
    return def;
  });
  return { models, enumerations };
}

// ---------------------------------------------------------------------------------------------
// The plan: the config a recipe makes, and what the model owes for it, written out from the
// recipe's choices. "new" stands for an id the resolver makes up.

/** A declared field as the resolved schema owes it. */
type OwedField = Omit<FieldDef, "id"> & { id: string };
interface OwedModel {
  id: string;
  apiId: string;
  pluralApiId: string;
  displayName: string;
  kind: string;
  /** The title field's apiId. */
  title: string | null;
  fields: OwedField[];
}
interface OwedEnumeration {
  id: string;
  apiId: string;
  displayName: string;
  values: { id: string; apiId: string; displayName: string }[];
}
interface Plan {
  live: SchemaSnapshot;
  config: SchemaConfig;
  declared: { models: OwedModel[]; enumerations: OwedEnumeration[] };
  /** Ids the config leaves out: models, `modelId.fieldId` of declared models, enumerations, `enumerationId.valueId`. */
  kept: { models: string[]; fields: string[]; enumerations: string[]; values: string[] };
  /** `modelId.fieldId` of declared fields whose type the config changes. */
  retyped: string[];
  states: string[];
}

function resolve(history: History): Plan {
  const live = buildLive(history.live);
  const states = new Set<string>();
  const kept: Plan["kept"] = { models: [], fields: [], enumerations: [], values: [] };
  const retyped: string[] = [];
  const modelDecl = (slot: number) => history.config.models[slot] as ModelDecl;
  const isDeclared = (slot: number) =>
    live.models.some((model) => model.id === `mdl_${slot}`) && modelDecl(slot).declare;
  /** The name a config gives a live model: its new apiId when it renames it. */
  const nameOf = (slot: number) =>
    isDeclared(slot) && modelDecl(slot).match === 2 ? `M${slot}r` : `M${slot}`;
  const enumDeclared = (slot: number) =>
    live.enumerations.some((e) => e.id === `enm_${slot}`) &&
    (history.config.enums[slot] as EnumDecl).declare;
  const targets = live.models.filter((m) => m.kind !== "component").map((m) => slotOf(m.id));
  const enumSlots = live.enumerations.map((e) => slotOf(e.id));

  /** A reference or enum field's names in the config, and the config it owes. */
  const reference = (slot: number) => {
    if (!isDeclared(slot)) states.add("reference to a left-out model");
    return { input: { models: [nameOf(slot)] }, config: { allowedModelIds: [`mdl_${slot}`] } };
  };
  const enumField = (slot: number) => {
    if (!enumDeclared(slot)) states.add("enum field naming a left-out enumeration");
    return { input: { enumeration: `E${slot}` }, config: { enumerationId: `enm_${slot}` } };
  };
  const owe = (
    id: string,
    input: FieldInput,
    flags: { list: boolean; required: boolean; localized: boolean },
    config?: FieldDef["config"],
  ): OwedField => ({
    id,
    apiId: input.apiId,
    displayName: input.displayName as string,
    type: input.type,
    ...flags,
    unique: false,
    visibility: "readWrite",
    filterable: false,
    searchable: false,
    ...(config ? { config } : {}),
  });

  const models: ModelInput[] = [];
  const owedModels: OwedModel[] = [];
  for (const model of live.models) {
    const i = slotOf(model.id);
    const decl = modelDecl(i);
    if (!decl.declare) {
      states.add("model left out");
      kept.models.push(model.id);
      continue;
    }
    if (decl.match === 2) states.add("model renamed by id");
    const fields: FieldInput[] = [];
    const owedFields: OwedField[] = [];
    for (const field of model.fields) {
      const j = Number(field.id.split("_")[2]);
      const fd = decl.fields[j] as FieldDecl;
      if (!fd.declare) {
        states.add("field left out");
        kept.fields.push(`${model.id}.${field.id}`);
        continue;
      }
      const apiId = fd.match === 2 ? `f${j}r` : fd.match === 3 ? `f${j}n` : `f${j}`;
      const byId = fd.match === 1 || fd.match === 2;
      if (fd.match === 0) states.add("field matched by apiId");
      if (fd.match === 2) states.add("field renamed by id");
      if (fd.match === 3) {
        states.add("field named anew");
        kept.fields.push(`${model.id}.${field.id}`);
      }
      const type = fd.change === 4 ? (SIMPLE_TYPES[fd.retype] ?? "string") : field.type;
      if (fd.match !== 3 && type !== field.type) {
        states.add("field retyped");
        retyped.push(`${model.id}.${field.id}`);
      }
      const flags = {
        list: fd.change === 2 ? !field.list : field.list,
        required: fd.change === 1 ? !field.required : field.required,
        localized: localizable(type) && (fd.change === 3 ? !field.localized : field.localized),
      };
      if (
        (field.list && !flags.list) ||
        (field.required && !flags.required) ||
        (field.localized && !flags.localized && fd.change === 3)
      ) {
        states.add("flag cleared by leaving it out");
      }
      const carried =
        type !== field.type
          ? undefined
          : field.config?.allowedModelIds
            ? reference(slotOf(field.config.allowedModelIds[0] as string))
            : field.config?.allowedComponentIds
              ? (() => {
                  const slot = slotOf(field.config?.allowedComponentIds?.[0] as string);
                  return {
                    input: { components: [nameOf(slot)] },
                    config: { allowedComponentIds: [`mdl_${slot}`] },
                  };
                })()
              : field.config?.enumerationId
                ? enumField(slotOf(field.config.enumerationId))
                : undefined;
      // Flags that are off are left out, so the resolver's defaults fill them.
      const input: FieldInput = {
        ...(byId ? { id: field.id } : {}),
        apiId,
        displayName: field.displayName,
        type,
        ...(flags.list ? { list: true } : {}),
        ...(flags.required ? { required: true } : {}),
        ...(flags.localized ? { localized: true } : {}),
        ...carried?.input,
      };
      fields.push(input);
      owedFields.push(owe(fd.match === 3 ? "new" : field.id, input, flags, carried?.config));
    }
    const extra =
      decl.extra === 2 && targets.length > 0
        ? { type: "reference" as const, ...reference(prefer(targets, decl.extraTarget)) }
        : decl.extra === 3 && enumSlots.length > 0
          ? { type: "enum" as const, ...enumField(prefer(enumSlots, decl.extraTarget)) }
          : decl.extra !== 0
            ? { type: "string" as const, input: {}, config: undefined }
            : undefined;
    if (extra) {
      const input: FieldInput = {
        apiId: "added",
        displayName: "Added",
        type: extra.type,
        ...extra.input,
      };
      fields.push(input);
      const flags = { list: false, required: false, localized: false };
      owedFields.push(owe("new", input, flags, extra.config));
    }
    const title = decl.title
      ? owedFields.find((field) => field.type === "string" && !field.list)?.apiId
      : undefined;
    const apiId = nameOf(i);
    const pluralApiId = decl.match === 2 ? `P${i}r` : `P${i}`;
    models.push({
      ...(decl.match >= 1 ? { id: model.id } : {}),
      apiId,
      pluralApiId,
      displayName: model.displayName,
      ...(model.kind !== "model" ? { kind: model.kind } : {}),
      ...(title ? { titleField: title } : {}),
      fields,
    });
    owedModels.push({
      id: model.id,
      apiId,
      pluralApiId,
      displayName: model.displayName,
      kind: model.kind,
      title: title ?? null,
      fields: owedFields,
    });
  }

  const added = history.config.newModel;
  if (added.present) {
    states.add("new model");
    const kind = added.kind === 1 ? "component" : "model";
    const fields: FieldInput[] = [{ apiId: "label", displayName: "Label", type: "string" }];
    const flags = { list: false, required: false, localized: false };
    const owedFields = [owe("new", fields[0] as FieldInput, flags)];
    if (targets.length > 0) {
      const target = reference(prefer(targets, added.target));
      const input: FieldInput = {
        apiId: "link",
        displayName: "Link",
        type: "reference",
        ...target.input,
      };
      fields.push(input);
      owedFields.push(owe("new", input, flags, target.config));
    }
    models.push({
      apiId: "Extra",
      pluralApiId: "Extras",
      displayName: "Extra",
      ...(kind !== "model" ? { kind } : {}),
      fields,
    });
    owedModels.push({
      id: "new",
      apiId: "Extra",
      pluralApiId: "Extras",
      displayName: "Extra",
      kind,
      title: null,
      fields: owedFields,
    });
  }

  const enumerations: NonNullable<SchemaConfig["enumerations"]> = [];
  const owedEnumerations: OwedEnumeration[] = [];
  for (const enumeration of live.enumerations) {
    const decl = history.config.enums[slotOf(enumeration.id)] as EnumDecl;
    if (!decl.declare) {
      states.add("enumeration left out");
      kept.enumerations.push(enumeration.id);
      continue;
    }
    const declared = enumeration.values.filter((_, k) => ((decl.keep >> k) & 1) === 1);
    for (const value of enumeration.values) {
      if (declared.includes(value)) continue;
      states.add("enumeration value left out");
      kept.values.push(`${enumeration.id}.${value.id}`);
    }
    const values = [
      ...declared,
      ...(decl.add ? [{ id: "new", apiId: "V9", displayName: "V9" }] : []),
    ];
    enumerations.push({
      apiId: enumeration.apiId,
      displayName: enumeration.displayName,
      values: values.map((value) => value.apiId),
    });
    owedEnumerations.push({
      id: enumeration.id,
      apiId: enumeration.apiId,
      displayName: enumeration.displayName,
      values,
    });
  }
  if (history.config.newEnum) {
    enumerations.push({ apiId: "EN", displayName: "New", values: ["A", "B"] });
    owedEnumerations.push({
      id: "new",
      apiId: "EN",
      displayName: "New",
      values: [
        { id: "new", apiId: "A", displayName: "A" },
        { id: "new", apiId: "B", displayName: "B" },
      ],
    });
  }

  return {
    live,
    config: { models, enumerations },
    declared: { models: owedModels, enumerations: owedEnumerations },
    kept,
    retyped: retyped.sort(),
    states: [...states],
  };
}

// ---------------------------------------------------------------------------------------------
// Reading a schema: the kept elements by id, the declared ones as the model writes them out.

const STATES = [
  "model left out",
  "field left out",
  "field matched by apiId",
  "field renamed by id",
  "field named anew",
  "field retyped",
  "flag cleared by leaving it out",
  "model renamed by id",
  "new model",
  "enumeration left out",
  "enumeration value left out",
  "reference to a left-out model",
  "enum field naming a left-out enumeration",
] as const;

/** The kept elements of `schema` by the plan's ids (null when missing), and their order. */
function keptIn(schema: SchemaSnapshot, plan: Plan) {
  const model = (id: string) => schema.models.find((candidate) => candidate.id === id);
  const enumeration = (id: string) => schema.enumerations.find((candidate) => candidate.id === id);
  // `parentId.childId` pairs.
  const keptFields = plan.kept.fields.map((key) => key.split(".") as [string, string]);
  const keptValues = plan.kept.values.map((key) => key.split(".") as [string, string]);
  const fieldOrder = (modelId: string) =>
    (model(modelId)?.fields ?? [])
      .map((field) => field.id)
      .filter((id) => keptFields.some(([m, f]) => m === modelId && f === id));
  const valueOrder = (enumerationId: string) =>
    (enumeration(enumerationId)?.values ?? [])
      .map((value) => value.id)
      .filter((id) => keptValues.some(([e, v]) => e === enumerationId && v === id));
  return {
    models: plan.kept.models.map((id) => model(id) ?? null),
    fields: keptFields.map(([m, f]) => model(m)?.fields.find((field) => field.id === f) ?? null),
    enumerations: plan.kept.enumerations.map((id) => enumeration(id) ?? null),
    values: keptValues.map(
      ([e, v]) => enumeration(e)?.values.find((value) => value.id === v) ?? null,
    ),
    order: {
      models: schema.models.map((m) => m.id).filter((id) => plan.kept.models.includes(id)),
      enumerations: schema.enumerations
        .map((e) => e.id)
        .filter((id) => plan.kept.enumerations.includes(id)),
      fields: [...new Set(keptFields.map(([m]) => m))].map((m) => fieldOrder(m)),
      values: [...new Set(keptValues.map(([e]) => e))].map((e) => valueOrder(e)),
    },
  };
}

/** The declared elements of `resolved` in the model's form: ids not in the live schema read "new". */
function declaredIn(resolved: SchemaSnapshot, plan: Plan) {
  const liveModelIds = new Set(plan.live.models.map((model) => model.id));
  const liveEnumIds = new Set(plan.live.enumerations.map((e) => e.id));
  return {
    models: plan.declared.models.map((owed) => {
      const model =
        owed.id === "new"
          ? resolved.models.find((candidate) => candidate.apiId === owed.apiId)
          : resolved.models.find((candidate) => candidate.id === owed.id);
      if (!model) return null;
      const liveFields = new Set(
        plan.live.models.find((m) => m.id === model.id)?.fields.map((field) => field.id) ?? [],
      );
      const named = new Set(owed.fields.map((field) => field.apiId));
      return {
        id: liveModelIds.has(model.id) ? model.id : "new",
        apiId: model.apiId,
        pluralApiId: model.pluralApiId,
        displayName: model.displayName,
        kind: model.kind,
        title: model.fields.find((field) => field.id === model.titleFieldId)?.apiId ?? null,
        fields: model.fields
          .filter((field) => named.has(field.apiId))
          .map((field) => ({ ...field, id: liveFields.has(field.id) ? field.id : "new" })),
      };
    }),
    enumerations: plan.declared.enumerations.map((owed) => {
      const enumeration =
        owed.id === "new"
          ? resolved.enumerations.find((candidate) => candidate.apiId === owed.apiId)
          : resolved.enumerations.find((candidate) => candidate.id === owed.id);
      if (!enumeration) return null;
      const liveValues = new Set(
        plan.live.enumerations
          .find((e) => e.id === enumeration.id)
          ?.values.map((value) => value.id) ?? [],
      );
      const named = new Set(owed.values.map((value) => value.apiId));
      return {
        id: liveEnumIds.has(enumeration.id) ? enumeration.id : "new",
        apiId: enumeration.apiId,
        displayName: enumeration.displayName,
        values: enumeration.values
          .filter((value) => named.has(value.apiId))
          .map((value) => ({ ...value, id: liveValues.has(value.id) ? value.id : "new" })),
      };
    }),
  };
}

// ---------------------------------------------------------------------------------------------
// Constructed histories: each edits a generated history so that it enters one state, within
// the values the arbitrary can generate.

type Edit = (history: History) => void;
const construct = (name: (typeof STATES)[number], edit: Edit) => ({
  name,
  enters: [name],
  build: (generated: History): History => {
    const history = structuredClone(generated);
    edit(history);
    return history;
  },
});
const liveModel = (history: History, i: number) => history.live.models[i] as LiveModel;
const liveField = (history: History, i: number, j: number) =>
  liveModel(history, i).fields[j] as LiveField;
const declModel = (history: History, i: number) => history.config.models[i] as ModelDecl;
const declField = (history: History, i: number, j: number) =>
  declModel(history, i).fields[j] as FieldDecl;
const liveEnum = (history: History, e: number) => history.live.enums[e] as LiveEnum;
const declEnum = (history: History, e: number) => history.config.enums[e] as EnumDecl;
/** Model 0 is a live model the config declares. */
const declaredModel: Edit = (history) => {
  Object.assign(liveModel(history, 0), { present: true, kind: 0 });
  declModel(history, 0).declare = true;
};
/** Model 0's field 0 is a plain string field the config declares by id, as it is. */
const declaredField = (fd: Partial<FieldDecl>, field: Partial<LiveField> = {}): Edit => {
  return (history) => {
    declaredModel(history);
    Object.assign(liveField(history, 0, 0), {
      present: true,
      type: 0,
      list: false,
      required: false,
      localized: false,
      ...field,
    });
    Object.assign(declField(history, 0, 0), { declare: true, match: 1, change: 0, ...fd });
  };
};

const constructed = [
  construct("model left out", (history) => {
    liveModel(history, 1).present = true;
    declModel(history, 1).declare = false;
  }),
  construct("field left out", (history) => {
    declaredModel(history);
    liveField(history, 0, 1).present = true;
    declField(history, 0, 1).declare = false;
  }),
  construct("field matched by apiId", declaredField({ match: 0 })),
  construct("field renamed by id", declaredField({ match: 2 })),
  construct("field named anew", declaredField({ match: 3 })),
  construct("field retyped", declaredField({ change: 4, retype: 1 })),
  construct("flag cleared by leaving it out", declaredField({ change: 1 }, { required: true })),
  construct("model renamed by id", (history) => {
    declaredModel(history);
    declModel(history, 0).match = 2;
  }),
  construct("new model", (history) => {
    history.config.newModel.present = true;
  }),
  construct("enumeration left out", (history) => {
    liveEnum(history, 0).present = true;
    declEnum(history, 0).declare = false;
  }),
  construct("enumeration value left out", (history) => {
    Object.assign(liveEnum(history, 0), { present: true, values: 2 });
    Object.assign(declEnum(history, 0), { declare: true, keep: 1 });
  }),
  construct("reference to a left-out model", (history) => {
    declaredModel(history);
    Object.assign(liveModel(history, 1), { present: true, kind: 0 });
    declModel(history, 1).declare = false;
    Object.assign(declModel(history, 0), { extra: 2, extraTarget: 1 });
  }),
  construct("enum field naming a left-out enumeration", (history) => {
    declaredModel(history);
    liveEnum(history, 0).present = true;
    declEnum(history, 0).declare = false;
    Object.assign(declModel(history, 0), { extra: 3, extraTarget: 0 });
  }),
];

// ---------------------------------------------------------------------------------------------
// The driver: the real resolver, planned and applied with the real `planSchema` and
// `applyOps`, then resolved and planned again against the applied schema.

/** An id `newId` makes up (live ids here are `mdl_0`, `fld_0_1`, …). */
const MADE_UP_ID = /\b(?:mdl|fld|enm|val)_[a-z0-9]{12}\b/g;

function driver(plan: Plan, observe: (checkpoint: string, value: unknown) => void) {
  // Made-up ids are random: the trace records them as `new_1`, `new_2`… in order of first
  // appearance, so equal ids stay equal and a rerun records the same trace.
  const names = new Map<string, string>();
  const record = (checkpoint: string, value: unknown) =>
    observe(
      checkpoint,
      JSON.parse(
        JSON.stringify(value).replace(MADE_UP_ID, (id) => {
          if (!names.has(id)) names.set(id, `new_${names.size + 1}`);
          return names.get(id) as string;
        }),
      ),
    );
  const attempt = <T>(run: () => T): { value: T } | { error: string } => {
    try {
      return { value: run() };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  };
  const keep = { keepUndeclared: true };
  const resolved = attempt(() => resolveConfig(plan.config, plan.live, keep));
  record("resolved", resolved);
  if (!("value" in resolved)) return;
  const planned = attempt(() => planSchema(plan.live, resolved.value).ops);
  record("plan", planned);
  if (!("value" in planned)) return;
  const applied = attempt(() => applyOps(plan.live, planned.value));
  record("applied", "value" in applied ? { value: true } : applied);
  if (!("value" in applied)) return;
  record(
    "second plan",
    attempt(() => planSchema(applied.value, resolveConfig(plan.config, applied.value, keep)).ops),
  );
}

const observed = (observations: ReadonlyArray<Observation>, checkpoint: string) =>
  observations.find((observation) => observation.checkpoint === checkpoint)?.value as
    | { value: unknown }
    | { error: string }
    | undefined;

/** The resolved schema, or the violation of a resolver that refused a valid config. */
function resolvedOf(observations: ReadonlyArray<Observation>, law: string) {
  const resolved = observed(observations, "resolved");
  if (resolved && "value" in resolved) return resolved.value as SchemaSnapshot;
  return violation(
    "resolved",
    `resolveConfig refused a valid config: ${JSON.stringify(resolved)}`,
    law,
  );
}

const configs = {
  arbitrary: histories,
  states: STATES,
  runs: 100,
  fixedSeeds: [20261216],
  constructed,
};

const AUTHORITY_ADOPTED =
  "Requested by John Long (GitHub login not given), 2026-12-16; the laws restate the documented behavior of keepUndeclared, schema.plan and schema.applyConfig.";

/** Replaces one checkpoint's recorded value; a calibration's wrong answer. */
const replace = (trace: ReadonlyArray<Observation>, checkpoint: string, value: unknown) =>
  trace.map((observation) =>
    observation.checkpoint === checkpoint ? { checkpoint, value } : observation,
  );
/** The trace with the resolved schema changed by `edit`. */
const editResolved = (
  trace: ReadonlyArray<Observation>,
  edit: (schema: SchemaSnapshot) => void,
) => {
  const resolved = observed(trace, "resolved");
  if (!resolved || !("value" in resolved)) return undefined;
  const schema = structuredClone(resolved.value as SchemaSnapshot);
  edit(schema);
  return replace(trace, "resolved", { value: schema });
};

oracleProperty({
  id: "core.resolveConfig.keepsUndeclared",
  owns: ["src/schemaConfig.ts#resolveConfig"],
  law: {
    statement:
      "For every live schema and every config valid against it, resolveConfig with keepUndeclared keeps every live model, field, enumeration and enumeration value the config doesn't declare, under its id, equal to its live self and in its live order among the kept elements; and planSchema's plan deletes no model, no enumeration, and exactly the declared fields whose type the config changes.",
    authority: `packages/core/src/schemaConfig.ts, ResolveOptions.keepUndeclared: "Keep what the config leaves out: live models, fields, groups, enumerations, their values and taxonomies stay as they are"; packages/management/README.md: "Unlike \`tessera apply\`, these never delete"; packages/core/src/ops.ts: a type change is delete + add. ${AUTHORITY_ADOPTED}`,
    limits:
      "Three model slots of three fields and two enumerations of up to three values; groups and taxonomies aren't generated. Where a kept element lands between declared ones isn't judged.",
  },
  histories: configs,
  resolve,
  reached: (plan) => plan.states,
  model: (plan) => ({
    kept: keptIn(plan.live, plan),
    deletions: { models: [], enumerations: [], fields: plan.retyped },
  }),
  driver,
  check: (plan, observations, expected) => {
    const law = "keeps what it leaves out";
    const resolved = resolvedOf(observations, law);
    if (!("models" in resolved)) return resolved;
    const planned = observed(observations, "plan");
    if (!planned || !("value" in planned)) {
      return violation("plan", `planSchema refused: ${JSON.stringify(planned)}`, law);
    }
    const ops = planned.value as {
      op: string;
      modelId?: string;
      fieldId?: string;
      enumerationId?: string;
    }[];
    const deletions = {
      models: ops.filter((op) => op.op === "deleteModel").map((op) => String(op.modelId)),
      enumerations: ops
        .filter((op) => op.op === "deleteEnumeration")
        .map((op) => String(op.enumerationId)),
      fields: ops
        .filter((op) => op.op === "deleteField")
        .map((op) => `${op.modelId}.${op.fieldId}`)
        .sort(),
    };
    return (
      differs("resolved", law, keptIn(resolved, plan), expected.kept) ??
      differs("plan", law, deletions, expected.deletions) ??
      pass
    );
  },
  calibrations: [
    {
      name: "a left-out field dropped",
      law: "keeps what it leaves out",
      history: { constructed: "field left out" },
      corrupt: (trace) =>
        editResolved(trace, (schema) => {
          const model = schema.models.find((candidate) => candidate.id === "mdl_0");
          if (model) model.fields = model.fields.filter((field) => field.id !== "fld_0_1");
        }),
    },
  ],
});

oracleProperty({
  id: "core.resolveConfig.declaresWhatItSays",
  owns: ["src/schemaConfig.ts#resolveConfig"],
  law: {
    statement:
      "For every live schema and every config valid against it, resolveConfig with keepUndeclared holds every declared model, field, enumeration and value as the config states it: flags it leaves out off, visibility readWrite, apiIds it names resolved to the ids of declared or kept elements, fields and values in the config's order; an element named by its id or a live apiId keeps the live id, and one named anew gets an id no live element has.",
    authority: `packages/core/src/schemaConfig.ts, file comment: "an element without one is matched to the live schema by apiId, and gets a new id when it's new. Flags default to off, visibility to readWrite"; ResolveOptions.keepUndeclared: "declared fields may name them by apiId". ${AUTHORITY_ADOPTED}`,
    limits:
      "Display names and plural apiIds are always given, so their defaults aren't judged; descriptions, initial values, validations, conditions, slugs, groups and taxonomies aren't generated; model kinds never change.",
  },
  histories: configs,
  resolve,
  reached: (plan) => plan.states,
  model: (plan) => plan.declared,
  driver,
  check: (plan, observations, expected) => {
    const law = "declares what it says";
    const resolved = resolvedOf(observations, law);
    if (!("models" in resolved)) return resolved;
    return differs("resolved", law, declaredIn(resolved, plan), expected) ?? pass;
  },
  calibrations: [
    {
      name: "a flag left out still on",
      law: "declares what it says",
      history: { constructed: "flag cleared by leaving it out" },
      corrupt: (trace) =>
        editResolved(trace, (schema) => {
          const field = schema.models
            .find((candidate) => candidate.id === "mdl_0")
            ?.fields.find((candidate) => candidate.id === "fld_0_0");
          if (field) field.required = true;
        }),
    },
  ],
});

oracleProperty({
  id: "core.resolveConfig.settles",
  owns: ["src/schemaConfig.ts#resolveConfig"],
  law: {
    statement:
      "For every live schema and every config valid against it, the plan from resolveConfig with keepUndeclared applies, and resolving the same config against the applied schema and planning again gives no ops.",
    authority: `packages/management/README.md, Schema as code: "Run again: no ops, nothing sent, and \`changesetId\` is null". ${AUTHORITY_ADOPTED}`,
    limits:
      "Checks that a second plan is empty, not that the first is the smallest; same schema bounds as the other laws.",
  },
  histories: configs,
  resolve,
  reached: (plan) => plan.states,
  model: () => ({ applied: { value: true }, second: { value: [] } }),
  driver,
  check: (_plan, observations, expected) => {
    const law = "settles";
    const resolved = resolvedOf(observations, law);
    if (!("models" in resolved)) return resolved;
    return (
      differs("applied", law, observed(observations, "applied") ?? null, expected.applied) ??
      differs("second plan", law, observed(observations, "second plan") ?? null, expected.second) ??
      pass
    );
  },
  calibrations: [
    {
      name: "a leftover op",
      law: "settles",
      history: { constructed: "field renamed by id" },
      corrupt: (trace) =>
        replace(trace, "second plan", {
          value: [
            { op: "updateField", modelId: "mdl_0", fieldId: "fld_0_0", patch: { required: true } },
          ],
        }),
    },
  ],
});
