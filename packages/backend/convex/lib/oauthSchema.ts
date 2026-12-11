import { defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * MCP OAuth (AI-04, docs/MCP.md): the clients that asked for access and the authorization codes
 * people granted them. The tokens themselves are API tokens (`apiTokens.oauth`, `oauthGrantV`).
 */

/** What an API token issued through OAuth carries: the grant behind it and its refresh token. */
export const oauthGrantV = v.object({
  /** The client's id: one registered here (`mcp_…`) or a metadata document URL. */
  clientId: v.string(),
  clientName: v.string(),
  /** The person who approved it; the token never has more than they do. */
  userId: v.string(),
  /** The access level granted (lib/oauth.ts `OAUTH_SCOPES`), space separated. */
  scope: v.string(),
  /** The MCP server the token is for (RFC 8707); it's refused anywhere else. */
  resource: v.string(),
  /** The refresh token's first characters, to find its row, and its SHA-256 hash. */
  refreshPrefix: v.string(),
  refreshHash: v.string(),
  /** When the grant ends: the refresh token stops working and the token is gone. */
  refreshExpiresAt: v.number(),
  /**
   * The hashes of the last refresh tokens this grant rotated away from (newest first, at most
   * 5). They share `refreshPrefix`; presenting one again means a copy is out there, so the
   * whole grant is revoked (OAuth 2.1 refresh token reuse detection).
   */
  retiredRefreshHashes: v.optional(v.array(v.string())),
});

export const oauthTables = {
  oauthClients: defineTable({
    clientId: v.string(),
    /** `registered` through `POST /oauth/register` (RFC 7591), or a metadata document (CIMD). */
    kind: v.union(v.literal("registered"), v.literal("metadataDocument")),
    clientName: v.string(),
    clientUri: v.optional(v.string()),
    logoUri: v.optional(v.string()),
    redirectUris: v.array(v.string()),
    /** When a metadata document was last fetched; it's fetched again after an hour. */
    fetchedAt: v.optional(v.number()),
  }).index("by_client_id", ["clientId"]),

  /** Authorization codes, single use and short-lived; only the SHA-256 of a code is stored. */
  oauthCodes: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    codeHash: v.string(),
    clientId: v.string(),
    redirectUri: v.string(),
    /** PKCE (S256 only). */
    codeChallenge: v.string(),
    scope: v.string(),
    resource: v.string(),
    userId: v.string(),
    expiresAt: v.number(),
  })
    .index("by_hash", ["codeHash"])
    .index("by_expiry", ["expiresAt"]),
};
