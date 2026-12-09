import { getAuthUserId } from "@convex-dev/auth/server";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { fail } from "./errors";
import { rlsOf } from "./rls";

/**
 * The only place that reads the caller's identity. Convex Auth 2.x access tokens identify a
 * session; `getAuthUserId` resolves it to the user and returns null once the session is gone.
 */
export async function requireUserId(ctx: QueryCtx | MutationCtx): Promise<string> {
  const userId = await currentUserId(ctx);
  if (userId === null) fail("UNAUTHENTICATED", "Sign in to continue");
  return userId;
}

/**
 * The caller's user id, or null when signed out (sign-in callbacks use it to link accounts).
 * Wrapped functions (lib/functions.ts) resolve it once per call.
 */
export async function currentUserId(ctx: QueryCtx | MutationCtx): Promise<string | null> {
  return await (rlsOf(ctx)?.userId() ?? getAuthUserId(ctx));
}
