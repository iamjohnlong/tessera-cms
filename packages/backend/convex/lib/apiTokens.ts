import type { Doc } from "../_generated/dataModel";
import type { DatabaseReader, QueryCtx } from "../_generated/server";
import { rlsOf } from "./rls";

/** Tokens look like `tsr_` + 43 base64url characters (256 random bits). */
export const TOKEN_PREFIX = "tsr_";
/** The first characters of a token, stored in clear to find its row and shown in the Studio. */
export const TOKEN_LOOKUP_LENGTH = 12;

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** A random secret: `prefix` + 43 base64url characters (256 random bits). */
export function generateSecret(prefix: string): string {
  // 64 symbols, so each random byte maps to one without bias.
  const bytes = crypto.getRandomValues(new Uint8Array(43));
  return prefix + Array.from(bytes, (byte) => ALPHABET[byte % 64]).join("");
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** `lastUsedAt` is kept to the minute, so most requests read a token without writing it. */
export const isLastUseStale = (token: Doc<"apiTokens">, now = Date.now()) =>
  (token.lastUsedAt ?? 0) < now - 60_000;

/**
 * The token's row when the secret matches, it hasn't expired and its project still exists. In a
 * wrapped function (lib/functions.ts) a valid token also lets the call reach its project's rows.
 */
export function authenticateToken(ctx: QueryCtx, token: string): Promise<Doc<"apiTokens"> | null> {
  return rlsOf(ctx)?.authenticateToken(token) ?? findToken(ctx.db, token);
}

/** `authenticateToken`'s lookup, on any database reader. */
export async function findToken(
  db: DatabaseReader,
  token: string,
): Promise<Doc<"apiTokens"> | null> {
  if (!token.startsWith(TOKEN_PREFIX) || token.length <= TOKEN_LOOKUP_LENGTH) return null;
  const candidates = await db
    .query("apiTokens")
    .withIndex("by_prefix", (q) => q.eq("prefix", token.slice(0, TOKEN_LOOKUP_LENGTH)))
    .take(10);
  if (candidates.length === 0) return null;
  const hash = await hashToken(token);
  const row = candidates.find((candidate) => candidate.hash === hash);
  if (!row) return null;
  if (row.expiresAt !== undefined && row.expiresAt <= Date.now()) return null;
  if (!(await db.get(row.projectId))) return null;
  return row;
}
