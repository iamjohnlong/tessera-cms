import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { hashToken } from "./apiTokens";
import { fail } from "./errors";
import type { SignupPolicy } from "./signupsSchema";

/**
 * The sign-up policy (docs/AUTH.md). A new user may be created only when one of these holds:
 * - the install has no user and no instance member yet (its first account becomes the owner);
 * - the sign-up presents a valid invitation (a `signupGrants` row, see convex/auth.ts);
 * - the policy is `open`;
 * - the account comes from SSO or SCIM, which the identity provider controls.
 * `users.createUser`, which every Convex Auth method calls to create a user, enforces it.
 */

export const INVITE_PREFIX = "inv_";

export async function signupPolicy(ctx: QueryCtx): Promise<SignupPolicy> {
  return (await ctx.db.query("instanceSettings").first())?.signups ?? "invite";
}

/** No account exists yet: the next one becomes the owner. */
export async function isFirstAccount(ctx: QueryCtx): Promise<boolean> {
  return (
    (await ctx.db.query("users").first()) === null &&
    (await ctx.db.query("instanceMembers").first()) === null
  );
}

/** An invitation by its link's secret; null when unknown (used, revoked or never issued). */
export async function invitationBySecret(
  ctx: QueryCtx,
  secret: string,
): Promise<Doc<"invitations"> | null> {
  if (!secret.startsWith(INVITE_PREFIX)) return null;
  const hash = await hashToken(secret);
  return await ctx.db
    .query("invitations")
    .withIndex("by_hash", (q) => q.eq("hash", hash))
    .unique();
}

/** An invitation that may still create an account: unexpired, and no account came from it. */
function canSignUp(invitation: Doc<"invitations"> | null): invitation is Doc<"invitations"> {
  return (
    invitation !== null &&
    invitation.expiresAt > Date.now() &&
    invitation.signupUserId === undefined
  );
}

/**
 * Records, for the sign-up mutation in progress, the invitation it presents (when it may still
 * create an account). The caller deletes the grant before returning, so it never commits.
 */
export async function grantSignup(
  ctx: MutationCtx,
  secret: string | undefined,
): Promise<Id<"signupGrants"> | null> {
  if (secret === undefined) return null;
  const invitation = await invitationBySecret(ctx, secret);
  if (!canSignUp(invitation)) return null;
  return await ctx.db.insert("signupGrants", { invitationId: invitation._id });
}

/** Refuses a sign-up the policy doesn't allow, the same way whatever the username or email. */
export async function assertSignupAllowed(ctx: QueryCtx, granted: boolean): Promise<void> {
  if (granted || (await isFirstAccount(ctx)) || (await signupPolicy(ctx)) === "open") return;
  fail(
    "SIGNUPS_CLOSED",
    "New accounts are created from an invitation. Ask a project admin to invite you, or for a new link if yours expired.",
  );
}

/**
 * The check `users.createUser` runs before inserting a user; returns the invitation the account
 * comes from, if any, so it can be marked as used for a sign-up.
 */
export async function admitNewUser(
  ctx: MutationCtx,
  method: string,
): Promise<Id<"invitations"> | null> {
  if (method === "sso") return null;
  const grant = await ctx.db.query("signupGrants").first();
  const invitation = grant ? await ctx.db.get(grant.invitationId) : null;
  const granted = canSignUp(invitation);
  await assertSignupAllowed(ctx, granted);
  return granted ? invitation._id : null;
}
