import { type Infer } from "convex/values";
import type { FieldDef, ModelDef } from "./schemaTypes.js";
/**
 * Remote content (FED-01..03, FT-18, FT-21; docs/REMOTE-CONTENT.md): how a remote field, a
 * top-level remote field or an external reference asks its remote source for data. Requests
 * are templates: `{{doc.slug}}`, `{{locale}}`, `{{args.first}}`, `{{id}}`, `{{query}}` are
 * filled in when the request is made.
 */
export declare const remoteRequestV: import("convex/values").VObject<{
    body?: string | undefined;
    method?: "GET" | "POST" | undefined;
    path?: string | undefined;
    query?: string | undefined;
    resultPath?: string | undefined;
    variables?: string | undefined;
}, {
    /** REST: the HTTP method (GET by default). GraphQL sources always POST. */
    method: import("convex/values").VUnion<"GET" | "POST" | undefined, [import("convex/values").VLiteral<"GET", "required">, import("convex/values").VLiteral<"POST", "required">], "optional", never>;
    /** REST: the path and query string after the source's base URL; values are URL-encoded. */
    path: import("convex/values").VString<string | undefined, "optional">;
    /** REST POST: the JSON body, as a template (see `renderJsonTemplate`). */
    body: import("convex/values").VString<string | undefined, "optional">;
    /** GraphQL: the query document sent to the source. */
    query: import("convex/values").VString<string | undefined, "optional">;
    /** GraphQL: the variables object, as a JSON template. */
    variables: import("convex/values").VString<string | undefined, "optional">;
    /**
     * Where the value sits in the response (GraphQL: in `data`): a dot path where `[]` maps over
     * a list, e.g. `products.edges[].node`. Empty: the whole response.
     */
    resultPath: import("convex/values").VString<string | undefined, "optional">;
}, "required", "body" | "method" | "path" | "query" | "resultPath" | "variables">;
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
export declare function isExternalReferenceValue(value: unknown): value is ExternalReferenceValue;
/** The variable paths a template uses, e.g. `["doc.slug", "locale"]`. */
export declare function templateVariables(template: string): string[];
/** The value at a dot path of `vars` (`doc.seo.title`), or undefined. */
export declare function lookupVariable(vars: Record<string, unknown>, path: string): unknown;
/**
 * Fills a text template (a URL path, a header value): each `{{path}}` becomes the variable's
 * text, passed through `encode` (URL paths use encodeURIComponent); a missing variable is "".
 */
export declare function renderTemplate(template: string, vars: Record<string, unknown>, encode?: (text: string) => string): string;
/**
 * Fills a JSON template (GraphQL variables, a REST body) and parses it. A placeholder that is a
 * whole JSON string, `"{{doc.price}}"`, becomes the variable's JSON value with its type (null
 * when missing); any other placeholder becomes JSON-escaped text, so it works inside a string
 * and, for numbers and booleans, as a bare value. Throws when the result isn't JSON.
 */
export declare function renderJsonTemplate(template: string, vars: Record<string, unknown>): unknown;
/**
 * The part of a response a result path names: dot-separated keys, where a key ending in `[]`
 * maps the rest of the path over a list (`products.edges[].node`). Missing parts give null.
 */
export declare function pickPath(value: unknown, path: string | undefined): unknown;
/** The templates of a request whose placeholders are filled in (the query document isn't). */
export declare function requestTemplates(request: RemoteRequest): string[];
/**
 * Problems with a request's templates: unknown variable roots (`allowed`, e.g. `doc`,
 * `locale`), and JSON templates that don't parse once filled in.
 */
export declare function requestProblems(request: RemoteRequest, allowed: readonly string[]): string[];
/**
 * Problems with a field's remote config (applyOps' invariants). Whether the source and its type
 * exist is the backend's check: remote sources aren't part of the schema snapshot.
 */
export declare function remoteFieldProblems(model: ModelDef, field: FieldDef): string[];
