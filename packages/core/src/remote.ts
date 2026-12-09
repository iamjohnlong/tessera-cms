import { type Infer, v } from "convex/values";
import type { FieldDef, ModelDef } from "./schemaTypes";

/**
 * Remote content (FED-01..03, FT-18, FT-21; docs/REMOTE-CONTENT.md): how a remote field, a
 * top-level remote field or an external reference asks its remote source for data. Requests
 * are templates: `{{doc.slug}}`, `{{locale}}`, `{{args.first}}`, `{{id}}`, `{{query}}` are
 * filled in when the request is made.
 */
export const remoteRequestV = v.object({
  /** REST: the HTTP method (GET by default). GraphQL sources always POST. */
  method: v.optional(v.union(v.literal("GET"), v.literal("POST"))),
  /** REST: the path and query string after the source's base URL; values are URL-encoded. */
  path: v.optional(v.string()),
  /** REST POST: the JSON body, as a template (see `renderJsonTemplate`). */
  body: v.optional(v.string()),
  /** GraphQL: the query document sent to the source. */
  query: v.optional(v.string()),
  /** GraphQL: the variables object, as a JSON template. */
  variables: v.optional(v.string()),
  /**
   * Where the value sits in the response (GraphQL: in `data`): a dot path where `[]` maps over
   * a list, e.g. `products.edges[].node`. Empty: the whole response.
   */
  resultPath: v.optional(v.string()),
});
export type RemoteRequest = Infer<typeof remoteRequestV>;

/** The stored value of an external reference field: a record of a remote source's type. */
export interface ExternalReferenceValue {
  /** The remote source's stable id (`rsc_…`). */
  source: string;
  /** The source's type, as its SDL names it (without the type prefix). */
  type: string;
  /** The record's id at the source. */
  id: string;
  /** The record's title when it was picked, for lists and the editor (it may be outdated). */
  label?: string;
}

const EXTERNAL_REFERENCE_KEYS: Record<string, true> = {
  source: true,
  type: true,
  id: true,
  label: true,
};

export function isExternalReferenceValue(value: unknown): value is ExternalReferenceValue {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "source" in value &&
    typeof value.source === "string" &&
    "type" in value &&
    typeof value.type === "string" &&
    "id" in value &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    (!("label" in value) || value.label === undefined || typeof value.label === "string") &&
    Object.keys(value).every((key) => EXTERNAL_REFERENCE_KEYS[key])
  );
}

const PLACEHOLDER = /\{\{\s*([A-Za-z_]\w*(?:\.\w+)*)\s*\}\}/g;
const QUOTED_PLACEHOLDER = /"\{\{\s*([A-Za-z_]\w*(?:\.\w+)*)\s*\}\}"/g;

/** The variable paths a template uses, e.g. `["doc.slug", "locale"]`. */
export function templateVariables(template: string): string[] {
  return [...template.matchAll(PLACEHOLDER)].flatMap((match) => (match[1] ? [match[1]] : []));
}

/** The value at a dot path of `vars` (`doc.seo.title`), or undefined. */
export function lookupVariable(vars: Record<string, unknown>, path: string): unknown {
  let value: unknown = vars;
  for (const key of path.split(".")) {
    if (typeof value !== "object" || value === null || !Object.hasOwn(value, key)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

const asText = (value: unknown) =>
  value === undefined || value === null
    ? ""
    : typeof value === "string"
      ? value
      : typeof value === "number" || typeof value === "boolean"
        ? String(value)
        : JSON.stringify(value);

/**
 * Fills a text template (a URL path, a header value): each `{{path}}` becomes the variable's
 * text, passed through `encode` (URL paths use encodeURIComponent); a missing variable is "".
 */
export function renderTemplate(
  template: string,
  vars: Record<string, unknown>,
  encode: (text: string) => string = (text) => text,
): string {
  return template.replace(PLACEHOLDER, (_match, path: string) =>
    encode(asText(lookupVariable(vars, path))),
  );
}

/**
 * Fills a JSON template (GraphQL variables, a REST body) and parses it. A placeholder that is a
 * whole JSON string, `"{{doc.price}}"`, becomes the variable's JSON value with its type (null
 * when missing); any other placeholder becomes JSON-escaped text, so it works inside a string
 * and, for numbers and booleans, as a bare value. Throws when the result isn't JSON.
 */
export function renderJsonTemplate(template: string, vars: Record<string, unknown>): unknown {
  if (template.trim() === "") return undefined;
  const typed = template.replace(QUOTED_PLACEHOLDER, (_match, path: string) =>
    JSON.stringify(lookupVariable(vars, path) ?? null),
  );
  const text = typed.replace(PLACEHOLDER, (_match, path: string) =>
    JSON.stringify(asText(lookupVariable(vars, path))).slice(1, -1),
  );
  return JSON.parse(text);
}

/**
 * The part of a response a result path names: dot-separated keys, where a key ending in `[]`
 * maps the rest of the path over a list (`products.edges[].node`). Missing parts give null.
 */
export function pickPath(value: unknown, path: string | undefined): unknown {
  const keys = (path ?? "").split(".").filter(Boolean);
  const walk = (current: unknown, index: number): unknown => {
    if (index >= keys.length) return current ?? null;
    if (current === null || current === undefined) return null;
    const raw = keys[index] ?? "";
    const mapped = raw.endsWith("[]");
    const key = mapped ? raw.slice(0, -2) : raw;
    let next: unknown = current;
    if (key !== "") {
      if (typeof current !== "object") return null;
      next = Array.isArray(current) && /^\d+$/.test(key) ? current[Number(key)] : undefined;
      if (!Array.isArray(current) && Object.hasOwn(current, key)) {
        next = (current as Record<string, unknown>)[key];
      }
    }
    if (!mapped) return walk(next, index + 1);
    return Array.isArray(next) ? next.map((item) => walk(item, index + 1)) : null;
  };
  return walk(value, 0);
}

/** The templates of a request whose placeholders are filled in (the query document isn't). */
export function requestTemplates(request: RemoteRequest): string[] {
  return [request.path, request.body, request.variables].filter(
    (template): template is string => template !== undefined,
  );
}

/**
 * Problems with a request's templates: unknown variable roots (`allowed`, e.g. `doc`,
 * `locale`), and JSON templates that don't parse once filled in.
 */
export function requestProblems(request: RemoteRequest, allowed: readonly string[]): string[] {
  const problems: string[] = [];
  if (!request.path && !request.query) {
    problems.push("A remote request needs a path (REST) or a query (GraphQL)");
  }
  for (const template of requestTemplates(request)) {
    for (const variable of templateVariables(template)) {
      const root = variable.split(".")[0] ?? "";
      if (!allowed.includes(root)) {
        problems.push(
          `{{${variable}}} isn't available here; use ${allowed.map((name) => `{{${name}…}}`).join(", ")}`,
        );
      }
    }
  }
  for (const [name, template] of [
    ["variables", request.variables],
    ["body", request.body],
  ] as const) {
    if (template === undefined) continue;
    try {
      renderJsonTemplate(template, {});
    } catch {
      problems.push(`The ${name} template isn't JSON once its placeholders are filled in`);
    }
  }
  return problems;
}

/**
 * Problems with a field's remote config (applyOps' invariants). Whether the source and its type
 * exist is the backend's check: remote sources aren't part of the schema snapshot.
 */
export function remoteFieldProblems(model: ModelDef, field: FieldDef): string[] {
  const config = field.config ?? {};
  const problems: string[] = [];
  const remote = field.type === "remote" || field.type === "externalReference";
  if (!remote) {
    if (config.remoteSourceId ?? config.remoteType ?? config.remoteRequest) {
      problems.push("Only remote and external reference fields have a remote source");
    }
    return problems;
  }
  if (!config.remoteSourceId) problems.push("Choose the remote source this field reads");
  if (!config.remoteType) problems.push("Choose the remote type this field returns");
  if (field.type === "externalReference") {
    if (config.remoteRequest) {
      problems.push("An external reference reads its records with its source's lookup request");
    }
    return problems;
  }
  if (field.required || field.initialValue !== undefined) {
    problems.push("A remote field is fetched, not entered, so it can't be required or preset");
  }
  if (!config.remoteRequest) {
    problems.push("A remote field needs a request");
    return problems;
  }
  problems.push(...requestProblems(config.remoteRequest, ["doc", "locale"]));
  for (const variable of requestTemplates(config.remoteRequest).flatMap(templateVariables)) {
    const [root, apiId] = variable.split(".");
    if (root !== "doc" || apiId === undefined || apiId === "id") continue;
    const target = model.fields.find((candidate) => candidate.apiId === apiId);
    if (!target || target.type === "remote") {
      problems.push(`{{${variable}}}: "${model.apiId}" has no stored field "${apiId}"`);
    }
  }
  return problems;
}
