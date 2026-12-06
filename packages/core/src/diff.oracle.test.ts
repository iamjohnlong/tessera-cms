/**
 * This oracle owns `diffSchemas`' promise that its ops turn one valid schema into another,
 * checked on the schema `applyOps` builds from them and on a second diff against the target.
 * It owns `src/diff.ts#diffSchemas` and its call tree.
 *
 * ```ts
 * applyOps(a, diffSchemas(a, b))                  // → b, model and enumeration order aside, initialValue: null as none
 * diffSchemas(applyOps(a, diffSchemas(a, b)), b)  // → [] (the plan settles)
 * diffSchemas(a, a)                               // → []
 * diffSchemas(a, withFieldRenamed(a))             // → [updateField …], never deleteField + addField
 * ```
 *
 * The easy case to get wrong is a model that changes kind. A page that becomes a singleton
 * differs from the old schema in `kind` alone, so a diff that only patches the properties it
 * knows returns `[]`, and a plan says "no changes" while the two schemas disagree.
 *
 * Three parts make the promise hard. The diff matches models, fields and enumerations by
 * their stable ids, so a field that keeps its id is the same field even when its apiId,
 * flags or position change; only a new type forces a delete and an add. The diff is built
 * against the schema its earlier ops produce, because ops have side effects: deleting a
 * field drops the title field and slug sources that pointed at it, and later ops must put
 * them back. And a patch uses `null` to remove a property, so `null` can't be a value a
 * patch sets.
 *
 * Round trip: for every pair of valid schemas `a` and `b`, `applyOps(a, diffSchemas(a, b))`
 * succeeds and equals `b`, field order included, model and enumeration order aside ("Invariant:
 * `applyOps(a, diffSchemas(a, b))` deep-equals `b` (field order included) for any valid `a`,
 * `b`", TESSERA_PLAN.md, Step 2, `diff.ts`). A field's `initialValue: null` counts as no
 * initial value. When it breaks, a schema-as-code apply leaves the project different from its
 * config, with no error.
 *
 * The plan settles: for every such pair, once the diff applies, diffing the applied schema
 * against `b` gives no ops, and a schema diffed with itself gives none. When it breaks, a CLI plan proposes the same
 * change after every apply, or shows changes where there are none.
 *
 * Deletes only what must go: for every such pair, the diff deletes exactly the fields that `b`
 * drops or keeps under the same id with another type, the models `b` drops, and the
 * enumerations `b` drops ("Models, fields and enumerations are matched by id, so an apiId
 * change is a rename, not a delete + add", `diff.ts`). Deleting a field wipes its content in
 * every entry, so an extra delete loses content and a missing one keeps a field `b` removed.
 *
 * The model reads only the pair: the expected schema is `b` with models and enumerations
 * sorted by id and `initialValue: null` dropped, and the expected deletions are the ids that
 * `b` drops or retypes. The histories are recipes over four model slots of four fields and two
 * enumeration slots; each recipe builds a valid schema, and a change mask picks which choices
 * `b` takes from a second recipe, one property at a time or a whole field or model. Constructed
 * histories enter each of the six kind changes, setting and clearing a `null` initial value,
 * and each kind of rename, retype, reorder, creation and deletion on every run. The driver
 * records the ops, the applied schema (or its error), the second diff and both self-diffs.
 *
 * Limits: the oracle doesn't check what a changeset does to existing entries when a model's
 * kind changes (that is the backend's `changesets.apply`), whether an op is destructive
 * (`isDestructiveOp`), or that the diff is minimal beyond its deletions. Names come from a
 * fixed valid set, so invalid or reserved apiIds are outside the grammar; schemas have at most
 * four models of four fields and two enumerations; initial values come from a fixed set of
 * JSON values.
 */
import { differs, type Observation, oracleProperty, pass, violation } from "@tanstack/oracles";
import fc from "fast-check";
import { applyOps } from "./applyOps";
import { diffSchemas } from "./diff";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";

// ---------------------------------------------------------------------------------------------
// The grammar: recipes of plain choices. `build` turns one into a valid schema by the schema
// rules of TESSERA_PLAN.md, Step 2 (`applyOps.ts` invariants), stated here independently.

const MODEL_SLOTS = 4;
const FIELD_SLOTS = 4;
const ENUM_SLOTS = 2;

const TYPES = [
  "string",
  "text",
  "markdown",
  "slug",
  "richText",
  "int",
  "float",
  "boolean",
  "date",
  "datetime",
  "json",
  "color",
  "location",
  "enum",
  "reference",
  "component",
  "email",
  "url",
  "asset",
] as const;
type FieldType = (typeof TYPES)[number];
const KINDS = ["model", "singleton", "component"] as const;
const VISIBILITIES = ["readWrite", "readOnly", "hidden", "apiOnly"] as const;
/** Index 0 is "no initial value"; the rest are JSON values a field may start with. */
const INITIALS: readonly unknown[] = [undefined, null, 0, false, "", "x", [], {}, { a: 1 }];
const NULL_INITIAL = 1;
const TEXT_INITIAL = 5;

const INDEXABLE: Partial<Record<FieldType, true>> = {
  string: true,
  slug: true,
  email: true,
  url: true,
  int: true,
  float: true,
  boolean: true,
  date: true,
  datetime: true,
};
const UNIQUE_CAPABLE: Partial<Record<FieldType, true>> = {
  string: true,
  slug: true,
  email: true,
  url: true,
  int: true,
  float: true,
  date: true,
  datetime: true,
};
const SEARCHABLE: Partial<Record<FieldType, true>> = {
  string: true,
  text: true,
  markdown: true,
  slug: true,
  richText: true,
};
const NON_LOCALIZABLE: Partial<Record<FieldType, true>> = { reference: true, component: true };

interface FieldRecipe {
  present: boolean;
  type: number;
  list: boolean;
  required: boolean;
  unique: boolean;
  localized: boolean;
  visibility: number;
  filterable: boolean;
  searchable: boolean;
  description: number;
  initial: number;
  target: number;
  apiId: number;
  validation: boolean;
}
interface ModelRecipe {
  present: boolean;
  kind: number;
  /** A field slot, or FIELD_SLOTS for none. */
  title: number;
  description: boolean;
  apiId: number;
  reverse: boolean;
  fields: FieldRecipe[];
}
interface EnumRecipe {
  present: boolean;
  /** One less than the number of values. */
  values: number;
  reverse: boolean;
  apiId: number;
}
interface SchemaRecipe {
  enums: EnumRecipe[];
  models: ModelRecipe[];
}
/**
 * `a`, a second recipe `alt`, and change masks: `b` is `a` with the choices the masks pick
 * taken from `alt`.
 */
interface History {
  a: SchemaRecipe;
  alt: SchemaRecipe;
  /** Per model slot: 0 none, 1 kind, 2 title, 3 description, 4 apiId, 5 order, 6 presence, 7 the whole model. */
  modelChange: number[];
  /** Per field slot: 0 none, 1–14 one property in FIELD_PROPERTIES order, 15 the whole field, 16 none. */
  fieldChange: number[][];
  /** Per enumeration slot: 0 none, 1 values, 2 order, 3 apiId, 4 presence. */
  enumChange: number[];
}
const FIELD_PROPERTIES = [
  "present",
  "type",
  "list",
  "required",
  "unique",
  "localized",
  "visibility",
  "filterable",
  "searchable",
  "description",
  "initial",
  "target",
  "apiId",
  "validation",
] as const satisfies readonly (keyof FieldRecipe)[];

const fieldRecipe = fc.record({
  present: fc.boolean(),
  type: fc.nat({ max: TYPES.length - 1 }),
  list: fc.boolean(),
  required: fc.boolean(),
  unique: fc.boolean(),
  localized: fc.boolean(),
  visibility: fc.nat({ max: VISIBILITIES.length - 1 }),
  filterable: fc.boolean(),
  searchable: fc.boolean(),
  description: fc.nat({ max: 2 }),
  initial: fc.nat({ max: INITIALS.length - 1 }),
  target: fc.nat({ max: 7 }),
  apiId: fc.nat({ max: 1 }),
  validation: fc.boolean(),
});
const modelRecipe = fc.record({
  present: fc.boolean(),
  kind: fc.nat({ max: KINDS.length - 1 }),
  title: fc.nat({ max: FIELD_SLOTS }),
  description: fc.boolean(),
  apiId: fc.nat({ max: 1 }),
  reverse: fc.boolean(),
  fields: fc.array(fieldRecipe, { minLength: FIELD_SLOTS, maxLength: FIELD_SLOTS }),
});
const enumRecipe = fc.record({
  present: fc.boolean(),
  values: fc.nat({ max: 2 }),
  reverse: fc.boolean(),
  apiId: fc.nat({ max: 1 }),
});
const schemaRecipe = fc.record({
  enums: fc.array(enumRecipe, { minLength: ENUM_SLOTS, maxLength: ENUM_SLOTS }),
  models: fc.array(modelRecipe, { minLength: MODEL_SLOTS, maxLength: MODEL_SLOTS }),
});
const histories: fc.Arbitrary<History> = fc.record({
  a: schemaRecipe,
  alt: schemaRecipe,
  modelChange: fc.array(fc.nat({ max: 7 }), { minLength: MODEL_SLOTS, maxLength: MODEL_SLOTS }),
  fieldChange: fc.array(
    fc.array(fc.nat({ max: 16 }), { minLength: FIELD_SLOTS, maxLength: FIELD_SLOTS }),
    { minLength: MODEL_SLOTS, maxLength: MODEL_SLOTS },
  ),
  enumChange: fc.array(fc.nat({ max: 4 }), { minLength: ENUM_SLOTS, maxLength: ENUM_SLOTS }),
});

/** `b`'s recipe: `a` with the masked choices taken from `alt`. */
function changed(history: History): SchemaRecipe {
  const { a, alt } = history;
  return {
    enums: a.enums.map((recipe, i) => {
      const other = alt.enums[i] as EnumRecipe;
      switch (history.enumChange[i]) {
        case 1:
          return { ...recipe, values: other.values };
        case 2:
          return { ...recipe, reverse: other.reverse };
        case 3:
          return { ...recipe, apiId: other.apiId };
        case 4:
          return { ...recipe, present: other.present };
        default:
          return recipe;
      }
    }),
    models: a.models.map((recipe, i) => {
      const other = alt.models[i] as ModelRecipe;
      const change = history.modelChange[i];
      if (change === 7) return other;
      const fields = recipe.fields.map((field, j) => {
        const pick = history.fieldChange[i]?.[j] ?? 0;
        const otherField = other.fields[j] as FieldRecipe;
        if (pick === 15) return otherField;
        const property = FIELD_PROPERTIES[pick - 1];
        return property ? { ...field, [property]: otherField[property] } : field;
      });
      const model = { ...recipe, fields };
      if (change === 1) return { ...model, kind: other.kind };
      if (change === 2) return { ...model, title: other.title };
      if (change === 3) return { ...model, description: other.description };
      if (change === 4) return { ...model, apiId: other.apiId };
      if (change === 5) return { ...model, reverse: other.reverse };
      if (change === 6) return { ...model, present: other.present };
      return model;
    }),
  };
}

/** A valid schema from a recipe; choices the rules forbid fall back to the nearest legal one. */
function build(recipe: SchemaRecipe): SchemaSnapshot {
  const enumerations = recipe.enums.flatMap((e, i) => {
    if (!e.present) return [];
    const values = Array.from({ length: e.values + 1 }, (_, k) => ({
      id: `val_${i}_${k}`,
      apiId: `V${k}`,
      displayName: `Value ${k}`,
    }));
    return [
      {
        id: `enm_${i}`,
        apiId: `E${i}v${e.apiId}`,
        displayName: `Enum ${i}`,
        values: e.reverse ? values.reverse() : values,
      },
    ];
  });
  const slots = recipe.models.flatMap((model, i) => (model.present ? [{ model, i }] : []));
  const kindOf = (model: ModelRecipe) => KINDS[model.kind] ?? "model";
  const models = slots.map(({ model, i }): ModelDef => {
    // References point at models and singletons; a component's component fields point only at
    // components in earlier slots, so no component contains itself.
    const targets = slots.filter((s) => kindOf(s.model) !== "component").map((s) => `mdl_${s.i}`);
    const components = slots
      .filter((s) => kindOf(s.model) === "component" && (kindOf(model) !== "component" || s.i < i))
      .map((s) => `mdl_${s.i}`);
    const typed = model.fields.flatMap((field, j) => {
      if (!field.present) return [];
      let type: FieldType = TYPES[field.type] ?? "string";
      if (
        (type === "enum" && enumerations.length === 0) ||
        (type === "reference" && targets.length === 0) ||
        (type === "component" && components.length === 0)
      ) {
        type = "string";
      }
      return [{ field, j, type }];
    });
    const fields = typed.map(({ field, j, type }): FieldDef => {
      const filterable = field.filterable && INDEXABLE[type] === true;
      const def: FieldDef = {
        id: `fld_${i}_${j}`,
        apiId: `f${j}v${field.apiId}`,
        displayName: `Field ${j}`,
        type,
        list: field.list,
        required: field.required,
        unique: field.unique && filterable && !field.list && UNIQUE_CAPABLE[type] === true,
        localized: field.localized && NON_LOCALIZABLE[type] !== true,
        visibility: VISIBILITIES[field.visibility] ?? "readWrite",
        filterable,
        searchable: field.searchable && SEARCHABLE[type] === true,
      };
      if (field.description > 0) def.description = field.description === 1 ? "" : "Help";
      if (field.initial > 0) def.initialValue = structuredClone(INITIALS[field.initial]);
      if (field.validation) def.validations = { maxLength: 10 };
      const pick = <T>(choices: T[]) => choices[field.target % choices.length] as T;
      if (type === "enum") def.config = { enumerationId: pick(enumerations).id };
      if (type === "reference") def.config = { allowedModelIds: [pick(targets)] };
      if (type === "component") def.config = { allowedComponentIds: [pick(components)] };
      if (type === "richText" && field.target % 2 === 1 && targets.length > 0) {
        def.config = { allowedModelIds: [pick(targets)] };
      }
      if (type === "asset" && field.target % 2 === 1)
        def.config = { allowedMimeTypes: ["image/*"] };
      if (type === "slug") {
        const sources = typed.filter((t) => t.type === "string" && t.j !== j);
        if (sources.length > 0) def.config = { slugSourceFieldId: `fld_${i}_${pick(sources).j}` };
      }
      return def;
    });
    const titleSlot = typed.find((t) => t.j === model.title);
    const def: ModelDef = {
      id: `mdl_${i}`,
      apiId: `M${i}v${model.apiId}`,
      pluralApiId: `P${i}v${model.apiId}`,
      displayName: `Model ${i}`,
      kind: kindOf(model),
      fields: model.reverse ? fields.reverse() : fields,
    };
    if (titleSlot?.type === "string" && !titleSlot.field.list)
      def.titleFieldId = `fld_${i}_${titleSlot.j}`;
    if (model.description) def.description = "About";
    return def;
  });
  return { models, enumerations };
}

interface Plan {
  a: SchemaSnapshot;
  b: SchemaSnapshot;
}
const resolve = (history: History): Plan => ({ a: build(history.a), b: build(changed(history)) });

// ---------------------------------------------------------------------------------------------
// The model: pure functions of the pair.

/**
 * The form the round trip compares: models and enumerations sorted by id (their order carries
 * no meaning, `diff.ts`), and a field's `initialValue: null` dropped (decision B: it means no
 * initial value). Field order is kept.
 */
function comparable(schema: SchemaSnapshot): SchemaSnapshot {
  const byId = <T extends { id: string }>(items: readonly T[]) =>
    [...items].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  return {
    models: byId(schema.models).map((model) => ({
      ...model,
      fields: model.fields.map((field) => {
        if (field.initialValue !== null) return field;
        const { initialValue: _none, ...rest } = field;
        return rest;
      }),
    })),
    enumerations: byId(schema.enumerations),
  };
}

interface Deletions {
  fields: string[];
  models: string[];
  enumerations: string[];
}
/** What the diff must delete: what `b` drops, and fields `b` keeps under their id with another type. */
function expectedDeletions({ a, b }: Plan): Deletions {
  const fields: string[] = [];
  for (const model of a.models) {
    const target = b.models.find((candidate) => candidate.id === model.id);
    if (!target) continue;
    for (const field of model.fields) {
      const kept = target.fields.find((candidate) => candidate.id === field.id);
      if (!kept || kept.type !== field.type) fields.push(`${model.id}.${field.id}`);
    }
  }
  const missing = <T extends { id: string }>(from: readonly T[], to: readonly T[]) =>
    from.filter((item) => !to.some((candidate) => candidate.id === item.id)).map((item) => item.id);
  return {
    fields: fields.sort(),
    models: missing(a.models, b.models).sort(),
    enumerations: missing(a.enumerations, b.enumerations).sort(),
  };
}

// ---------------------------------------------------------------------------------------------
// Reach: the situations the laws depend on, read from the pair alone.

const KIND_CHANGES = KINDS.flatMap((from) =>
  KINDS.filter((to) => to !== from).map((to) => `kind ${from} → ${to}`),
);
const STATES = [
  ...KIND_CHANGES,
  "null initial value set",
  "null initial value cleared",
  "field retyped",
  "field renamed",
  "field deleted",
  "fields reordered",
  "model created",
  "model deleted",
  "enumeration deleted",
] as const;

function reachedStates({ a, b }: Plan): string[] {
  const states = new Set<string>();
  for (const model of b.models) {
    const before = a.models.find((candidate) => candidate.id === model.id);
    if (!before) {
      states.add("model created");
      continue;
    }
    if (before.kind !== model.kind) states.add(`kind ${before.kind} → ${model.kind}`);
    const common = model.fields
      .filter((f) => before.fields.some((g) => g.id === f.id))
      .map((f) => f.id);
    const commonBefore = before.fields.filter((f) => common.includes(f.id)).map((f) => f.id);
    if (common.join() !== commonBefore.join()) states.add("fields reordered");
    for (const field of before.fields) {
      const after = model.fields.find((candidate) => candidate.id === field.id);
      if (!after) states.add("field deleted");
      else if (after.type !== field.type) states.add("field retyped");
      else if (after.apiId !== field.apiId) states.add("field renamed");
      if (after && after.initialValue === null && field.initialValue !== null) {
        states.add("null initial value set");
      }
      if (after && field.initialValue === null && !("initialValue" in after)) {
        states.add("null initial value cleared");
      }
    }
  }
  if (a.models.some((model) => !b.models.some((candidate) => candidate.id === model.id))) {
    states.add("model deleted");
  }
  if (a.enumerations.some((e) => !b.enumerations.some((candidate) => candidate.id === e.id))) {
    states.add("enumeration deleted");
  }
  return [...states];
}

// ---------------------------------------------------------------------------------------------
// Constructed histories: each edits a generated history so that it enters one state, within
// the values the arbitrary can generate.

type Edit = (history: History) => void;
const construct = (name: string, edit: Edit) => ({
  name,
  enters: [name],
  build: (generated: History): History => {
    const history = structuredClone(generated);
    edit(history);
    return history;
  },
});
const modelSlot = (history: History, recipe: "a" | "alt", i: number) =>
  history[recipe].models[i] as ModelRecipe;
const fieldSlot = (history: History, recipe: "a" | "alt", i: number, j: number) =>
  modelSlot(history, recipe, i).fields[j] as FieldRecipe;
/** Model 0 exists in both schemas, with field 0 a plain string that the masks leave alone. */
const stableField: Edit = (history) => {
  modelSlot(history, "a", 0).present = true;
  history.modelChange[0] = 0;
  Object.assign(fieldSlot(history, "a", 0, 0), { present: true, type: 0, list: false });
  (history.fieldChange[0] as number[])[0] = 0;
};
const changeField =
  (
    property: (typeof FIELD_PROPERTIES)[number],
    from: number | boolean,
    to: number | boolean,
  ): Edit =>
  (history) => {
    stableField(history);
    Object.assign(fieldSlot(history, "a", 0, 0), { [property]: from });
    Object.assign(fieldSlot(history, "alt", 0, 0), { [property]: to });
    (history.fieldChange[0] as number[])[0] = FIELD_PROPERTIES.indexOf(property) + 1;
  };

const constructed = [
  ...KINDS.flatMap((from, f) =>
    KINDS.flatMap((to, t) =>
      from === to
        ? []
        : [
            construct(`kind ${from} → ${to}`, (history) => {
              modelSlot(history, "a", 0).present = true;
              modelSlot(history, "a", 0).kind = f;
              modelSlot(history, "alt", 0).kind = t;
              history.modelChange[0] = 1;
            }),
          ],
    ),
  ),
  construct("null initial value set", changeField("initial", TEXT_INITIAL, NULL_INITIAL)),
  construct("null initial value cleared", changeField("initial", NULL_INITIAL, 0)),
  construct("field retyped", changeField("type", 0, TYPES.indexOf("int"))),
  construct("field renamed", changeField("apiId", 0, 1)),
  construct("field deleted", changeField("present", true, false)),
  construct("fields reordered", (history) => {
    stableField(history);
    fieldSlot(history, "a", 0, 1).present = true;
    (history.fieldChange[0] as number[])[1] = 0;
    modelSlot(history, "a", 0).reverse = false;
    modelSlot(history, "alt", 0).reverse = true;
    history.modelChange[0] = 5;
  }),
  construct("model created", (history) => {
    modelSlot(history, "a", 1).present = false;
    modelSlot(history, "alt", 1).present = true;
    history.modelChange[1] = 6;
  }),
  construct("model deleted", (history) => {
    modelSlot(history, "a", 1).present = true;
    modelSlot(history, "alt", 1).present = false;
    history.modelChange[1] = 6;
  }),
  construct("enumeration deleted", (history) => {
    (history.a.enums[0] as EnumRecipe).present = true;
    (history.alt.enums[0] as EnumRecipe).present = false;
    history.enumChange[0] = 4;
  }),
];

// ---------------------------------------------------------------------------------------------
// The driver: the real diff, applied with the real `applyOps`, then diffed again.

function driver({ a, b }: Plan, observe: (checkpoint: string, value: unknown) => void) {
  const attempt = (run: () => unknown) => {
    try {
      return { value: run() };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  };
  const ops = attempt(() => diffSchemas(a, b));
  observe("ops", ops);
  if (!("value" in ops)) return;
  const applied = attempt(() => applyOps(a, ops.value as Parameters<typeof applyOps>[1]));
  observe("applied", applied);
  if ("value" in applied) {
    observe(
      "second diff",
      attempt(() => diffSchemas(applied.value as SchemaSnapshot, b)),
    );
  }
  observe(
    "self diff of a",
    attempt(() => diffSchemas(a, a)),
  );
  observe(
    "self diff of b",
    attempt(() => diffSchemas(b, b)),
  );
}

const observed = (observations: ReadonlyArray<Observation>, checkpoint: string) =>
  observations.find((observation) => observation.checkpoint === checkpoint)?.value as
    | { value: unknown }
    | { error: string }
    | undefined;

const pairs = {
  arbitrary: histories,
  states: STATES,
  runs: 100,
  fixedSeeds: [20261206],
  constructed,
};

const AUTHORITY_ADOPTED =
  "Laws adopted by John Long (GitHub login not given), deciding through the developer's delegation, 2026-12-06.";

/** Replaces one checkpoint's recorded value; a calibration's wrong answer. */
const replace = (trace: ReadonlyArray<Observation>, checkpoint: string, value: unknown) =>
  trace.map((observation) =>
    observation.checkpoint === checkpoint ? { checkpoint, value } : observation,
  );

oracleProperty({
  id: "core.diffSchemas.roundTrip",
  owns: ["src/diff.ts#diffSchemas"],
  law: {
    statement:
      "For every pair of valid schemas a and b, applyOps(a, diffSchemas(a, b)) succeeds and equals b, field order included, model and enumeration order aside, with a field's initialValue null counting as no initial value.",
    authority: `TESSERA_PLAN.md, Step 2, diff.ts: "Invariant: applyOps(a, diffSchemas(a, b)) deep-equals b (field order included) for any valid a, b"; packages/core/src/diff.ts JSDoc: model and enumeration order is not significant. Decision by John Long (GitHub login not given), 2026-12-06: a field's initialValue null means no initial value. ${AUTHORITY_ADOPTED}`,
    limits:
      "Schemas of at most four models of four fields and two enumerations, with names from a fixed valid set and initial values from a fixed set of JSON values. What a changeset does to existing entries when a model's kind changes is the backend's, and isn't checked.",
  },
  histories: pairs,
  resolve,
  reached: (plan) => reachedStates(plan),
  model: (plan) => comparable(plan.b),
  driver,
  check: (_plan, observations, expected) => {
    const applied = observed(observations, "applied");
    if (!applied) {
      return violation(
        "ops",
        `diffSchemas threw: ${JSON.stringify(observed(observations, "ops"))}`,
        "round trip",
      );
    }
    if ("error" in applied) {
      return violation("applied", `applyOps rejected the diff: ${applied.error}`, "round trip");
    }
    return (
      differs("applied", "round trip", comparable(applied.value as SchemaSnapshot), expected) ??
      pass
    );
  },
  calibrations: [
    {
      name: "nothing applied",
      law: "round trip",
      history: { constructed: "field renamed" },
      corrupt: (trace, plan) => replace(trace, "applied", { value: plan.a }),
    },
  ],
});

oracleProperty({
  id: "core.diffSchemas.settles",
  owns: ["src/diff.ts#diffSchemas"],
  law: {
    statement:
      "For every pair of valid schemas a and b whose diff applies, diffSchemas(applyOps(a, diffSchemas(a, b)), b) is empty; for every valid schema s, diffSchemas(s, s) is empty.",
    authority: `TESSERA_PLAN.md, ENV-04: the CLI's "plan shows the diff as ops", and Critical files: "The applyOps(a, diffSchemas(a,b)) == b property is what code↔UI sync relies on". ${AUTHORITY_ADOPTED}`,
    limits:
      "Checks that a second plan is empty, not that the first plan is the smallest one; same schema bounds as the round trip.",
  },
  histories: pairs,
  resolve,
  reached: (plan) => reachedStates(plan),
  model: () => ({ second: [], selfA: [], selfB: [] }),
  driver,
  check: (_plan, observations, expected) => {
    const value = (checkpoint: string) => {
      const recorded = observed(observations, checkpoint);
      return recorded && "value" in recorded ? recorded.value : recorded;
    };
    // A diff that fails to apply is the round trip's violation; there is no applied schema
    // to plan against.
    const applied = observed(observations, "applied");
    const second =
      applied && "value" in applied
        ? differs("second diff", "plan settles", value("second diff"), expected.second)
        : undefined;
    return (
      second ??
      differs("self diff of a", "plan settles", value("self diff of a"), expected.selfA) ??
      differs("self diff of b", "plan settles", value("self diff of b"), expected.selfB) ??
      pass
    );
  },
  calibrations: [
    {
      name: "a leftover op",
      law: "plan settles",
      history: { constructed: "field renamed" },
      corrupt: (trace) =>
        replace(trace, "second diff", {
          value: [
            { op: "updateField", modelId: "mdl_0", fieldId: "fld_0_0", patch: { required: true } },
          ],
        }),
    },
  ],
});

oracleProperty({
  id: "core.diffSchemas.deletesOnlyWhatMustGo",
  owns: ["src/diff.ts#diffSchemas"],
  law: {
    statement:
      "For every pair of valid schemas a and b, diffSchemas(a, b) deletes exactly the fields b drops or keeps under the same id with another type, the models b drops, and the enumerations b drops.",
    authority: `packages/core/src/diff.ts JSDoc: "Models, fields and enumerations are matched by id, so an apiId change is a rename, not a delete + add"; diff.test.ts: "renames a field apiId in place instead of replacing the field"; ops.ts: a type change is delete + add. ${AUTHORITY_ADOPTED}`,
    limits:
      "Fields of a dropped model go with the model, not as field deletions. Same schema bounds as the round trip.",
  },
  histories: pairs,
  resolve,
  reached: (plan) => reachedStates(plan),
  model: (plan) => expectedDeletions(plan),
  driver,
  check: (_plan, observations, expected) => {
    const ops = observed(observations, "ops");
    if (!ops || !("value" in ops)) {
      return violation(
        "ops",
        `diffSchemas threw: ${JSON.stringify(ops)}`,
        "deletes only what must go",
      );
    }
    const list = ops.value as {
      op: string;
      modelId?: string;
      fieldId?: string;
      enumerationId?: string;
    }[];
    const deleted: Deletions = {
      fields: list
        .filter((op) => op.op === "deleteField")
        .map((op) => `${op.modelId}.${op.fieldId}`)
        .sort(),
      models: list
        .filter((op) => op.op === "deleteModel")
        .map((op) => String(op.modelId))
        .sort(),
      enumerations: list
        .filter((op) => op.op === "deleteEnumeration")
        .map((op) => String(op.enumerationId))
        .sort(),
    };
    return differs("ops", "deletes only what must go", deleted, expected) ?? pass;
  },
  calibrations: [
    {
      name: "a missing field deletion",
      law: "deletes only what must go",
      history: { constructed: "field deleted" },
      corrupt: (trace) => {
        const ops = observed(trace, "ops");
        if (!ops || !("value" in ops)) return undefined;
        const kept = (ops.value as { op: string }[]).filter((op) => op.op !== "deleteField");
        return replace(trace, "ops", { value: kept });
      },
    },
  ],
});
