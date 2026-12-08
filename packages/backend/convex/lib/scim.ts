/**
 * SCIM 2.0 protocol pieces (RFC 7643 schema, RFC 7644 protocol) that don't touch the database:
 * errors, filters, PATCH operations and the discovery documents. convex/scim.ts runs the
 * requests; lib/scimHttp.ts routes them. See docs/SSO.md for what Tessera supports.
 */

export const USER_SCHEMA = "urn:ietf:params:scim:schemas:core:2.0:User";
export const GROUP_SCHEMA = "urn:ietf:params:scim:schemas:core:2.0:Group";
export const LIST_SCHEMA = "urn:ietf:params:scim:api:messages:2.0:ListResponse";
export const PATCH_SCHEMA = "urn:ietf:params:scim:api:messages:2.0:PatchOp";
const ERROR_SCHEMA = "urn:ietf:params:scim:api:messages:2.0:Error";

/** A SCIM response: status and JSON body (null for 204). */
export interface ScimResponse {
  status: number;
  body: unknown;
}

/** A SCIM error response (RFC 7644 §3.12). Thrown by the handlers, rendered by the router. */
export class ScimError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly scimType?:
      | "invalidFilter"
      | "invalidSyntax"
      | "invalidPath"
      | "invalidValue"
      | "uniqueness"
      | "mutability"
      | "noTarget"
      | "tooMany",
  ) {
    super(message);
  }

  get body() {
    return {
      schemas: [ERROR_SCHEMA],
      status: String(this.status),
      ...(this.scimType ? { scimType: this.scimType } : {}),
      detail: this.message,
    };
  }
}

/** One `attribute eq "value"` comparison: the filters IdPs send to match accounts. */
export interface EqualityFilter {
  attribute: string;
  value: string;
}

/**
 * Parses a SCIM filter. Tessera supports a single equality test (`userName eq "jane@x.com"`,
 * `externalId eq "…"`, `emails.value eq "…"`, `displayName eq "…"`), which is what Okta, Entra
 * ID and OneLogin send; anything else is `invalidFilter`. Attribute names are case-insensitive.
 */
export function parseFilter(filter: string, attributes: string[]): EqualityFilter {
  const match = /^\s*([A-Za-z][\w.]*)\s+eq\s+"((?:[^"\\]|\\.)*)"\s*$/i.exec(filter);
  const attribute = attributes.find((name) => name.toLowerCase() === match?.[1]?.toLowerCase());
  if (!match || attribute === undefined) {
    throw new ScimError(
      400,
      `Unsupported filter. Use one of: ${attributes.map((name) => `${name} eq "…"`).join(", ")}`,
      "invalidFilter",
    );
  }
  return { attribute, value: (match[2] ?? "").replace(/\\(.)/g, "$1") };
}

/** `startIndex` (1-based) and `count` from the query string, within bounds. */
export function pageOf(params: URLSearchParams): { startIndex: number; count: number } {
  const startIndex = Math.max(1, Number.parseInt(params.get("startIndex") ?? "1", 10) || 1);
  const rawCount = Number.parseInt(params.get("count") ?? "100", 10);
  const count = Math.min(200, Math.max(0, Number.isNaN(rawCount) ? 100 : rawCount));
  return { startIndex, count };
}

export function listResponse(resources: unknown[], total: number, startIndex: number) {
  return {
    schemas: [LIST_SCHEMA],
    totalResults: total,
    startIndex,
    itemsPerPage: resources.length,
    Resources: resources,
  };
}

/** A PATCH operation, its `op` lowercased (Entra ID sends "Replace"). */
export interface PatchOperation {
  op: "add" | "replace" | "remove";
  path?: string;
  value?: unknown;
}

export function patchOperations(body: unknown): PatchOperation[] {
  const record = asRecord(body);
  const operations = record?.Operations ?? record?.operations;
  if (!Array.isArray(operations) || operations.length === 0) {
    throw new ScimError(400, "Send a PatchOp with Operations", "invalidSyntax");
  }
  return operations.map((raw) => {
    const operation = asRecord(raw);
    const op = String(operation?.op ?? "").toLowerCase();
    if (op !== "add" && op !== "replace" && op !== "remove") {
      throw new ScimError(400, `Unknown PATCH op "${String(operation?.op)}"`, "invalidSyntax");
    }
    const path = typeof operation?.path === "string" ? operation.path : undefined;
    return { op, ...(path ? { path } : {}), value: operation?.value };
  });
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** SCIM booleans; Entra ID sends `"True"`/`"False"` strings in PATCH values. */
export function scimBoolean(value: unknown, attribute: string): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string" && /^(true|false)$/i.test(value)) {
    return value.toLowerCase() === "true";
  }
  throw new ScimError(400, `${attribute} must be a boolean`, "invalidValue");
}

export function optionalString(value: unknown, attribute: string): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") {
    throw new ScimError(400, `${attribute} must be a string`, "invalidValue");
  }
  return value;
}

/** The `value`s of a multi-valued reference list such as Group `members`. */
export function memberValues(value: unknown): string[] {
  const items = Array.isArray(value) ? value : value === undefined ? [] : [value];
  return items.map((item) => {
    const id = asRecord(item)?.value;
    if (typeof id !== "string") {
      throw new ScimError(400, "Each member needs a value (a user id)", "invalidValue");
    }
    return id;
  });
}

/** `members[value eq "id"]`: the member a remove operation targets. */
export function memberFromPath(path: string): string | null {
  const match = /^members\[\s*value\s+eq\s+"([^"]+)"\s*\]$/i.exec(path.trim());
  return match?.[1] ?? null;
}

const TOP_LEVEL_USER = [
  "userName",
  "displayName",
  "externalId",
  "active",
  "name",
  "emails",
  "name.givenName",
  "name.familyName",
  "name.formatted",
];

/**
 * The canonical spelling of a User attribute path (`emails[type eq "work"].value` → emails), or
 * null for attributes Tessera doesn't keep (the enterprise extension, phone numbers…), which
 * PATCH ignores as IdPs expect.
 */
export function userPath(path: string): string | null {
  const simple = path.replace(/\[[^\]]*\]\.value$/i, "");
  return TOP_LEVEL_USER.find((name) => name.toLowerCase() === simple.toLowerCase()) ?? null;
}

export function serviceProviderConfig(baseUrl: string) {
  return {
    schemas: ["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
    patch: { supported: true },
    bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
    filter: { supported: true, maxResults: 200 },
    changePassword: { supported: false },
    sort: { supported: false },
    etag: { supported: false },
    authenticationSchemes: [
      {
        type: "oauthbearertoken",
        name: "Bearer token",
        description: "A SCIM token from the Studio's Organization page",
        primary: true,
      },
    ],
    meta: { resourceType: "ServiceProviderConfig", location: `${baseUrl}/ServiceProviderConfig` },
  };
}

export function resourceTypes(baseUrl: string) {
  return [
    {
      schemas: ["urn:ietf:params:scim:schemas:core:2.0:ResourceType"],
      id: "User",
      name: "User",
      endpoint: "/Users",
      schema: USER_SCHEMA,
      meta: { resourceType: "ResourceType", location: `${baseUrl}/ResourceTypes/User` },
    },
    {
      schemas: ["urn:ietf:params:scim:schemas:core:2.0:ResourceType"],
      id: "Group",
      name: "Group",
      endpoint: "/Groups",
      schema: GROUP_SCHEMA,
      meta: { resourceType: "ResourceType", location: `${baseUrl}/ResourceTypes/Group` },
    },
  ];
}

const attribute = (
  name: string,
  type: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> => ({
  name,
  type,
  multiValued: false,
  required: false,
  caseExact: false,
  mutability: "readWrite",
  returned: "default",
  uniqueness: "none",
  ...extra,
});

export function schemas(baseUrl: string) {
  return [
    {
      schemas: ["urn:ietf:params:scim:schemas:core:2.0:Schema"],
      id: USER_SCHEMA,
      name: "User",
      description: "A Tessera user",
      attributes: [
        attribute("userName", "string", { required: true, uniqueness: "server" }),
        attribute("name", "complex", {
          subAttributes: [
            attribute("formatted", "string"),
            attribute("givenName", "string"),
            attribute("familyName", "string"),
          ],
        }),
        attribute("displayName", "string"),
        attribute("emails", "complex", {
          multiValued: true,
          subAttributes: [
            attribute("value", "string"),
            attribute("type", "string"),
            attribute("primary", "boolean"),
          ],
        }),
        attribute("active", "boolean"),
        attribute("groups", "complex", { multiValued: true, mutability: "readOnly" }),
      ],
      meta: { resourceType: "Schema", location: `${baseUrl}/Schemas/${USER_SCHEMA}` },
    },
    {
      schemas: ["urn:ietf:params:scim:schemas:core:2.0:Schema"],
      id: GROUP_SCHEMA,
      name: "Group",
      description: "A group; tessera:<projectSlug>:<roleKey> grants that project role",
      attributes: [
        attribute("displayName", "string", { required: true, uniqueness: "server" }),
        attribute("members", "complex", {
          multiValued: true,
          subAttributes: [attribute("value", "string"), attribute("display", "string")],
        }),
      ],
      meta: { resourceType: "Schema", location: `${baseUrl}/Schemas/${GROUP_SCHEMA}` },
    },
  ];
}
