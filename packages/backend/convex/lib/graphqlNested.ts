import {
  type ApiData,
  type ComponentValue,
  type FieldDef,
  inversePairsOf,
  isComponentValue,
  type ModelDef,
  mergeLocalized,
  type SchemaSnapshot,
  toApi,
} from "@tessera-cms/core";
import { ConvexError } from "convex/values";
import {
  GraphQLBoolean,
  type GraphQLEnumType,
  GraphQLError,
  GraphQLID,
  type GraphQLInputFieldConfigMap,
  GraphQLInputObjectType,
  type GraphQLInputType,
  GraphQLList,
  GraphQLNonNull,
  type GraphQLNullableInputType,
  type GraphQLScalarType,
  GraphQLString,
} from "graphql";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { actorGuard } from "./contentRules";
import { getDocument, NEUTRAL_LOCALE } from "./entryStore";
import { createEntry, DRAFT, removeEntry, updateDraft } from "./entryWrites";
import { fail } from "./errors";
import { inverseOwners } from "./inverseRefs";

/**
 * Nested operations of the GraphQL Content API's mutations (API-04), in Hygraph's input shapes:
 * a reference field takes `create`, `connect`, `update`, `upsert`, `disconnect` and `delete`
 * (lists also `set`, and a `position` for each `connect`); a component field takes `create`,
 * `update`, `upsert` and `delete` of its items, by item id. A field that allows several models
 * or components names one per value (`{ Author: { … } }`). An inverse field of a two-way
 * reference takes the same operations: they save the owning entries (lib/inverseWrites.ts).
 *
 * Related entries are created, changed and deleted through lib/entryWrites.ts, as the caller and
 * in the mutation's locale: they're validated, checked against content rules, freezes and
 * workflows, audited, and reach the webhooks and the change feed like any write. A mutation
 * request is one transaction (convex/graphql.ts): when any part fails, none of it is saved.
 */

/** At most this many related entries one mutation creates, changes or deletes. */
export const MAX_NESTED_WRITES = 50;
/** At most this many related entries one mutation names by `where` (connect, set, disconnect…). */
export const MAX_NESTED_LOOKUPS = 500;

/** A ConvexError from a write, as a GraphQL error with its code and details. */
export function graphQLErrorOf(error: unknown): GraphQLError {
  if (error instanceof ConvexError) {
    const data: unknown = error.data;
    if (typeof data === "object" && data !== null && "code" in data && "message" in data) {
      return new GraphQLError(String(data.message), {
        extensions: {
          code: String(data.code),
          ...("details" in data && data.details !== undefined ? { details: data.details } : {}),
        },
      });
    }
  }
  return error instanceof GraphQLError ? error : new GraphQLError(String(error));
}

/** A failure at `at`, a place in the input (`authors.connect[1]`), named in `extensions.at`. */
const inputError = (code: "BAD_REQUEST" | "NOT_FOUND", at: string, message: string) =>
  new GraphQLError(`${at}: ${message}`, { extensions: { code, at } });

// ---------------------------------------------------------------------------------------------
// Input types

export interface NestedInputDeps {
  snapshot: SchemaSnapshot;
  enumTypes: ReadonlyMap<string, GraphQLEnumType>;
  scalars: Partial<Record<FieldDef["type"], GraphQLScalarType>>;
  jsonScalar: GraphQLScalarType;
  /** `<Model>WhereUniqueInput` of a model with entries. */
  uniqueInput: (modelId: string) => GraphQLInputObjectType | undefined;
}

/** The `data` inputs of a model's mutations. */
export interface MutationInputs {
  /** `<Model>CreateInput`: values of a new entry, relations as nested operations. */
  create: (model: ModelDef) => GraphQLInputObjectType;
  /** `<Model>UpdateInput`: values to change, relations as nested operations. */
  update: (model: ModelDef) => GraphQLInputObjectType;
  /** `<Model>UpsertInput`: `{ create, update }`. */
  upsert: (model: ModelDef) => GraphQLInputObjectType;
  /**
   * `<Model>UpdateManyInput`: the values a batch can set, without references and components;
   * undefined when the model has no other field.
   */
  updateMany: (model: ModelDef) => GraphQLInputObjectType | undefined;
}

/** The input types of one target (a model, a component, or a union of either), by role. */
interface Slot {
  create: GraphQLInputObjectType;
  update: GraphQLInputObjectType;
  where: GraphQLInputObjectType;
  /** `{ create, update }`: a model's or component's own, not a union's. */
  upsert?: GraphQLInputObjectType;
  /** References in lists: `{ where, position }`. */
  connect?: GraphQLInputObjectType;
  /** Component items in lists: `{ data, position }`. */
  createWithPosition?: GraphQLInputObjectType;
  updateNested: GraphQLInputObjectType;
  upsertNested: GraphQLInputObjectType;
}

const SLOT_SUFFIXES: Record<keyof Slot, string> = {
  create: "CreateInput",
  update: "UpdateInput",
  where: "WhereUniqueInput",
  upsert: "UpsertInput",
  connect: "ConnectInput",
  createWithPosition: "CreateWithPositionInput",
  updateNested: "UpdateWithNestedWhereUniqueInput",
  upsertNested: "UpsertWithNestedWhereUniqueInput",
};

export function buildMutationInputs(deps: NestedInputDeps): MutationInputs {
  const { snapshot } = deps;
  const types = new Map<string, GraphQLInputObjectType>();
  /** The input type `name`, made once; fields are a thunk, so types can refer to each other. */
  const input = (name: string, description: string, fields: () => GraphQLInputFieldConfigMap) => {
    let type = types.get(name);
    if (!type) {
      type = new GraphQLInputObjectType({ name, description, fields });
      types.set(name, type);
    }
    return type;
  };
  const required = (type: GraphQLNullableInputType) => new GraphQLNonNull(type);
  const listOf = (type: GraphQLNullableInputType) => new GraphQLList(new GraphQLNonNull(type));

  const Position = new GraphQLInputObjectType({
    name: "ConnectPositionInput",
    description:
      "Where in the list: before or after the item with this id, or at the start or the end (the default). Give one.",
    fields: {
      before: { type: GraphQLID },
      after: { type: GraphQLID },
      start: { type: GraphQLBoolean },
      end: { type: GraphQLBoolean },
    },
  });

  /** A field's own value: ids for assets, JSON for structured values, the enum for enums. */
  const valueInput = (field: FieldDef): GraphQLInputType => {
    let base: GraphQLNullableInputType;
    if (field.type === "enum") {
      base = deps.enumTypes.get(field.config?.enumerationId ?? "") ?? GraphQLString;
    } else if (field.type === "asset") {
      base = GraphQLID;
    } else if (field.type === "taxonomy") {
      // A term's apiId or id; the write path turns apiIds into ids (lib/taxonomies.ts).
      base = GraphQLString;
    } else {
      base = deps.scalars[field.type] ?? deps.jsonScalar;
    }
    return field.list ? listOf(base) : base;
  };

  const dataFields = (model: ModelDef, mode: "create" | "update") => () => {
    const fields: GraphQLInputFieldConfigMap = {};
    if (mode === "create" && model.kind === "component") {
      fields.id = { type: GraphQLID, description: "The item's id (`cmp_…`); made when left out." };
    }
    for (const field of model.fields) {
      // Remote fields are fetched, never written (docs/REMOTE-CONTENT.md).
      if (field.type === "remote") continue;
      const type = fieldInput(model, field, mode);
      if (type) {
        fields[field.apiId] = {
          type,
          ...(field.description ? { description: field.description } : {}),
        };
      }
    }
    return fields;
  };

  const slots = new Map<string, Slot>();
  /** The inputs of one model or component; undefined for a model without a unique input. */
  const modelSlot = (model: ModelDef): Slot | undefined => {
    const cached = slots.get(model.id);
    if (cached) return cached;
    const name = model.apiId;
    const component = model.kind === "component";
    const where = component
      ? input(`${name}WhereUniqueInput`, `Names one ${name} item by its id.`, () => ({
          id: { type: required(GraphQLID) },
        }))
      : deps.uniqueInput(model.id);
    if (!where) return undefined;
    const create = input(
      `${name}CreateInput`,
      `Values of a new ${name}.`,
      dataFields(model, "create"),
    );
    const update = input(
      `${name}UpdateInput`,
      `Values of ${name} to change. Fields left out keep their value; null clears one.`,
      dataFields(model, "update"),
    );
    const upsert = input(`${name}UpsertInput`, `Creates a ${name}, or changes it.`, () => ({
      create: { type: required(create) },
      update: { type: required(update) },
    }));
    const slot: Slot = {
      create,
      update,
      where,
      upsert,
      updateNested: input(
        `${name}UpdateWithNestedWhereUniqueInput`,
        `Changes the ${name} \`where\` names.`,
        () => ({ where: { type: required(where) }, data: { type: required(update) } }),
      ),
      upsertNested: input(
        `${name}UpsertWithNestedWhereUniqueInput`,
        `Changes the ${name} \`where\` names, or creates it when there's none.`,
        () => ({ where: { type: required(where) }, data: { type: required(upsert) } }),
      ),
      ...(component
        ? {
            createWithPosition: input(
              `${name}CreateWithPositionInput`,
              `A new ${name} item and where it goes.`,
              () => ({ data: { type: required(create) }, position: { type: Position } }),
            ),
          }
        : {
            connect: input(`${name}ConnectInput`, `Connects a ${name} at a position.`, () => ({
              where: { type: required(where) },
              position: { type: Position },
            })),
          }),
    };
    slots.set(model.id, slot);
    return slot;
  };

  /** A union's slot: each of its types names one member per value, `{ Author: { … } }`. */
  const unionSlot = (prefix: string, members: readonly (readonly [string, Slot])[]): Slot => {
    const wrap = (role: keyof Slot) =>
      input(
        `${prefix}${SLOT_SUFFIXES[role]}`,
        `Names one of ${members.map(([apiId]) => apiId).join(", ")}, with its value.`,
        () => {
          const fields: GraphQLInputFieldConfigMap = {};
          for (const [apiId, slot] of members) {
            const type = slot[role];
            if (type) fields[apiId] = { type };
          }
          return fields;
        },
      );
    // The members are all models (references) or all components.
    const references = members.some(([, slot]) => slot.connect);
    return {
      create: wrap("create"),
      update: wrap("update"),
      where: wrap("where"),
      updateNested: wrap("updateNested"),
      upsertNested: wrap("upsertNested"),
      ...(references
        ? { connect: wrap("connect") }
        : { createWithPosition: wrap("createWithPosition") }),
    };
  };

  /** A field's input; for a reference or component, its nested operations (if it allows any). */
  const fieldInput = (
    owner: ModelDef,
    field: FieldDef,
    mode: "create" | "update",
  ): GraphQLInputType | undefined => {
    if (field.type !== "reference" && field.type !== "component") return valueInput(field);
    const component = field.type === "component";
    const members = targetsOf(snapshot, field).flatMap((model) => {
      const slot = modelSlot(model);
      return slot ? [[model.apiId, slot] as const] : [];
    });
    const [only] = members;
    if (!only) return undefined;
    // Named like the field's union type when it allows several (lib/graphqlSchema.ts targetType).
    const prefix =
      members.length === 1
        ? only[0]
        : `${owner.apiId}${field.apiId.charAt(0).toUpperCase()}${field.apiId.slice(1)}Union`;
    const slot = members.length === 1 ? only[1] : unionSlot(prefix, members);
    const name = `${prefix}${mode === "create" ? "Create" : "Update"}${field.list ? "Many" : "One"}InlineInput`;
    if (mode === "create") {
      return input(name, `The ${component ? "items" : "entries"} of a new value.`, () => ({
        create: { type: field.list ? listOf(slot.create) : slot.create },
        ...(component ? {} : { connect: { type: field.list ? listOf(slot.where) : slot.where } }),
      }));
    }
    if (!field.list) {
      return input(name, "Give one operation.", () => ({
        create: { type: slot.create, description: "Replaces the value with a new one." },
        update: { type: slot.updateNested, description: "Changes the current one." },
        upsert: {
          type: slot.upsertNested,
          description: component
            ? "Changes the current item when `where` names it, or replaces it with a new one."
            : "Changes the entry `where` names and references it, or creates one when there's none.",
        },
        ...(component
          ? {}
          : {
              connect: { type: slot.where, description: "References this entry instead." },
              disconnect: { type: GraphQLBoolean, description: "Clears the reference." },
            }),
        delete: {
          type: GraphQLBoolean,
          description: component
            ? "Clears the value."
            : "Deletes the referenced entry (it moves to the trash) and clears the reference.",
        },
      }));
    }
    const fields: GraphQLInputFieldConfigMap = component
      ? {
          delete: { type: listOf(slot.where), description: "Removes these items." },
          update: { type: listOf(slot.updateNested), description: "Changes items in the list." },
          upsert: {
            type: listOf(slot.upsertNested),
            description: "Changes items in the list, or adds them at the end with that id.",
          },
          create: {
            type: listOf(slot.createWithPosition ?? slot.create),
            description: "Adds items, at the end unless a position is given.",
          },
        }
      : {
          set: { type: listOf(slot.where), description: "Replaces the list." },
          disconnect: { type: listOf(slot.where), description: "Takes these out of the list." },
          delete: {
            type: listOf(slot.where),
            description: "Takes these out of the list and deletes them (they move to the trash).",
          },
          update: { type: listOf(slot.updateNested), description: "Changes entries in the list." },
          upsert: {
            type: listOf(slot.upsertNested),
            description: "Changes entries, adding them to the list; creates the ones not found.",
          },
          create: { type: listOf(slot.create), description: "Creates entries, at the end." },
          connect: {
            type: listOf(slot.connect ?? slot.where),
            description:
              "Adds entries, at the end unless a position is given; moves ones already in the list.",
          },
        };
    return input(
      name,
      component
        ? "Applied in this order: delete, update, upsert, create."
        : "Applied in this order: set, disconnect, delete, update, upsert, create, connect.",
      () => fields,
    );
  };

  const slotOf = (model: ModelDef) => {
    const slot = modelSlot(model);
    if (!slot?.upsert) throw new Error(`${model.apiId} has no unique input`);
    return { ...slot, upsert: slot.upsert };
  };
  return {
    create: (model) => slotOf(model).create,
    update: (model) => slotOf(model).update,
    upsert: (model) => slotOf(model).upsert,
    updateMany: (model) => {
      const fields: GraphQLInputFieldConfigMap = {};
      for (const field of model.fields) {
        if (field.type === "remote" || field.type === "reference" || field.type === "component")
          continue;
        fields[field.apiId] = { type: valueInput(field) };
      }
      return Object.keys(fields).length === 0
        ? undefined
        : input(
            `${model.apiId}UpdateManyInput`,
            `Values to set on many ${model.apiId} entries; references and components change one entry at a time.`,
            () => fields,
          );
    },
  };
}

/** The models (for a reference) or components a field allows, in its order. */
function targetsOf(snapshot: SchemaSnapshot, field: FieldDef): ModelDef[] {
  const component = field.type === "component";
  const ids = component ? field.config?.allowedComponentIds : field.config?.allowedModelIds;
  return (ids ?? []).flatMap((id) => {
    const model = snapshot.models.find((candidate) => candidate.id === id);
    return model && (model.kind === "component") === component ? [model] : [];
  });
}

// ---------------------------------------------------------------------------------------------
// Running them. GraphQL has coerced the inputs to the types above, so their shapes are known.

/** An input object as GraphQL coerced it: fields by name. */
type InputObject = Record<string, unknown>;
/** `{ where, data }` of an update. */
interface NestedUpdate {
  where: InputObject;
  data: InputObject;
}
/** `{ where, data: { create, update } }` of an upsert. */
interface NestedUpsert {
  where: InputObject;
  data: { create: InputObject; update: InputObject };
}
/** `{ where | data, position }` of a list's connect (references) or create (components). */
interface Positioned {
  where: InputObject;
  data: InputObject;
  position?: Position | null;
}
interface Position {
  before?: string | null;
  after?: string | null;
  start?: boolean | null;
  end?: boolean | null;
}

/** Returned for a field whose value the operations leave as it is. */
const UNCHANGED = Symbol("unchanged");

export interface NestedContext {
  ctx: MutationCtx;
  environment: Doc<"environments">;
  snapshot: SchemaSnapshot;
  actorId: string;
  /** The mutation's locale: related entries are created and changed in it too. */
  locale: string;
  /** Fails unless the caller may make this kind of change. */
  allow: (permission: "content:create" | "content:update" | "content:delete") => void;
  /** The entry of `model` that `where` names in the draft; fails with NOT_FOUND. */
  findOne: (model: ModelDef, where: InputObject) => Promise<Doc<"entries">>;
}

/**
 * One mutation's nested operations. `data` turns a `data` input into the values to write,
 * creating and changing related entries on the way; `finish` deletes the entries it asked to
 * delete, once the entry itself is written.
 */
export class NestedWrites {
  readonly #c: NestedContext;
  #writes = 0;
  #lookups = 0;
  readonly #deletes = new Map<Id<"entries">, Doc<"entries">>();
  #access: ReturnType<typeof actorGuard> | undefined;

  constructor(context: NestedContext) {
    this.#c = context;
  }

  /**
   * The values to write for `input` (by apiId) of `model`. `current` gives what the entry or
   * item holds now; it's null for a new one. Fields whose operations don't change them (only
   * changing the referenced entry, say) are left out.
   */
  async data(
    model: ModelDef,
    input: InputObject,
    current: (() => Promise<ApiData>) | null,
    at = "",
  ): Promise<ApiData> {
    const data: ApiData = {};
    let now: ApiData | undefined;
    for (const [apiId, value] of Object.entries(input)) {
      const field = model.fields.find((candidate) => candidate.apiId === apiId);
      if (value === null || (field?.type !== "reference" && field?.type !== "component")) {
        data[apiId] = value;
        continue;
      }
      await this.#assertFieldWritable(model, field);
      now ??= current ? await current() : {};
      const here = at ? `${at}.${apiId}` : apiId;
      const ops = value as InputObject;
      const next =
        field.type === "reference"
          ? await this.#reference(field, ops, now[apiId], current !== null, here)
          : await this.#component(field, ops, now[apiId], current !== null, here);
      if (next !== UNCHANGED) data[apiId] = next;
    }
    return data;
  }

  /** What `entry` (of `model`) holds in the mutation locale's draft, without fallbacks. */
  async view(entry: Doc<"entries">, model: ModelDef): Promise<ApiData> {
    const { ctx, snapshot, locale } = this.#c;
    const neutral = await getDocument(ctx, entry._id, DRAFT, NEUTRAL_LOCALE);
    const own = await getDocument(ctx, entry._id, DRAFT, locale);
    const layers = own ? [{ locale, data: own.data }] : [];
    const data = toApi(
      model,
      snapshot,
      mergeLocalized(model, snapshot, neutral?.data ?? {}, layers),
    );
    // Two-way references: inverse fields hold the entries pointing at this one, so their
    // operations start from those; what they leave is saved through the owning entries
    // (lib/inverseWrites.ts).
    for (const pair of inversePairsOf(snapshot, model)) {
      const { ids } = await inverseOwners(ctx, { entryId: entry._id, stage: DRAFT, pair });
      data[pair.inverse.apiId] = pair.inverse.list ? ids : (ids[0] ?? null);
    }
    return data;
  }

  /** Deletes the entries the operations asked to delete (they move to the trash). */
  async finish(): Promise<void> {
    const { ctx, environment, actorId } = this.#c;
    for (const [id, entry] of this.#deletes) {
      await this.#guard(`delete ${id}`, () =>
        removeEntry(ctx, { entry, environment, userId: actorId }),
      );
    }
    this.#deletes.clear();
  }

  // References -------------------------------------------------------------------------------

  async #reference(
    field: FieldDef,
    input: InputObject,
    current: unknown,
    updating: boolean,
    at: string,
  ): Promise<unknown> {
    const members = this.#members(field);
    if (!field.list) {
      const [op, value] = this.#one(input, at);
      const here = `${at}.${op}`;
      if (op === "disconnect") return null;
      if (op === "delete") {
        const id =
          typeof current === "string" ? this.#c.ctx.db.normalizeId("entries", current) : null;
        const entry = id ? await this.#c.ctx.db.get(id) : null;
        if (entry) this.#delete(entry, here);
        return null;
      }
      const [model, inner] = this.#member(members, value, here);
      if (op === "create") return await this.#create(model, inner, here);
      if (op === "connect") return (await this.#find(model, inner, here))._id;
      if (op === "update") {
        const { where, data } = inner as unknown as NestedUpdate;
        const entry = await this.#find(model, where, here);
        if (entry._id !== current) {
          throw inputError("BAD_REQUEST", here, `${field.apiId} doesn't reference that entry`);
        }
        await this.#update(model, entry, data, here);
        return UNCHANGED;
      }
      const { where, data } = inner as unknown as NestedUpsert;
      const found = await this.#tryFind(model, where, here);
      if (!found) return await this.#create(model, data.create, `${here}.create`);
      await this.#update(model, found, data.update, `${here}.update`);
      return found._id === current ? UNCHANGED : found._id;
    }

    const before =
      updating && Array.isArray(current)
        ? current.filter((id): id is string => typeof id === "string")
        : [];
    let ids = [...before];
    const listed = (id: string, here: string) => {
      if (!ids.includes(id)) {
        throw inputError("BAD_REQUEST", here, `${field.apiId} doesn't reference ${id}`);
      }
    };
    const each = (key: string) => eachOf(input, key, at);
    if (Array.isArray(input.set)) {
      ids = [];
      for (const [value, here] of each("set")) {
        const [model, where] = this.#member(members, value, here);
        ids.push((await this.#find(model, where, here))._id);
      }
    }
    for (const [value, here] of each("disconnect")) {
      const [model, where] = this.#member(members, value, here);
      const { _id } = await this.#find(model, where, here);
      listed(_id, here);
      ids = ids.filter((id) => id !== _id);
    }
    for (const [value, here] of each("delete")) {
      const [model, where] = this.#member(members, value, here);
      const entry = await this.#find(model, where, here);
      listed(entry._id, here);
      ids = ids.filter((id) => id !== entry._id);
      this.#delete(entry, here);
    }
    for (const [value, here] of each("update")) {
      const [model, inner] = this.#member(members, value, here);
      const { where, data } = inner as unknown as NestedUpdate;
      const entry = await this.#find(model, where, here);
      listed(entry._id, here);
      await this.#update(model, entry, data, here);
    }
    for (const [value, here] of each("upsert")) {
      const [model, inner] = this.#member(members, value, here);
      const { where, data } = inner as unknown as NestedUpsert;
      const found = await this.#tryFind(model, where, here);
      if (found) {
        await this.#update(model, found, data.update, `${here}.update`);
        if (!ids.includes(found._id)) ids.push(found._id);
      } else {
        ids.push(await this.#create(model, data.create, `${here}.create`));
      }
    }
    for (const [value, here] of each("create")) {
      const [model, data] = this.#member(members, value, here);
      ids.push(await this.#create(model, data, here));
    }
    for (const [value, here] of each("connect")) {
      const [model, inner] = this.#member(members, value, here);
      // Creating, `connect` lists `where`s; updating, `{ where, position }`.
      const { where, position } = updating
        ? (inner as unknown as Positioned)
        : { where: inner, position: null };
      const { _id } = await this.#find(model, where, here);
      ids = ids.filter((id) => id !== _id);
      insertAt(ids, _id, position, (id) => id, here);
    }
    const same = ids.length === before.length && ids.every((id, index) => id === before[index]);
    return updating && same ? UNCHANGED : ids;
  }

  // Components -------------------------------------------------------------------------------

  async #component(
    field: FieldDef,
    input: InputObject,
    current: unknown,
    updating: boolean,
    at: string,
  ): Promise<unknown> {
    const members = this.#members(field);
    if (!field.list) {
      const [op, value] = this.#one(input, at);
      const here = `${at}.${op}`;
      if (op === "delete") return null;
      const [component, inner] = this.#member(members, value, here);
      if (op === "create") return await this.#newItem(component, inner, here);
      const { where } = inner as unknown as NestedUpdate;
      const item = isComponentValue(current) && current.id === where.id ? current : null;
      if (op === "update") {
        if (!item) {
          throw inputError("NOT_FOUND", here, `${field.apiId} has no item ${String(where.id)}`);
        }
        const { data } = inner as unknown as NestedUpdate;
        return await this.#editItem(component, item, data, here);
      }
      const { data } = inner as unknown as NestedUpsert;
      return item
        ? await this.#editItem(component, item, data.update, `${here}.update`)
        : await this.#newItem(component, { ...data.create, id: where.id }, `${here}.create`);
    }

    const items = updating && Array.isArray(current) ? current.filter(isComponentValue) : [];
    const each = (key: string) => eachOf(input, key, at);
    const indexOf = (where: InputObject, here: string) => {
      const index = items.findIndex((item) => item.id === where.id);
      if (index < 0) {
        throw inputError("NOT_FOUND", here, `${field.apiId} has no item ${String(where.id)}`);
      }
      return index;
    };
    for (const [value, here] of each("delete")) {
      const [, where] = this.#member(members, value, here);
      items.splice(indexOf(where, here), 1);
    }
    for (const [value, here] of each("update")) {
      const [component, inner] = this.#member(members, value, here);
      const { where, data } = inner as unknown as NestedUpdate;
      const index = indexOf(where, here);
      items[index] = await this.#editItem(component, items[index] as ComponentValue, data, here);
    }
    for (const [value, here] of each("upsert")) {
      const [component, inner] = this.#member(members, value, here);
      const { where, data } = inner as unknown as NestedUpsert;
      const index = items.findIndex((item) => item.id === where.id);
      const item = items[index];
      if (item) {
        items[index] = await this.#editItem(component, item, data.update, `${here}.update`);
      } else {
        items.push(
          await this.#newItem(component, { ...data.create, id: where.id }, `${here}.create`),
        );
      }
    }
    for (const [value, here] of each("create")) {
      const [component, inner] = this.#member(members, value, here);
      // Creating, `create` lists values; updating, `{ data, position }`.
      const { data, position } = updating
        ? (inner as unknown as Positioned)
        : { data: inner, position: null };
      const item = await this.#newItem(component, data, here);
      insertAt(items, item, position, (candidate) => candidate.id, here);
    }
    return items;
  }

  /** A new item of `component` from its create input (`id` optional). */
  async #newItem(component: ModelDef, input: InputObject, at: string): Promise<ComponentValue> {
    const { id, ...fields } = input;
    return {
      ...(typeof id === "string" ? { id } : {}),
      component: component.apiId,
      data: await this.data(component, fields, null, at),
    };
  }

  /** `item` with `input` merged into its values; it must be a `component`. */
  async #editItem(
    component: ModelDef,
    item: ComponentValue,
    input: InputObject,
    at: string,
  ): Promise<ComponentValue> {
    if (item.component !== component.apiId) {
      throw inputError(
        "BAD_REQUEST",
        at,
        `item ${String(item.id)} is a ${item.component}, not a ${component.apiId}`,
      );
    }
    const changes = await this.data(component, input, async () => item.data, at);
    return { ...item, data: { ...item.data, ...changes } };
  }

  // Related entries --------------------------------------------------------------------------

  async #create(model: ModelDef, input: InputObject, at: string): Promise<Id<"entries">> {
    this.#count("write", at);
    this.#c.allow("content:create");
    const data = await this.data(model, input, null, at);
    const { ctx, environment, actorId, locale } = this.#c;
    return await this.#guard(at, () =>
      createEntry(ctx, { environment, userId: actorId, modelApiId: model.apiId, locale, data }),
    );
  }

  async #update(
    model: ModelDef,
    entry: Doc<"entries">,
    input: InputObject,
    at: string,
  ): Promise<void> {
    this.#count("write", at);
    this.#c.allow("content:update");
    const data = await this.data(model, input, () => this.view(entry, model), at);
    const { ctx, environment, actorId, locale } = this.#c;
    await this.#guard(at, () =>
      updateDraft(ctx, { entry, environment, userId: actorId, locale, data }),
    );
  }

  #delete(entry: Doc<"entries">, at: string): void {
    if (this.#deletes.has(entry._id)) return;
    this.#count("write", at);
    this.#c.allow("content:delete");
    this.#deletes.set(entry._id, entry);
  }

  async #find(model: ModelDef, where: InputObject, at: string): Promise<Doc<"entries">> {
    this.#count("lookup", at);
    return await this.#guard(at, () => this.#c.findOne(model, where));
  }

  /** The entry `where` names, or null when there's none. */
  async #tryFind(model: ModelDef, where: InputObject, at: string) {
    try {
      return await this.#find(model, where, at);
    } catch (error) {
      if (error instanceof GraphQLError && error.extensions.code === "NOT_FOUND") return null;
      throw error;
    }
  }

  // Shapes and limits ------------------------------------------------------------------------

  #count(kind: "write" | "lookup", at: string): void {
    const over =
      kind === "write" ? ++this.#writes > MAX_NESTED_WRITES : ++this.#lookups > MAX_NESTED_LOOKUPS;
    if (!over) return;
    throw new GraphQLError(
      kind === "write"
        ? `${at}: a mutation can create, change or delete at most ${MAX_NESTED_WRITES} related entries`
        : `${at}: a mutation can name at most ${MAX_NESTED_LOOKUPS} related entries`,
      { extensions: { code: "QUERY_TOO_BROAD", at } },
    );
  }

  /**
   * Nested operations on a field the caller's role hides or makes read-only are refused before
   * any lookup, with the error a direct write to it gets (lib/contentRules.ts): otherwise their
   * "doesn't reference that entry" errors would tell what a hidden reference points to. Inverse
   * fields of two-way references are reference fields too, so they're covered.
   */
  async #assertFieldWritable(model: ModelDef, field: FieldDef): Promise<void> {
    const { ctx, environment, actorId, snapshot } = this.#c;
    this.#access ??= actorGuard(ctx, environment, actorId, snapshot);
    const guard = await this.#access;
    if (!guard.restricted) return;
    const level = guard.fields(model.id)[field.apiId];
    if (!level) return;
    fail(
      "FORBIDDEN",
      `Your role can't change ${field.displayName}: it's ${level === "hidden" ? "hidden" : "read-only"} for you`,
      { field: field.apiId, access: level },
    );
  }

  /** Runs a write or lookup, naming where in the input a failure happened (`extensions.at`). */
  async #guard<T>(at: string, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      const graphQLError = graphQLErrorOf(error);
      if (graphQLError.extensions.at !== undefined) throw graphQLError;
      throw new GraphQLError(`${at}: ${graphQLError.message}`, {
        extensions: { ...graphQLError.extensions, at },
      });
    }
  }

  /** The one operation a single reference or component takes. */
  #one(input: InputObject, at: string): [string, unknown] {
    const ops = Object.entries(input).filter(
      ([, value]) => value !== null && value !== undefined && value !== false,
    );
    const [op] = ops;
    if (!op || ops.length > 1) throw inputError("BAD_REQUEST", at, "give exactly one operation");
    return op;
  }

  /** The models or components a field allows, by apiId. */
  #members(field: FieldDef): ReadonlyMap<string, ModelDef> {
    return new Map(targetsOf(this.#c.snapshot, field).map((model) => [model.apiId, model]));
  }

  /** The model a value is for, and its input: a union's value names its member. */
  #member(
    members: ReadonlyMap<string, ModelDef>,
    value: unknown,
    at: string,
  ): [ModelDef, InputObject] {
    const input = value as InputObject;
    const [only, ...others] = members.values();
    if (only && others.length === 0) return [only, input];
    const named = Object.entries(input).filter(
      ([, inner]) => inner !== null && inner !== undefined,
    );
    const [first] = named;
    const model = first && named.length === 1 ? members.get(first[0]) : undefined;
    if (!first || !model) {
      const names = [...members.keys()].join(", ");
      throw inputError("BAD_REQUEST", at, `name exactly one of ${names}`);
    }
    return [model, first[1] as InputObject];
  }
}

/** The values of a list operation, each with where it is in the input (`blocks.create[2]`). */
function eachOf(input: InputObject, key: string, at: string): (readonly [unknown, string])[] {
  const values = input[key];
  return Array.isArray(values)
    ? values.map((value, index) => [value, `${at}.${key}[${index}]`] as const)
    : [];
}

/** Puts `item` into `list` at `position`: before or after an id, at the start, or at the end. */
function insertAt<T>(
  list: T[],
  item: T,
  position: Position | null | undefined,
  idOf: (item: T) => string | undefined,
  at: string,
): void {
  const given = Object.entries(position ?? {}).filter(
    ([, value]) => value !== null && value !== undefined && value !== false,
  );
  const [choice] = given;
  if (given.length > 1) {
    throw inputError("BAD_REQUEST", `${at}.position`, "give one of before, after, start, end");
  }
  if (!choice || choice[0] === "end") {
    list.push(item);
    return;
  }
  if (choice[0] === "start") {
    list.unshift(item);
    return;
  }
  const index = list.findIndex((candidate) => idOf(candidate) === choice[1]);
  if (index < 0) {
    throw inputError("BAD_REQUEST", `${at}.position`, `${String(choice[1])} isn't in the list`);
  }
  list.splice(choice[0] === "before" ? index : index + 1, 0, item);
}
