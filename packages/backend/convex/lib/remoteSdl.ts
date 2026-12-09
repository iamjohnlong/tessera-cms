import {
  buildClientSchema,
  type DocumentNode,
  GraphQLEnumType,
  GraphQLError,
  GraphQLInterfaceType,
  GraphQLList,
  GraphQLNonNull,
  GraphQLObjectType,
  GraphQLScalarType,
  type GraphQLType,
  type IntrospectionQuery,
  Kind,
  parse,
  type TypeNode,
} from "graphql";

/**
 * The types of a remote source, written in GraphQL SDL (docs/REMOTE-CONTENT.md): object types,
 * enums and scalars that describe the JSON the source returns. Fields take no arguments (the
 * request decides what's fetched) and `!` is accepted but not enforced: remote data is
 * untrusted, so every remote value is nullable in the Content API.
 */

/** A field's type: a named type, or a list of it. */
export interface RemoteTypeRef {
  name: string;
  list: boolean;
}

export type RemoteTypeDef =
  | {
      kind: "object";
      name: string;
      description?: string;
      fields: { name: string; description?: string; type: RemoteTypeRef }[];
    }
  | { kind: "enum"; name: string; values: string[] }
  | { kind: "scalar"; name: string };

/** Scalars every SDL may use; `JSON` (or `Json`) is any value. */
export const BUILTIN_SCALARS: Record<string, true> = {
  ID: true,
  String: true,
  Int: true,
  Float: true,
  Boolean: true,
  JSON: true,
  Json: true,
};

export const TYPE_PREFIX_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;

const UNSUPPORTED: Partial<Record<string, string>> = {
  [Kind.INTERFACE_TYPE_DEFINITION]: "interface",
  [Kind.UNION_TYPE_DEFINITION]: "union",
  [Kind.INPUT_OBJECT_TYPE_DEFINITION]: "input type",
  [Kind.SCHEMA_DEFINITION]: "schema definition",
  [Kind.DIRECTIVE_DEFINITION]: "directive",
};

/** The types an SDL declares, by name, or what's wrong with it. */
export function parseSdl(
  sdl: string,
): { types: Map<string, RemoteTypeDef> } | { problems: string[] } {
  if (sdl.trim() === "") return { types: new Map() };
  let document: DocumentNode;
  try {
    document = parse(sdl);
  } catch (error) {
    const message = error instanceof GraphQLError ? error.message : String(error);
    return { problems: [message] };
  }
  const problems: string[] = [];
  const types = new Map<string, RemoteTypeDef>();
  const declare = (name: string, type: RemoteTypeDef) => {
    if (name.startsWith("__")) problems.push(`"${name}": names starting with __ are reserved`);
    else if (BUILTIN_SCALARS[name]) problems.push(`"${name}" is a built-in scalar`);
    else if (types.has(name)) problems.push(`"${name}" is declared twice`);
    types.set(name, type);
  };
  const refOf = (node: TypeNode, where: string): RemoteTypeRef | undefined => {
    let current = node;
    if (current.kind === Kind.NON_NULL_TYPE) current = current.type;
    if (current.kind === Kind.NAMED_TYPE) return { name: current.name.value, list: false };
    let item = current.type;
    if (item.kind === Kind.NON_NULL_TYPE) item = item.type;
    if (item.kind !== Kind.NAMED_TYPE) {
      problems.push(`${where}: lists of lists aren't supported`);
      return undefined;
    }
    return { name: item.name.value, list: true };
  };
  for (const definition of document.definitions) {
    switch (definition.kind) {
      case Kind.OBJECT_TYPE_DEFINITION: {
        const name = definition.name.value;
        const fields: Extract<RemoteTypeDef, { kind: "object" }>["fields"] = [];
        for (const field of definition.fields ?? []) {
          const where = `${name}.${field.name.value}`;
          if ((field.arguments ?? []).length > 0) {
            problems.push(`${where}: fields can't take arguments; the request decides the data`);
          }
          const type = refOf(field.type, where);
          if (!type) continue;
          fields.push({
            name: field.name.value,
            ...(field.description ? { description: field.description.value } : {}),
            type,
          });
        }
        if (fields.length === 0) problems.push(`${name}: a type needs at least one field`);
        declare(name, {
          kind: "object",
          name,
          ...(definition.description ? { description: definition.description.value } : {}),
          fields,
        });
        break;
      }
      case Kind.ENUM_TYPE_DEFINITION:
        declare(definition.name.value, {
          kind: "enum",
          name: definition.name.value,
          values: (definition.values ?? []).map((value) => value.name.value),
        });
        break;
      case Kind.SCALAR_TYPE_DEFINITION:
        declare(definition.name.value, { kind: "scalar", name: definition.name.value });
        break;
      default:
        problems.push(
          `${UNSUPPORTED[definition.kind] ?? definition.kind} isn't supported: describe the data with object types, enums and scalars`,
        );
    }
  }
  for (const type of types.values()) {
    if (type.kind !== "object") continue;
    for (const field of type.fields) {
      if (!BUILTIN_SCALARS[field.type.name] && !types.has(field.type.name)) {
        problems.push(`${type.name}.${field.name}: unknown type "${field.type.name}"`);
      }
    }
  }
  return problems.length > 0 ? { problems } : { types };
}

/** An object type of the SDL by name, for configs that name one ("returns Product"). */
export function objectTypeNames(types: ReadonlyMap<string, RemoteTypeDef>): string[] {
  return [...types.values()].flatMap((type) => (type.kind === "object" ? [type.name] : []));
}

const printRef = (ref: RemoteTypeRef) => (ref.list ? `[${ref.name}]` : ref.name);

/** SDL text of `types`, in their order. */
export function printSdl(types: Iterable<RemoteTypeDef>): string {
  const blocks: string[] = [];
  for (const type of types) {
    if (type.kind === "scalar") blocks.push(`scalar ${type.name}`);
    else if (type.kind === "enum") {
      blocks.push(`enum ${type.name} {\n${type.values.map((value) => `  ${value}`).join("\n")}\n}`);
    } else {
      const lines = type.fields.map((field) => `  ${field.name}: ${printRef(field.type)}`);
      blocks.push(`type ${type.name} {\n${lines.join("\n")}\n}`);
    }
  }
  return `${blocks.join("\n\n")}\n`;
}

/**
 * SDL for the types of a GraphQL source's introspection: `roots` and the types they reach
 * within `depth` steps. Interfaces become object types; fields of unions, of types past the
 * depth, and field arguments are left out (a remote request names its own arguments).
 */
export function introspectionToSdl(
  introspection: IntrospectionQuery,
  roots: readonly string[],
  depth = 2,
): { sdl: string; missing: string[] } {
  const schema = buildClientSchema(introspection);
  const missing = roots.filter((name) => !schema.getType(name));
  const named = (type: GraphQLType): { inner: GraphQLType; list: boolean } => {
    let inner = type;
    let list = false;
    while (inner instanceof GraphQLNonNull || inner instanceof GraphQLList) {
      if (inner instanceof GraphQLList) list = true;
      inner = inner.ofType;
    }
    return { inner, list };
  };
  const levels = new Map<string, number>();
  let frontier = roots.filter((name) => schema.getType(name));
  for (const name of frontier) levels.set(name, 0);
  for (let level = 1; level <= depth; level++) {
    const next: string[] = [];
    for (const name of frontier) {
      const type = schema.getType(name);
      if (!(type instanceof GraphQLObjectType || type instanceof GraphQLInterfaceType)) continue;
      for (const field of Object.values(type.getFields())) {
        const { inner } = named(field.type);
        if (
          (inner instanceof GraphQLObjectType || inner instanceof GraphQLInterfaceType) &&
          !levels.has(inner.name)
        ) {
          levels.set(inner.name, level);
          next.push(inner.name);
        }
      }
    }
    frontier = next;
  }
  const defs = new Map<string, RemoteTypeDef>();
  const include = (type: GraphQLType): RemoteTypeRef | undefined => {
    const { inner, list } = named(type);
    if (inner instanceof GraphQLScalarType) {
      if (!BUILTIN_SCALARS[inner.name] && !defs.has(inner.name)) {
        defs.set(inner.name, { kind: "scalar", name: inner.name });
      }
      return { name: inner.name, list };
    }
    if (inner instanceof GraphQLEnumType) {
      if (!defs.has(inner.name)) {
        defs.set(inner.name, {
          kind: "enum",
          name: inner.name,
          values: inner.getValues().map((value) => value.name),
        });
      }
      return { name: inner.name, list };
    }
    if (
      (inner instanceof GraphQLObjectType || inner instanceof GraphQLInterfaceType) &&
      levels.has(inner.name)
    ) {
      return { name: inner.name, list };
    }
    return undefined;
  };
  const objects: RemoteTypeDef[] = [];
  for (const name of levels.keys()) {
    const type = schema.getType(name);
    if (!(type instanceof GraphQLObjectType || type instanceof GraphQLInterfaceType)) continue;
    const fields = Object.values(type.getFields()).flatMap((field) => {
      const ref = include(field.type);
      return ref ? [{ name: field.name, type: ref }] : [];
    });
    if (fields.length > 0) objects.push({ kind: "object", name, fields });
  }
  return { sdl: printSdl([...objects, ...defs.values()]), missing };
}
