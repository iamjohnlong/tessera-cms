import { vAppleProfile } from "@convex-dev/auth/methods/apple/server";
import { vDiscordProfile } from "@convex-dev/auth/methods/discord/server";
import { vGithubProfile } from "@convex-dev/auth/methods/github/server";
import { vGoogleProfile } from "@convex-dev/auth/methods/google/server";
import { type Infer, v } from "convex/values";
import { components } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { currentUserId } from "./lib/auth";
import { admitNewUser } from "./lib/signups";
import { assertSignInAllowed, ssoProfileV } from "./lib/sso";

/** Every sign-in method of convex/auth.ts, as Convex Auth passes it to the user callbacks. */
const methodV = v.union(
  v.object({ name: v.literal("usernamePassword"), profile: v.object({}) }),
  v.object({ name: v.literal("usernamePasskey"), profile: v.object({}) }),
  v.object({ name: v.literal("emailMagicLink"), profile: v.object({}) }),
  v.object({ name: v.literal("github"), profile: vGithubProfile }),
  v.object({ name: v.literal("google"), profile: vGoogleProfile }),
  v.object({ name: v.literal("discord"), profile: vDiscordProfile }),
  v.object({ name: v.literal("apple"), profile: vAppleProfile }),
  v.object({ name: v.literal("sso"), profile: ssoProfileV }),
);
type SignInMethod = Infer<typeof methodV>;

/** The provider-attested, verified email of an OAuth profile (lowercased), if any. */
function verifiedEmail(method: SignInMethod): string | undefined {
  if (!("emailVerified" in method.profile)) return undefined;
  const { email, emailVerified } = method.profile;
  return emailVerified && email ? email.trim().toLowerCase() : undefined;
}

/**
 * Called by Convex Auth the first time it sees an identity: a new username, passkey account,
 * OAuth account or email address. Returning an existing user links the identity to it:
 * - OAuth and email links started while signed in (Account page → Connect) link to the
 *   signed-in user;
 * - an OAuth account whose provider attests a verified email links to the user that already
 *   signed in with that verified email (another OAuth account or a magic link; every sign-in
 *   records it in `authIdentities`).
 * Otherwise a new user is created, when the sign-up policy allows it (lib/signups.ts): this is
 * where every method creates users, so none can bypass it. Membership (`instance.ensureMember`)
 * happens after sign-in, so the first user of the install becomes the owner whichever method
 * they use.
 */
export const createUser = internalMutation({
  args: { method: methodV },
  returns: v.id("users"),
  handler: async (ctx, { method }) => {
    if (method.name !== "usernamePassword" && method.name !== "usernamePasskey") {
      const signedIn = await currentUserId(ctx);
      if (signedIn) return signedIn as Id<"users">;
    }
    const email = verifiedEmail(method);
    if (email) {
      const known = await ctx.db
        .query("authIdentities")
        .withIndex("by_email", (q) => q.eq("email", email))
        .first();
      if (known) return known.userId as Id<"users">;
    }
    const invitationId = await admitNewUser(ctx, method.name);
    const userId = await ctx.db.insert("users", {});
    if (invitationId) await ctx.db.patch(invitationId, { signupUserId: userId });
    return userId;
  },
});

/**
 * Runs after every sign-in (including the first): records the method on the Account page and
 * gives accounts that came without a username (OAuth, magic link) one derived from the profile,
 * which members lists and passkeys need.
 */
export const onSignIn = internalMutation({
  args: { method: methodV, userId: v.id("users") },
  returns: v.null(),
  handler: async (ctx, { method, userId }) => {
    // Deactivated users, and SSO-only domains (docs/SSO.md), can't sign in.
    await assertSignInAllowed(ctx, userId, method.name, verifiedEmail(method));
    const username = await ctx.runQuery(components.authUsername.public.getUsername, { userId });
    const existing = await ctx.db
      .query("authIdentities")
      .withIndex("by_user_method", (q) => q.eq("userId", userId))
      .collect();
    const now = Date.now();
    // Accounts made before identities were recorded could only use username + password.
    if (existing.length === 0 && username !== null && method.name !== "usernamePassword") {
      await ctx.db.insert("authIdentities", {
        userId,
        method: "usernamePassword",
        label: username,
        lastSignInAt: now,
      });
    }

    let email = verifiedEmail(method);
    if (method.name === "emailMagicLink") {
      const primary = await ctx.runQuery(components.authEmail.verifiedEmails.getPrimaryEmail, {
        userId,
      });
      email = primary?.toLowerCase();
    }
    const accountId = "id" in method.profile ? method.profile.id : undefined;
    const label = profileLabel(method) ?? email ?? username ?? undefined;
    const row = existing.find(
      (identity) => identity.method === method.name && identity.accountId === accountId,
    );
    if (row) {
      await ctx.db.patch(row._id, { lastSignInAt: now, email, label });
    } else {
      await ctx.db.insert("authIdentities", {
        userId,
        method: method.name,
        accountId,
        email,
        label,
        lastSignInAt: now,
      });
    }

    if (username === null) {
      const base = (profileUsername(method) ?? email?.split("@")[0] ?? "")
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, "-")
        .replace(/^[-.]+|[-.]+$/g, "")
        .slice(0, 40);
      if (base) await claimUsername(ctx, userId, base);
    }
    return null;
  },
});

/** How the Account page names an OAuth account (its login or name). */
function profileLabel(method: SignInMethod): string | undefined {
  switch (method.name) {
    case "github":
      return method.profile.login;
    case "discord":
      return method.profile.username;
    case "google":
    case "apple":
      return method.profile.email ?? method.profile.name;
    case "sso":
      return method.profile.email;
    default:
      return undefined;
  }
}

function profileUsername(method: SignInMethod): string | undefined {
  switch (method.name) {
    case "github":
      return method.profile.login;
    case "discord":
      return method.profile.username;
    case "google":
    case "apple":
      return method.profile.name?.replace(/\s+/g, ".");
    case "sso":
      return method.profile.username?.split("@")[0];
    default:
      return undefined;
  }
}

/** Sets `base`, or `base-2`, `base-3`… when taken (random suffix after a few tries). */
async function claimUsername(ctx: MutationCtx, userId: string, base: string): Promise<void> {
  for (let attempt = 1; attempt <= 6; attempt++) {
    const username =
      attempt === 1
        ? base
        : attempt < 6
          ? `${base}-${attempt}`
          : `${base}-${crypto.randomUUID().slice(0, 8)}`;
    const result = await ctx.runMutation(components.authUsername.public.setUsername, {
      userId,
      username,
    });
    if (result.success) return;
  }
}
