import {
  type DefinitionNode,
  type DocumentNode,
  type FieldNode,
  type FragmentDefinitionNode,
  GraphQLError,
  type GraphQLInputType,
  type GraphQLNamedType,
  type GraphQLObjectType,
  type GraphQLOutputType,
  type GraphQLSchema,
  getLocation,
  isAbstractType,
  isEnumType,
  isInputObjectType,
  isInputType,
  isListType,
  isNonNullType,
  isObjectType,
  isRequiredInputField,
  isScalarType,
  Kind,
  LoneAnonymousOperationRule,
  NoUnusedFragmentsRule,
  type OperationDefinitionNode,
  parse,
  type SelectionSetNode,
  Source,
  specifiedRules,
  typeFromAST,
  validate,
  visit,
} from "graphql";
import { enumTypeCode, RICH_TEXT_TYPES } from "./typegenContent";
import { type Declarations, literal, TypegenError, tsDoc } from "./typegenEmit";

/**
 * Operation types: each GraphQL operation's result and variables types, from the schema the
 * Content API serves (its SDL). Fragments are spread into the results (no masking), so a
 * fragment's type is also what any result selecting it holds.
 */

/** GraphQL source text found in a project, and where it starts (1-based). */
export interface DocumentSource {
  /** The path shown in messages, relative to where typegen runs. */
  file: string;
  line: number;
  column: number;
  text: string;
  /**
   * `call`: a `graphql(`…`)` call, which the generated `graphql()` types by its text; `file`: a
   * `.graphql` file; `tag`: a `gql`…`` tagged template. Every operation also gets a
   * `<Name>Document` export.
   */
  kind: "call" | "file" | "tag";
}

/** TypeScript types of the built-in and Tessera scalars; `typegen.scalars` overrides them. */
export const DEFAULT_SCALARS: Readonly<Record<string, string>> = {
  ID: "string",
  String: "string",
  Int: "number",
  Float: "number",
  Boolean: "boolean",
  Date: "string",
  DateTime: "string",
  Json: "unknown",
};

/** `file:line:column` of a position in a parsed source. */
function position(source: Source, offset: number): string {
  const { line, column } = getLocation(source, offset);
  const start = source.locationOffset;
  return `${source.name}:${line + start.line - 1}:${line === 1 ? column + start.column - 1 : column}`;
}

/** A GraphQL error as `file:line:column: message`, with its other places (a duplicate's) after. */
function located(error: GraphQLError): string {
  const places = (error.nodes ?? []).flatMap((node) =>
    node.loc ? [position(node.loc.source, node.loc.start)] : [],
  );
  const offset = error.positions?.[0];
  if (places.length === 0 && error.source && offset !== undefined) {
    places.push(position(error.source, offset));
  }
  const [first, ...others] = places;
  if (!first) return error.message;
  return `${first}: ${error.message}${others.length > 0 ? ` (also ${others.join(", ")})` : ""}`;
}

const ROOT_SUFFIX = { query: "Query", mutation: "Mutation", subscription: "Subscription" };

/**
 * Validates `sources` against `schema` and adds their types to `out`: a `<Name>Fragment` type
 * per fragment; per operation `<Name>Query` (or Mutation, Subscription), its `…Variables` and a
 * typed `<Name>Document`; the enums and input types they use; and `graphql()`, typed by the text
 * of every `graphql(`…`)` call. Throws a TypegenError listing every problem with its location.
 * `filled` names, by type, the fields that are non-null though the schema makes them nullable
 * (required fields of published entries, typegenContent.ts `filledFields`).
 */
export function addOperationTypes(
  schema: GraphQLSchema,
  sources: readonly DocumentSource[],
  out: Declarations,
  scalars: Readonly<Record<string, string>>,
  filled?: ReadonlyMap<string, ReadonlySet<string>>,
): { operations: number; fragments: number } {
  const problems: string[] = [];
  const parsed: { source: DocumentSource; document: DocumentNode }[] = [];
  for (const source of sources) {
    try {
      parsed.push({
        source,
        document: parse(
          new Source(source.text, source.file, { line: source.line, column: source.column }),
        ),
      });
    } catch (error) {
      if (!(error instanceof GraphQLError)) throw error;
      problems.push(located(error));
    }
  }
  const definitions = parsed.flatMap(({ document }) => document.definitions);
  const operations: OperationDefinitionNode[] = [];
  const fragments = new Map<string, FragmentDefinitionNode>();
  for (const definition of definitions) {
    if (definition.kind === Kind.OPERATION_DEFINITION) {
      if (!definition.name && definition.loc) {
        problems.push(
          `${position(definition.loc.source, definition.loc.start)}: Name the operation (like \`query Posts { … }\`): its types are named after it.`,
        );
      }
      operations.push(definition);
    } else if (definition.kind === Kind.FRAGMENT_DEFINITION) {
      fragments.set(definition.name.value, definition);
    } else if (definition.loc) {
      problems.push(
        `${position(definition.loc.source, definition.loc.start)}: Only operations and fragments belong in documents.`,
      );
    }
  }
  // Fragments may be declared for their types alone, and every operation is named anyway.
  const rules = specifiedRules.filter(
    (rule) => rule !== NoUnusedFragmentsRule && rule !== LoneAnonymousOperationRule,
  );
  if (problems.length === 0) {
    for (const error of validate(schema, { kind: Kind.DOCUMENT, definitions }, rules)) {
      problems.push(located(error));
    }
  }
  if (problems.length > 0) {
    throw new TypegenError(
      `${problems.length === 1 ? "A GraphQL document is invalid" : `${problems.length} problems in GraphQL documents`}:\n${problems.map((problem) => `  ${problem}`).join("\n")}`,
    );
  }

  const enums = new Set<string>();
  const inputs = new Set<string>();
  let richText = false;

  const applies = (condition: string, type: GraphQLObjectType) => {
    if (condition === type.name) return true;
    const named = schema.getType(condition);
    return named !== undefined && isAbstractType(named) && schema.isSubType(named, type);
  };

  /** The fields `sets` select on `type`, by response key; optional when only under @skip/@include. */
  const collectFields = (
    type: GraphQLObjectType,
    sets: readonly SelectionSetNode[],
    fields = new Map<string, { nodes: FieldNode[]; optional: boolean }>(),
    conditional = false,
  ) => {
    for (const set of sets) {
      for (const selection of set.selections) {
        const optional =
          conditional ||
          (selection.directives ?? []).some(
            (directive) => directive.name.value === "skip" || directive.name.value === "include",
          );
        if (selection.kind === Kind.FIELD) {
          const key = selection.alias?.value ?? selection.name.value;
          const entry = fields.get(key);
          if (entry) {
            entry.nodes.push(selection);
            entry.optional &&= optional;
          } else {
            fields.set(key, { nodes: [selection], optional });
          }
        } else if (selection.kind === Kind.INLINE_FRAGMENT) {
          if (!selection.typeCondition || applies(selection.typeCondition.name.value, type)) {
            collectFields(type, [selection.selectionSet], fields, optional);
          }
        } else {
          const fragment = fragments.get(selection.name.value);
          if (fragment && applies(fragment.typeCondition.name.value, type)) {
            collectFields(type, [fragment.selectionSet], fields, optional);
          }
        }
      }
    }
    return fields;
  };

  const objectSelection = (
    type: GraphQLObjectType,
    sets: readonly SelectionSetNode[],
    indent: string,
  ): string => {
    const lines: string[] = [];
    for (const [key, { nodes, optional }] of collectFields(type, sets)) {
      const name = nodes[0]?.name.value ?? key;
      const field = type.getFields()[name];
      let value: string;
      if (name === "__typename") value = literal(type.name);
      else if (!field) value = "unknown";
      else {
        const subSets = nodes.flatMap((node) => (node.selectionSet ? [node.selectionSet] : []));
        value = outputType(
          field.type,
          subSets,
          `${indent}  `,
          /RichText$/.test(type.name) && name === "json",
          filled?.get(type.name)?.has(name) ?? false,
        );
      }
      // FS-08: a deprecated field's reason becomes `@deprecated`, so IDEs strike it through.
      const doc = [
        field?.description,
        field?.deprecationReason ? `@deprecated ${field.deprecationReason}` : undefined,
      ]
        .filter(Boolean)
        .join("\n\n");
      lines.push(`${tsDoc(doc, `${indent}  `)}${indent}  ${key}${optional ? "?" : ""}: ${value};`);
    }
    return lines.length === 0 ? "{}" : `{\n${lines.join("\n")}\n${indent}}`;
  };

  /** One object type per type the selection can resolve to; identical ones once. */
  const selectionType = (
    type: GraphQLNamedType,
    sets: readonly SelectionSetNode[],
    indent: string,
  ): string => {
    if (isObjectType(type)) return objectSelection(type, sets, indent);
    if (!isAbstractType(type)) return "unknown";
    const members = [
      ...new Set(
        schema.getPossibleTypes(type).map((member) => objectSelection(member, sets, indent)),
      ),
    ];
    return members.join(" | ") || "never";
  };

  const listOf = (item: string) => (/^[\w.]+$/.test(item) ? `${item}[]` : `Array<${item}>`);

  const outputType = (
    type: GraphQLOutputType,
    sets: readonly SelectionSetNode[],
    indent: string,
    richTextJson: boolean,
    /** The value is never null, whatever the schema says. */
    nonNull = false,
  ): string => {
    const nullable = !nonNull && !isNonNullType(type);
    const inner = isNonNullType(type) ? type.ofType : type;
    let value: string;
    if (isListType(inner)) value = listOf(outputType(inner.ofType, sets, indent, richTextJson));
    else if (isScalarType(inner)) {
      richText ||= richTextJson;
      value = richTextJson ? "RichTextDocument" : (scalars[inner.name] ?? "unknown");
    } else if (isEnumType(inner)) {
      enums.add(inner.name);
      value = inner.name;
    } else value = selectionType(inner, sets, indent);
    return nullable ? `${value} | null` : value;
  };

  const inputType = (type: GraphQLInputType): string => {
    const nullable = !isNonNullType(type);
    const inner = isNonNullType(type) ? type.ofType : type;
    let value: string;
    if (isListType(inner)) value = listOf(inputType(inner.ofType));
    else if (isScalarType(inner)) value = scalars[inner.name] ?? "unknown";
    else {
      (isEnumType(inner) ? enums : inputs).add(inner.name);
      value = inner.name;
    }
    return nullable ? `${value} | null` : value;
  };

  /** The fragments `node` spreads, transitively, in the order they're first spread. */
  const fragmentsOf = (node: DefinitionNode, found = new Set<string>()) => {
    visit(node, {
      FragmentSpread(spread) {
        const fragment = fragments.get(spread.name.value);
        if (fragment && !found.has(fragment.name.value)) {
          found.add(fragment.name.value);
          fragmentsOf(fragment, found);
        }
      },
    });
    return found;
  };
  /** What's sent for `node`: its text and the fragments it needs. */
  const documentText = (node: DefinitionNode) =>
    [node, ...[...fragmentsOf(node)].flatMap((name) => fragments.get(name) ?? [])]
      .map((definition) =>
        definition.loc
          ? definition.loc.source.body.slice(definition.loc.start, definition.loc.end)
          : "",
      )
      .join("\n\n");

  if (operations.length === 0 && fragments.size === 0) return { operations: 0, fragments: 0 };

  out.section("GraphQL operations");
  // Documents are created as the module loads, so the class comes first.
  out.add("TypedDocumentString", TYPED_DOCUMENT_CLASS, "the document class");
  for (const fragment of fragments.values()) {
    const type = schema.getType(fragment.typeCondition.name.value);
    if (!type) continue;
    const name = `${fragment.name.value}Fragment`;
    out.add(
      name,
      `${tsDoc(`The fields fragment ${fragment.name.value} selects on ${type.name}.`)}export type ${name} = ${selectionType(type, [fragment.selectionSet], "")};`,
      `fragment ${fragment.name.value}`,
    );
  }
  const documentNames = new Map<OperationDefinitionNode, string>();
  for (const operation of operations) {
    const root = schema.getRootType(operation.operation);
    const opName = operation.name?.value ?? "";
    const name = `${opName}${ROOT_SUFFIX[operation.operation]}`;
    if (!root) continue;
    const variables = operation.variableDefinitions ?? [];
    const variableLines = variables.map((definition) => {
      const type = typeFromAST(schema, definition.type);
      const required = definition.type.kind === Kind.NON_NULL_TYPE && !definition.defaultValue;
      return `  ${definition.variable.name.value}${required ? "" : "?"}: ${type && isInputType(type) ? inputType(type) : "unknown"};`;
    });
    const where = operation.loc ? position(operation.loc.source, operation.loc.start) : "";
    out.add(
      name,
      `${tsDoc(`The result of ${operation.operation} ${opName} (${where}).`)}export type ${name} = ${objectSelection(root, [operation.selectionSet], "")};`,
      `${operation.operation} ${opName}`,
    );
    out.add(
      `${name}Variables`,
      `export type ${name}Variables = ${variableLines.length > 0 ? `{\n${variableLines.join("\n")}\n}` : "Record<string, never>"};`,
      `${operation.operation} ${opName}`,
    );
    const documentName = `${opName}Document`;
    documentNames.set(operation, documentName);
    out.add(
      documentName,
      `export const ${documentName} = new TypedDocumentString<${name}, ${name}Variables>(${literal(documentText(operation))});`,
      `${operation.operation} ${opName}`,
    );
  }

  // Input types the variables use, with the ones they nest (the set grows while it's read),
  // then every enum the results and inputs use.
  for (const name of inputs) {
    const type = schema.getType(name);
    if (!isInputObjectType(type)) continue;
    const lines = Object.values(type.getFields()).map(
      (field) =>
        `${tsDoc(field.description, "  ")}  ${field.name}${isRequiredInputField(field) ? "" : "?"}: ${inputType(field.type)};`,
    );
    out.add(
      name,
      `${tsDoc(type.description)}export type ${name} = {\n${lines.join("\n")}\n};`,
      `input ${name}`,
    );
  }
  for (const name of enums) {
    const type = schema.getType(name);
    if (isEnumType(type)) {
      out.add(
        name,
        enumTypeCode(
          name,
          type.getValues().map((value) => value.name),
        ),
        `enum ${name}`,
      );
    }
  }
  if (richText) out.add("RichTextDocument", RICH_TEXT_TYPES, "the rich text types");

  // `graphql()`: each call's text maps to its document, so `client.request(doc)` is typed.
  const calls = new Map<string, string>();
  for (const { source, document } of parsed) {
    if (source.kind !== "call") continue;
    const ops = document.definitions.filter(
      (definition): definition is OperationDefinitionNode =>
        definition.kind === Kind.OPERATION_DEFINITION,
    );
    const [only] = ops;
    if (ops.length > 1) {
      throw new TypegenError(
        `${source.file}:${source.line}:${source.column}: Put one operation in each graphql() call.`,
      );
    }
    if (only) {
      const name = documentNames.get(only);
      if (name) calls.set(source.text, name);
      continue;
    }
    const first = document.definitions.find(
      (definition): definition is FragmentDefinitionNode =>
        definition.kind === Kind.FRAGMENT_DEFINITION,
    );
    if (!first) continue;
    const name = `${first.name.value}FragmentDocument`;
    out.add(
      name,
      `export const ${name} = new TypedDocumentString<${first.name.value}Fragment, Record<string, never>>(${literal(documentText(first))});`,
      `fragment ${first.name.value}`,
    );
    calls.set(source.text, name);
  }
  const overloads = [...calls]
    .map(([text, name]) => `export function graphql(source: ${literal(text)}): typeof ${name};\n`)
    .join("");
  const entries = [...calls].map(([text, name]) => `  ${literal(text)}: ${name},\n`).join("");
  // Typed overloads come first: the catch-all only matches text typegen hasn't seen.
  out.blocks.push(`/**
 * A GraphQL document, typed by its text when \`tessera typegen\` has seen it: write queries as
 * \`graphql(\\\`query Posts { … }\\\`)\` and run typegen again after changing one.
 */
${overloads}export function graphql(source: string): TypedDocumentString<unknown, { [variable: string]: unknown }>;
export function graphql(source: string): unknown {
  return documents[source] ?? new TypedDocumentString(source);
}

const documents: { [source: string]: TypedDocumentString<unknown, never> } = {${entries ? `\n${entries}` : ""}};`);
  return { operations: operations.length, fragments: fragments.size };
}

/** The document class operations are typed with; it comes before the documents in the file. */
export const TYPED_DOCUMENT_CLASS = `/**
 * A GraphQL document carrying its result and variables types (\`__apiType\`, as graphql-codegen's
 * TypedDocumentString). It's a String, so any GraphQL client can send it; \`@tessera-cms/client\`
 * infers \`request\`'s and \`subscribe\`'s data and variables from it.
 */
export class TypedDocumentString<TResult, TVariables> extends String {
  declare readonly __apiType?: (variables: TVariables) => TResult;
}`;
