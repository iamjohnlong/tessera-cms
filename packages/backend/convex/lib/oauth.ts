import type { Permission } from "@zelto/core";
import { type FetchedResponse, type Outbound, RemoteFetchError, safeFetch } from "./remoteFetch";

/**
 * OAuth for the MCP server (AI-04, docs/MCP.md), per the MCP authorization spec (2026-07-28):
 * OAuth 2.1 with PKCE (S256), protected resource metadata (RFC 9728), authorization server
 * metadata (RFC 8414), resource indicators (RFC 8707), `iss` in authorization responses
 * (RFC 9207), client ID metadata documents (CIMD) and, for clients that still use it, dynamic
 * client registration (RFC 7591). The deployment is its own authorization server; people
 * approve access on the Studio's consent page (`/oauth/authorize`), and the access tokens are
 * API tokens (`apiTokens.oauth`) that work at `/mcp` only.
 */

/** Where the deployment serves HTTP actions: the issuer and the MCP server's origin. */
export const siteUrl = () =>
  (process.env.CONVEX_SITE_URL ?? "http://127.0.0.1:3211").replace(/\/+$/, "");
/** The Studio, which shows the consent page. */
export const studioUrl = () =>
  (process.env.SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
/** The MCP server's canonical URI, the `resource` its tokens are for. */
export const mcpResource = () => `${siteUrl()}/mcp`;
export const resourceMetadataUrl = () => `${siteUrl()}/.well-known/oauth-protected-resource/mcp`;

export const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000;
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const CODE_TTL_MS = 5 * 60 * 1000;
/** Metadata documents are fetched again after this long. */
export const CLIENT_METADATA_TTL_MS = 60 * 60 * 1000;
/** Refresh tokens look like `zltr_` + 43 characters; they don't authenticate API calls. */
export const REFRESH_PREFIX = "zltr_";
/** Whether `secret` looks like a refresh token, new or issued before the rename (`tsrr_`). */
export const isRefreshShaped = (secret: string) =>
  secret.startsWith(REFRESH_PREFIX) || secret.startsWith("tsrr_");
export const REFRESH_LOOKUP_LENGTH = 13;

const CONTENT_WRITE: Permission[] = [
  "content:read",
  "content:create",
  "content:update",
  "content:delete",
  "content:publish",
];

/**
 * The access levels a person grants, broadest last. Each implies the ones before it; the token
 * gets the level's permissions the person holds themselves.
 */
export const OAUTH_SCOPES: Record<
  string,
  { label: string; description: string; permissions: Permission[] }
> = {
  "content:read": {
    label: "Read content",
    description: "Read the schema, entries, assets and releases.",
    permissions: ["content:read"],
  },
  "content:write": {
    label: "Edit content",
    description: "Also create, change, publish and delete entries, assets and releases.",
    permissions: CONTENT_WRITE,
  },
  "schema:write": {
    label: "Manage schema",
    description: "Also propose schema changes, which a person reviews and applies.",
    permissions: [...CONTENT_WRITE, "schema:write"],
  },
};
export const SCOPE_ORDER = ["content:read", "content:write", "schema:write"] as const;
export type OAuthScope = (typeof SCOPE_ORDER)[number];

export const isOAuthScope = (value: string): value is OAuthScope =>
  SCOPE_ORDER.some((scope) => scope === value);

/** The broadest known level a `scope` parameter asks for; read when it names none. */
export function requestedLevel(scope: string | null | undefined): OAuthScope {
  const asked = (scope ?? "").split(/\s+/);
  return [...SCOPE_ORDER].reverse().find((level) => asked.includes(level)) ?? "content:read";
}

/** The narrowest level that has `permission`: what a 403 `insufficient_scope` asks for. */
export function scopeFor(permission: string): OAuthScope {
  return (
    SCOPE_ORDER.find((level) =>
      OAUTH_SCOPES[level]?.permissions.some((held) => held === permission),
    ) ?? "schema:write"
  );
}

/** A URI in the form RFC 8707 compares: lowercase scheme and host, no trailing slash. */
export function canonicalResource(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.hash) return null;
    return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, "")}${url.search}`.toLowerCase();
  } catch {
    return null;
  }
}

/** Whether `resource` (absent: this server) names the MCP server. */
export const isMcpResource = (resource: string | null | undefined) =>
  !resource || canonicalResource(resource) === canonicalResource(mcpResource());

const LOOPBACK_HOSTS: Record<string, true> = { localhost: true, "127.0.0.1": true, "[::1]": true };
/** Schemes a redirect may never use. */
const UNSAFE_SCHEMES: Record<string, true> = {
  "javascript:": true,
  "data:": true,
  "vbscript:": true,
  "file:": true,
  "blob:": true,
  "about:": true,
};

/**
 * Why a redirect URI can't be registered, or null when it can: https, http on a loopback
 * address (RFC 8252 native apps), or a private-use scheme like `cursor://`. No fragments.
 */
export function redirectUriProblem(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return `"${value}" isn't a URL`;
  }
  if (url.hash) return "A redirect URI can't have a fragment";
  if (UNSAFE_SCHEMES[url.protocol]) return `A redirect URI can't use ${url.protocol}`;
  if (url.protocol === "http:" && !LOOPBACK_HOSTS[url.hostname]) {
    return "Plain http is only allowed for localhost redirects";
  }
  return null;
}

/**
 * Whether `uri` is one of the client's redirect URIs: exactly, or for a loopback one on any
 * port (OAuth 2.1: native apps pick a free port when they start).
 */
export function redirectAllowed(registered: readonly string[], uri: string): boolean {
  if (registered.includes(uri)) return true;
  let asked: URL;
  try {
    asked = new URL(uri);
  } catch {
    return false;
  }
  if (asked.protocol !== "http:" || !LOOPBACK_HOSTS[asked.hostname]) return false;
  return registered.some((candidate) => {
    try {
      const known = new URL(candidate);
      return (
        known.protocol === "http:" &&
        known.hostname === asked.hostname &&
        known.pathname === asked.pathname &&
        known.search === asked.search
      );
    } catch {
      return false;
    }
  });
}

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

/** The S256 code challenge of a PKCE code verifier (RFC 7636). */
export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

/** RFC 7636: 43 to 128 characters of [A-Za-z0-9-._~]. */
export const VERIFIER_PATTERN = /^[A-Za-z0-9\-._~]{43,128}$/;
export const CHALLENGE_PATTERN = /^[A-Za-z0-9\-_]{43}$/;

/** Whether a client id is a client ID metadata document's URL: https with a path. */
export function isMetadataClientId(clientId: string): boolean {
  try {
    const url = new URL(clientId);
    return url.protocol === "https:" && url.pathname !== "/" && !url.hash;
  } catch {
    return false;
  }
}

/** RFC 9728: what the MCP server is and where its authorization server is. */
export const protectedResourceMetadata = () => ({
  resource: mcpResource(),
  authorization_servers: [siteUrl()],
  scopes_supported: [...SCOPE_ORDER],
  bearer_methods_supported: ["header"],
  resource_name: "Zelto CMS",
  resource_documentation: "https://github.com/zelto/zelto/blob/main/docs/MCP.md",
});

/** RFC 8414: the authorization server's endpoints and what it supports. */
export const authorizationServerMetadata = () => {
  const site = siteUrl();
  return {
    issuer: site,
    authorization_endpoint: `${site}/oauth/authorize`,
    token_endpoint: `${site}/oauth/token`,
    registration_endpoint: `${site}/oauth/register`,
    revocation_endpoint: `${site}/oauth/revoke`,
    scopes_supported: [...SCOPE_ORDER],
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };
};

/** The `WWW-Authenticate` challenge of a 401 (or, with `error`, a 403) from `/mcp`. */
export function bearerChallenge(args: { scope: string; error?: string; description?: string }) {
  const parts = [
    ...(args.error ? [`error="${args.error}"`] : []),
    `scope="${args.scope}"`,
    `resource_metadata="${resourceMetadataUrl()}"`,
    ...(args.description ? [`error_description="${args.description.replace(/"/g, "'")}"`] : []),
  ];
  return `Bearer ${parts.join(", ")}`;
}

export interface ClientMetadata {
  clientName: string;
  clientUri?: string | undefined;
  logoUri?: string | undefined;
  redirectUris: string[];
}

const shortText = (value: unknown, max: number) =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
const httpsUrl = (value: unknown) => {
  const text = shortText(value, 2000);
  if (!text) return undefined;
  try {
    return new URL(text).protocol === "https:" ? text : undefined;
  } catch {
    return undefined;
  }
};

/**
 * Client metadata (RFC 7591 names) read from a registration request or a metadata document:
 * a name and 1–10 redirect URIs. Throws a message for the client when it's not acceptable.
 */
export function parseClientMetadata(body: unknown): ClientMetadata {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new Error("Send client metadata as a JSON object");
  }
  const record: Record<string, unknown> = Object.fromEntries(Object.entries(body));
  const uris = record.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10) {
    throw new Error("redirect_uris must list 1 to 10 redirect URIs");
  }
  const redirectUris: string[] = [];
  for (const uri of uris) {
    if (typeof uri !== "string" || uri.length > 2000) throw new Error("Invalid redirect URI");
    const problem = redirectUriProblem(uri);
    if (problem) throw new Error(problem);
    redirectUris.push(uri);
  }
  const method = record.token_endpoint_auth_method;
  if (method !== undefined && method !== "none") {
    // Public clients only: PKCE protects the code, and there's no secret to keep.
    throw new Error('Only public clients are supported: token_endpoint_auth_method "none"');
  }
  return {
    clientName: shortText(record.client_name, 100) ?? "Unnamed MCP client",
    clientUri: httpsUrl(record.client_uri),
    logoUri: httpsUrl(record.logo_uri),
    redirectUris,
  };
}

/** Largest metadata document read. */
const MAX_METADATA_BYTES = 16 * 1024;

/**
 * Fetches and checks a client ID metadata document: its `client_id` must be its own URL. The
 * URL is the client's to choose, so only https is fetched, through the SSRF guard
 * (lib/remoteFetch.ts), without redirects, with a timeout and a size cap.
 */
export async function fetchClientMetadata(
  ctx: Outbound,
  clientId: string,
): Promise<ClientMetadata> {
  if (!isMetadataClientId(clientId)) throw new Error("The client id isn't an https URL");
  let response: FetchedResponse;
  try {
    response = await safeFetch(
      ctx,
      clientId,
      { method: "GET", headers: { Accept: "application/json" } },
      { timeoutMs: 5_000, maxBytes: MAX_METADATA_BYTES, followRedirects: false },
    );
  } catch (error) {
    if (error instanceof RemoteFetchError && error.code === "REMOTE_TOO_LARGE") {
      throw new Error("The client's metadata is too large");
    }
    throw new Error("The client's metadata document couldn't be fetched");
  }
  if (response.status !== 200) {
    throw new Error(`The client's metadata document answered ${response.status}`);
  }
  const { text } = response;
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error("The client's metadata document isn't JSON");
  }
  if (
    typeof body !== "object" ||
    body === null ||
    !("client_id" in body) ||
    body.client_id !== clientId
  ) {
    throw new Error("The metadata document's client_id isn't its own URL");
  }
  return parseClientMetadata(body);
}
