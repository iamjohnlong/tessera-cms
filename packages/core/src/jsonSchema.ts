import { type OutputUnit, type Schema, type SchemaDraft, Validator } from "@cfworker/json-schema";
import type { EntryIssue } from "./entryData";

/**
 * JSON Schema validation of json fields (FT-09). The schema sits in the field's config as JSON
 * text (Convex object keys can't start with `$`). @cfworker/json-schema compiles nothing with
 * eval or `new Function`, so the same check runs in Convex, the Studio and the CLI. Drafts 4, 7,
 * 2019-09 and 2020-12 (the default) are understood, by the schema's `$schema`.
 */

const DRAFTS: [RegExp, SchemaDraft][] = [
  [/draft-04/, "4"],
  [/draft-07/, "7"],
  [/2019-09/, "2019-09"],
  [/2020-12/, "2020-12"],
];

/** Compiled validators by schema text; schemas are few and long-lived, so this stays small. */
const validators = new Map<string, Validator>();
const MAX_CACHED = 200;

type Compiled = { validator: Validator } | { problem: string };

function compile(text: string): Compiled {
  const cached = validators.get(text);
  if (cached) return { validator: cached };
  let schema: unknown;
  try {
    schema = JSON.parse(text);
  } catch {
    return { problem: "The JSON Schema isn't valid JSON" };
  }
  if (typeof schema !== "boolean" && (typeof schema !== "object" || schema === null)) {
    return { problem: "A JSON Schema is an object (or true/false)" };
  }
  if (Array.isArray(schema)) return { problem: "A JSON Schema is an object, not an array" };
  const declared =
    typeof schema === "object" && "$schema" in schema && typeof schema.$schema === "string"
      ? schema.$schema
      : "";
  const draft = DRAFTS.find(([pattern]) => pattern.test(declared))?.[1] ?? "2020-12";
  try {
    const validator = new Validator(schema as Schema | boolean, draft, false);
    // Unresolvable `$ref`s and malformed keywords throw on first use, so try it once.
    validator.validate(null);
    if (validators.size >= MAX_CACHED) validators.clear();
    validators.set(text, validator);
    return { validator };
  } catch (error) {
    return {
      problem: `The JSON Schema can't be used: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`,
    };
  }
}

/** What's wrong with a field's JSON Schema text, if anything. */
export function jsonSchemaProblem(text: string): string | undefined {
  const compiled = compile(text);
  return "problem" in compiled ? compiled.problem : undefined;
}

/** Keywords whose errors only say that something below them failed. */
const WRAPPERS: Record<string, true> = {
  properties: true,
  patternProperties: true,
  additionalProperties: true,
  items: true,
  prefixItems: true,
  additionalItems: true,
  unevaluatedProperties: true,
  unevaluatedItems: true,
  contains: true,
  $ref: true,
  $recursiveRef: true,
  $dynamicRef: true,
  allOf: true,
  dependentSchemas: true,
};

/** `#/a/0/my%20key` as an entry path below `path`: `path.a[0]["my key"]`, reading `value`. */
function instancePath(path: string, pointer: string, value: unknown): string {
  let out = path;
  let current = value;
  for (const raw of pointer.replace(/^#\/?/, "").split("/")) {
    if (raw === "") continue;
    const key = decodeURIComponent(raw).replaceAll("~1", "/").replaceAll("~0", "~");
    if (Array.isArray(current)) {
      out += `[${key}]`;
      current = current[Number(key)];
      continue;
    }
    out += /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`;
    current =
      typeof current === "object" && current !== null
        ? (current as Record<string, unknown>)[key]
        : undefined;
  }
  return out;
}

/**
 * Where `value` breaks the schema: one issue per failing place (the most specific errors, not
 * the "something below failed" ones above them), with entry paths under `path`. A schema that
 * can't be used gives one issue on `path`.
 */
export function jsonSchemaIssues(
  schemaText: string,
  value: unknown,
  path: string,
  name: string,
): EntryIssue[] {
  const compiled = compile(schemaText);
  if ("problem" in compiled) return [{ path, code: "jsonSchema", message: compiled.problem }];
  const result = compiled.validator.validate(value);
  if (result.valid) return [];
  const deeper = (error: OutputUnit) =>
    result.errors.some(
      (other) =>
        other !== error &&
        other.instanceLocation.startsWith(
          error.instanceLocation.endsWith("/")
            ? error.instanceLocation
            : `${error.instanceLocation}/`,
        ),
    );
  const issues = new Map<string, EntryIssue>();
  for (const error of result.errors) {
    // An additional property's own error ("isn't allowed") says more than its parent's.
    if (WRAPPERS[error.keyword] && deeper(error)) continue;
    const at = instancePath(path, error.instanceLocation, value);
    const key = `${at}\n${error.error}`;
    const problem =
      error.keyword === "false"
        ? "isn't allowed here"
        : error.error.replace(/^Instance /, "the value ").replace(/\.$/, "");
    issues.set(key, {
      path: at,
      code: "jsonSchema",
      message: `${name}${at === path ? "" : ` (${at.slice(path.length).replace(/^\./, "")})`}: ${problem}`,
    });
  }
  return [...issues.values()];
}
