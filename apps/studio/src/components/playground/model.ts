import type { FunctionReturnType } from "convex/server";
import {
  type ArgumentNode,
  type DocumentNode,
  type GraphQLSchema,
  Kind,
  type OperationDefinitionNode,
  parse,
  print,
  visit,
} from "graphql";
import { t } from "~/i18n";
import type { api } from "~/lib/convex";

/**
 * The API playground's request model: what a tab holds, who runs it, the read controls, and
 * how those become an HTTP request, a cURL command or client code. Pure, so the components
 * only render it.
 */

export type Endpoint = "content" | "management" | "rest" | "managementRest";

export const ENDPOINT_LABELS: Record<Endpoint, string> = {
  get content() {
    return t("playgroundModel.contentGraphql");
  },
  get management() {
    return t("playgroundModel.managementGraphql");
  },
  get rest() {
    return t("playgroundModel.contentRest");
  },
  get managementRest() {
    return t("playgroundModel.managementRest");
  },
};

export const isGraphql = (endpoint: Endpoint) =>
  endpoint === "content" || endpoint === "management";

export interface Pair {
  name: string;
  value: string;
}

export interface RestRequest {
  method: string;
  path: string;
  params: Pair[];
  body: string;
}

/** What one endpoint's editors hold. */
export interface Draft {
  query: string;
  /** JSON text of the variables object. */
  variables: string;
  /** JSON text of extra request headers. */
  headers: string;
  rest: RestRequest;
}

/** Who a request runs as. A token's secret lives in memory and this tab's session only. */
export type Identity =
  | { kind: "session" }
  | { kind: "token"; secret: string; label: string; tokenId?: string }
  | { kind: "public" };

/** The read controls: they become arguments and headers when a request runs. */
export interface ReadContext {
  stage: string | null;
  locales: string[];
  segments: string[];
  release: string | null;
  stega: boolean;
}

export const EMPTY_CONTEXT: ReadContext = {
  stage: null,
  locales: [],
  segments: [],
  release: null,
  stega: false,
};

export type PlaygroundContext = FunctionReturnType<typeof api.playground.context>;
export type SavedQuery = FunctionReturnType<typeof api.savedQueries.list>[number];
export type SavedRequest = SavedQuery["request"];

/** An HTTP request the browser sends as is. */
export interface HttpRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
}

export interface HttpAnswer {
  status: number;
  statusText: string;
  headers: Pair[];
  body: string;
  ms: number;
  bytes: number;
}

export const REST_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

/** The Management REST API's endpoints (docs/MANAGEMENT-API.md); it publishes no OpenAPI document. */
export const MANAGEMENT_REST_ENDPOINTS: { method: string; path: string; summary: string }[] = [
  {
    method: "GET",
    path: "/viewer",
    get summary() {
      return t("playgroundModel.theTokenItsProjectAndEnvironment");
    },
  },
  {
    method: "GET",
    path: "/tokens",
    get summary() {
      return t("playgroundModel.apiTokensOfTheEnvironment");
    },
  },
  {
    method: "POST",
    path: "/tokens",
    get summary() {
      return t("playgroundModel.createAToken");
    },
  },
  {
    method: "POST",
    path: "/tokens/revoke",
    get summary() {
      return t("playgroundModel.revokeAToken");
    },
  },
  {
    method: "POST",
    path: "/tokens/ip-allowlist",
    get summary() {
      return t("playgroundModel.restrictAToken");
    },
  },
  {
    method: "GET",
    path: "/changesets",
    get summary() {
      return t("playgroundModel.schemaChangesetsStatusDraft");
    },
  },
  {
    method: "POST",
    path: "/changesets",
    get summary() {
      return t("playgroundModel.proposeAChangeset");
    },
  },
  {
    method: "POST",
    path: "/changesets/apply",
    get summary() {
      return t("playgroundModel.applyAChangeset");
    },
  },
  {
    method: "POST",
    path: "/changesets/discard",
    get summary() {
      return t("playgroundModel.discardAChangeset");
    },
  },
  {
    method: "GET",
    path: "/schema",
    get summary() {
      return t("playgroundModel.theSchemaSnapshot");
    },
  },
  {
    method: "GET",
    path: "/schema/lint",
    get summary() {
      return t("playgroundModel.schemaLintFindings");
    },
  },
  {
    method: "GET",
    path: "/settings",
    get summary() {
      return t("playgroundModel.localesStagesRolesWebhooksWorkflows");
    },
  },
  {
    method: "GET",
    path: "/environments",
    get summary() {
      return t("playgroundModel.environmentsAndAliases");
    },
  },
  {
    method: "GET",
    path: "/releases",
    get summary() {
      return t("common.releases");
    },
  },
  {
    method: "GET",
    path: "/schedules",
    get summary() {
      return t("playgroundModel.scheduledPublishesAndUnpublishes");
    },
  },
  {
    method: "GET",
    path: "/persisted-queries",
    get summary() {
      return t("playgroundModel.persistedQueriesAndLockdown");
    },
  },
];

export interface OperationInfo {
  name: string | null;
  kind: "query" | "mutation" | "subscription";
}

/** The document's operations in order; empty when it doesn't parse. */
export function operationsOf(query: string): OperationInfo[] {
  let document: DocumentNode;
  try {
    document = parse(query);
  } catch {
    return [];
  }
  return document.definitions
    .filter((node): node is OperationDefinitionNode => node.kind === Kind.OPERATION_DEFINITION)
    .map((node) => ({ name: node.name?.value ?? null, kind: node.operation }));
}

/** The operation a run executes: the named one, else the first. */
export function pickOperation(query: string, name: string | null): OperationInfo | null {
  const operations = operationsOf(query);
  return operations.find((operation) => operation.name === name) ?? operations[0] ?? null;
}

/** The document reprinted in GraphQL's standard layout; unchanged when it doesn't parse. */
export function prettify(query: string): string {
  try {
    return `${print(parse(query))}\n`;
  } catch {
    return query;
  }
}

/** JSON text reprinted with two-space indents; unchanged when it doesn't parse. */
export function prettifyJson(text: string): string {
  if (!text.trim()) return text;
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/**
 * The query with the read controls applied: every root field of a query operation that takes
 * `stage`, `release` or `segments` and doesn't set it gets the control's value. Nested fields
 * follow their root's read. Unchanged when there's nothing to apply or it doesn't parse.
 */
export function applyContext(
  query: string,
  schema: GraphQLSchema | undefined,
  context: ReadContext,
): string {
  const root = schema?.getQueryType();
  if (!root || (!context.stage && !context.release && context.segments.length === 0)) return query;
  let document: DocumentNode;
  try {
    document = parse(query);
  } catch {
    return query;
  }
  const fields = root.getFields();
  const name = (value: string) => ({ kind: Kind.NAME, value }) as const;
  let changed = false;
  const applied = visit(document, {
    OperationDefinition(operation) {
      if (operation.operation !== "query") return false;
      return {
        ...operation,
        selectionSet: {
          ...operation.selectionSet,
          selections: operation.selectionSet.selections.map((selection) => {
            if (selection.kind !== Kind.FIELD) return selection;
            const definition = fields[selection.name.value];
            const takes = (argument: string) =>
              definition?.args.some((candidate) => candidate.name === argument) &&
              !selection.arguments?.some((candidate) => candidate.name.value === argument);
            const added: ArgumentNode[] = [];
            if (context.stage && takes("stage")) {
              added.push({
                kind: Kind.ARGUMENT,
                name: name("stage"),
                value: { kind: Kind.ENUM, value: context.stage },
              });
            }
            if (context.release && takes("release")) {
              added.push({
                kind: Kind.ARGUMENT,
                name: name("release"),
                value: { kind: Kind.STRING, value: context.release },
              });
            }
            if (context.segments.length > 0 && takes("segments")) {
              added.push({
                kind: Kind.ARGUMENT,
                name: name("segments"),
                value: {
                  kind: Kind.LIST,
                  values: context.segments.map((value) => ({ kind: Kind.STRING, value })),
                },
              });
            }
            if (added.length === 0) return selection;
            changed = true;
            return { ...selection, arguments: [...(selection.arguments ?? []), ...added] };
          }),
        },
      };
    },
    // Fragments hold no root fields.
    FragmentDefinition: () => false,
  });
  return changed ? `${print(applied)}\n` : query;
}

/** Header names that carry credentials: the playground sets them from the chosen identity. */
const CREDENTIAL_HEADERS = [
  "authorization",
  "proxy-authorization",
  "cookie",
  "x-tessera-proxy-secret",
];

/** The headers editor's JSON as pairs; an `error` when it isn't an object of strings. */
export function parseHeaders(text: string): { pairs: Pair[]; error?: string } {
  if (!text.trim()) return { pairs: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { pairs: [], error: t("playgroundModel.headersMustBeAJsonObject") };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { pairs: [], error: t("playgroundModel.headersMustBeAJsonObject") };
  }
  return {
    pairs: Object.entries(parsed).map(([name, value]) => ({ name, value: String(value) })),
  };
}

/** Headers without the ones that carry credentials: what a saved query or the history keeps. */
export const withoutCredentials = (pairs: Pair[]) =>
  pairs.filter((pair) => !CREDENTIAL_HEADERS.includes(pair.name.toLowerCase()));

/** Pairs as the headers editor's JSON text. */
export const headersText = (pairs: readonly Pair[]) =>
  pairs.length === 0
    ? ""
    : JSON.stringify(Object.fromEntries(pairs.map((pair) => [pair.name, pair.value])), null, 2);

export interface RequestInput {
  site: string;
  endpoint: Endpoint;
  draft: Draft;
  identity: Identity;
  context: ReadContext;
  /** The project's slug and the environment (apiId or alias) a request without a token reads. */
  project: string;
  environment: string;
  /** The schema the read controls are applied against. */
  schema: GraphQLSchema | undefined;
  operationName: string | null;
}

/** GET keeps reads cacheable (docs/CACHING.md); past this length a query goes as POST. */
const MAX_GET_URL = 6000;

/**
 * The HTTP request a run sends, or the `error` that stops it. `secret` replaces the token in
 * the Authorization header, so copies (cURL, code) can name a variable instead.
 */
export function buildRequest(
  input: RequestInput,
  secret?: string,
): { request: HttpRequest } | { error: string } {
  const { site, endpoint, draft, identity, context } = input;
  const custom = parseHeaders(draft.headers);
  if (custom.error) return { error: custom.error };
  const headers: Record<string, string> = {};
  if (identity.kind === "token") headers.Authorization = `Bearer ${secret ?? identity.secret}`;
  const content = endpoint === "content" || endpoint === "rest";
  if (identity.kind === "public" && content) {
    headers["X-Tessera-Project"] = input.project;
    headers["X-Tessera-Environment"] = input.environment;
  }
  if (content && context.locales.length > 0) {
    headers["Tessera-Locales"] = context.locales.join(",");
  }
  if (endpoint === "content" && context.stega && identity.kind === "token") {
    headers["X-Tessera-Stega"] = "1";
  }
  for (const pair of custom.pairs) headers[pair.name] = pair.value;

  if (isGraphql(endpoint)) {
    const query =
      endpoint === "content" ? applyContext(draft.query, input.schema, context) : draft.query;
    let variables: unknown;
    if (draft.variables.trim()) {
      try {
        variables = JSON.parse(draft.variables);
      } catch {
        return { error: t("playgroundModel.variablesMustBeJson") };
      }
    }
    const operation = pickOperation(query, input.operationName);
    const base = `${site}${endpoint === "content" ? "/graphql" : "/management/graphql"}`;
    const named = operation?.name && operationsOf(query).length > 1 ? operation.name : null;
    if (endpoint === "content" && operation?.kind === "query") {
      const params = new URLSearchParams({ query });
      if (variables !== undefined) params.set("variables", JSON.stringify(variables));
      if (named) params.set("operationName", named);
      const url = `${base}?${params}`;
      if (url.length <= MAX_GET_URL) return { request: { method: "GET", url, headers } };
    }
    return {
      request: {
        method: "POST",
        url: base,
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          query,
          ...(variables !== undefined ? { variables } : {}),
          ...(named ? { operationName: named } : {}),
        }),
      },
    };
  }

  const { rest } = draft;
  const path = rest.path.trim();
  if (!path.startsWith("/")) return { error: t("playgroundModel.thePathStartsWith") };
  const params = new URLSearchParams();
  for (const pair of rest.params) if (pair.name.trim()) params.append(pair.name.trim(), pair.value);
  if (endpoint === "rest" && rest.method === "GET") {
    if (context.stage && !params.has("stage")) params.set("stage", context.stage);
    if (context.segments.length > 0 && !params.has("segments")) {
      params.set("segments", context.segments.join(","));
    }
  }
  const base = endpoint === "rest" ? `${site}/rest/v1` : `${site}/management/v1`;
  const search = params.toString();
  const sendsBody = rest.method !== "GET" && rest.body.trim();
  return {
    request: {
      method: rest.method,
      url: `${base}${path}${search ? `?${search}` : ""}`,
      headers: sendsBody ? { ...headers, "Content-Type": "application/json" } : headers,
      ...(sendsBody ? { body: rest.body } : {}),
    },
  };
}

/** Sends the request and reads the whole answer; network failures reject. */
export async function send(request: HttpRequest): Promise<HttpAnswer> {
  const startedAt = performance.now();
  const response = await fetch(request.url, {
    method: request.method,
    headers: request.headers,
    ...(request.body !== undefined ? { body: request.body } : {}),
    cache: "no-store",
  });
  const body = await response.text();
  return {
    status: response.status,
    statusText: response.statusText,
    headers: [...response.headers.entries()].map(([name, value]) => ({ name, value })),
    body,
    ms: Math.round(performance.now() - startedAt),
    bytes: new TextEncoder().encode(body).byteLength,
  };
}

const shellQuote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;

/** The request as a cURL command; the token is `$TESSERA_TOKEN`, never the secret. */
export function curlOf(request: HttpRequest): string {
  const lines = [
    `curl ${request.method === "GET" ? "" : `-X ${request.method} `}${shellQuote(request.url)}`,
  ];
  for (const [name, value] of Object.entries(request.headers)) {
    // Double quotes, so the shell fills in the token variable.
    lines.push(
      name === "Authorization"
        ? `-H "Authorization: ${value}"`
        : `-H ${shellQuote(`${name}: ${value}`)}`,
    );
  }
  if (request.body !== undefined) lines.push(`--data ${shellQuote(request.body)}`);
  return lines.join(" \\\n  ");
}

/** The request as a `fetch` call. */
export function fetchCodeOf(request: HttpRequest): string {
  const headers = Object.entries(request.headers).map(([name, value]) =>
    name === "Authorization"
      ? `    Authorization: \`Bearer \${process.env.TESSERA_TOKEN}\`,`
      : `    ${JSON.stringify(name)}: ${JSON.stringify(value)},`,
  );
  return [
    `const response = await fetch(${JSON.stringify(request.url)}, {`,
    `  method: ${JSON.stringify(request.method)},`,
    ...(headers.length > 0 ? ["  headers: {", ...headers, "  },"] : []),
    ...(request.body !== undefined ? [`  body: ${JSON.stringify(request.body)},`] : []),
    "});",
    "const result = await response.json();",
  ].join("\n");
}

/** A Content GraphQL request as `@tessera-cms/client` code (docs/CONTENT-API.md). */
export function clientCodeOf(input: RequestInput, convexUrl: string): string {
  const query = applyContext(input.draft.query, input.schema, input.context).trim();
  let variables = "";
  try {
    if (input.draft.variables.trim()) {
      variables = JSON.stringify(JSON.parse(input.draft.variables), null, 2);
    }
  } catch {
    // Left out: the run reports variables that aren't JSON.
  }
  return [
    'import { createClient } from "@tessera-cms/client";',
    "",
    "const tessera = createClient({",
    `  url: ${JSON.stringify(convexUrl)},`,
    "  token: process.env.TESSERA_TOKEN,",
    ...(input.context.stega ? ["  stega: true,"] : []),
    "});",
    "",
    "const data = await tessera.request(",
    `  /* GraphQL */ \`\n${query.replace(/`/g, "\\`")}\n\`,`,
    ...(variables && variables !== "{}" ? [`  ${variables.replace(/\n/g, "\n  ")},`] : []),
    ");",
  ].join("\n");
}

/** What a response's caching headers mean, in a sentence (docs/CACHING.md). */
export function cacheSummary(headers: readonly Pair[]): string {
  const value = (name: string) =>
    headers.find((header) => header.name.toLowerCase() === name)?.value ?? "";
  const edge = value("x-tessera-cache");
  const control = value("cache-control");
  if (!control) return t("playgroundModel.noCachingHeaders");
  const sMaxAge = /s-maxage=(\d+)/.exec(`${control}, ${value("tessera-edge-cache")}`)?.[1];
  const where = control.includes("no-store")
    ? t("playgroundModel.neverStoredByCaches")
    : control.includes("public")
      ? t("playgroundModel.cacheableByCdnsForS", { sMaxAge: sMaxAge ?? 0 })
      : sMaxAge
        ? t("playgroundModel.privateTheEdgeWorkerMayKeep", { sMaxAge })
        : t("playgroundModel.privateNotStoredBySharedCaches");
  return edge ? t("playgroundModel.edgeCache", { where, edge }) : where;
}

/** A saved request from the editors: no credentials, and only the endpoint's own parts. */
export function savedRequestOf(
  endpoint: Endpoint,
  draft: Draft,
  context: ReadContext,
  environment: string,
): SavedRequest {
  const headers = withoutCredentials(parseHeaders(draft.headers).pairs);
  return {
    endpoint,
    query: isGraphql(endpoint) ? draft.query : "",
    ...(isGraphql(endpoint) && draft.variables.trim() ? { variables: draft.variables } : {}),
    ...(headers.length > 0 ? { headers } : {}),
    ...(isGraphql(endpoint)
      ? {}
      : {
          rest: {
            method: draft.rest.method,
            path: draft.rest.path,
            params: draft.rest.params.filter((pair) => pair.name.trim()),
            ...(draft.rest.body.trim() ? { body: draft.rest.body } : {}),
          },
        }),
    context: {
      environment,
      ...(context.stage ? { stage: context.stage } : {}),
      ...(context.locales.length > 0 ? { locales: context.locales } : {}),
      ...(context.segments.length > 0 ? { segments: context.segments } : {}),
      ...(context.release ? { release: context.release } : {}),
      ...(context.stega ? { stega: true } : {}),
    },
  };
}

/** JSON text with object keys in order, so equal values give equal text whatever built them. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, item: unknown) =>
    typeof item === "object" && item !== null && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
      : item,
  );

/** Whether two saved requests are the same request. */
export const sameRequest = (a: SavedRequest, b: SavedRequest) => canonical(a) === canonical(b);

/** The editors' content of a saved request, over `base` for the parts it doesn't hold. */
export function draftOf(request: SavedRequest, base: Draft): Draft {
  return {
    query: isGraphql(request.endpoint) ? request.query : base.query,
    variables: isGraphql(request.endpoint) ? (request.variables ?? "") : base.variables,
    headers: headersText(request.headers ?? []),
    rest: request.rest
      ? {
          method: request.rest.method,
          path: request.rest.path,
          params: request.rest.params.map((pair) => ({ ...pair })),
          body: request.rest.body ?? "",
        }
      : base.rest,
  };
}

export const contextOf = (request: SavedRequest): ReadContext => ({
  stage: request.context?.stage ?? null,
  locales: [...(request.context?.locales ?? [])],
  segments: [...(request.context?.segments ?? [])],
  release: request.context?.release ?? null,
  stega: request.context?.stega ?? false,
});

/** A line naming a request in lists: its operation, or its method and path. */
export function titleOf(endpoint: Endpoint, draft: Draft): string {
  if (!isGraphql(endpoint)) return `${draft.rest.method} ${draft.rest.path}`;
  const operation = operationsOf(draft.query)[0];
  return (
    operation?.name ??
    draft.query
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith("#"))
      ?.slice(0, 60) ??
    t("playgroundModel.emptyQuery")
  );
}

export interface HistoryItem {
  id: string;
  at: number;
  endpoint: Endpoint;
  title: string;
  /** Who ran it, by kind: never a token's secret. */
  ranAs: Identity["kind"];
  draft: Draft;
  context: ReadContext;
}

const MAX_HISTORY = 50;
const historyKey = (projectId: string) => `tessera:playground:${projectId}:history`;

export function readHistory(projectId: string): HistoryItem[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(historyKey(projectId)) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Adds a run to the project's history, newest first; a repeat of the latest run replaces it. */
export function recordHistory(projectId: string, item: HistoryItem): HistoryItem[] {
  const strip = (draft: Draft): Draft => ({
    ...draft,
    headers: headersText(withoutCredentials(parseHeaders(draft.headers).pairs)),
  });
  const entry = { ...item, draft: strip(item.draft) };
  const same = (other: HistoryItem) =>
    other.endpoint === entry.endpoint &&
    JSON.stringify(other.draft) === JSON.stringify(entry.draft);
  const history = [entry, ...readHistory(projectId).filter((other) => !same(other))].slice(
    0,
    MAX_HISTORY,
  );
  localStorage.setItem(historyKey(projectId), JSON.stringify(history));
  return history;
}

export function clearHistory(projectId: string): void {
  localStorage.removeItem(historyKey(projectId));
}
