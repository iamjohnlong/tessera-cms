import { setupApple } from "@convex-dev/auth/methods/apple/server";
import { setupDiscord } from "@convex-dev/auth/methods/discord/server";
import { setupEmailMagicLink } from "@convex-dev/auth/methods/email-magic-link/server";
import { setupGithub } from "@convex-dev/auth/methods/github/server";
import { setupGoogle } from "@convex-dev/auth/methods/google/server";
import { setupUsernamePasskey } from "@convex-dev/auth/methods/username-passkey/server";
import { setupUsernamePassword } from "@convex-dev/auth/methods/username-password/server";
import { setupConvexAuth } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import { requireUserId } from "./lib/auth";
import { mutation, query, unguardedQuery } from "./lib/functions";
import { setupSso } from "./lib/sso";

/**
 * Sign-in methods (docs/AUTH.md). Username + password and passkeys are always on; OAuth
 * providers and email links are on when their env vars are set on the deployment (`methods`
 * tells the sign-in page which). `SITE_URL` is the Studio's origin: OAuth may only return
 * there, email links land there, and passkeys are bound to its host.
 */
const SITE_URL = new URL(process.env.SITE_URL ?? "http://localhost:3000");
const callbacks = { createUser: internal.users.createUser, onSignIn: internal.users.onSignIn };
const oauthOptions = { allowedRedirectOrigins: [SITE_URL.origin] };

const auth = setupConvexAuth({ component: components.auth });
export const { signOut, refreshSession, isAuthenticated } = auth;

export const { signUpWithUsernamePassword, signInWithUsernamePassword, changePassword } =
  setupUsernamePassword(auth, {
    component: components.authPassword,
    usernameComponent: components.authUsername,
  }).attachUserCallbacks(callbacks);

export const {
  startSignInWithUsernamePasskey,
  startAutofillSignInWithUsernamePasskey,
  finishSignUpWithUsernamePasskey,
  finishSignInWithUsernamePasskey,
  listPasskeys,
  renamePasskey,
  startAddPasskey,
  verifyAddPasskey,
  finishAddPasskey,
  startRemovePasskey,
  finishRemovePasskey,
} = setupUsernamePasskey(auth, {
  component: components.authPasskey,
  usernameComponent: components.authUsername,
  rpId: SITE_URL.hostname,
  origin: SITE_URL.origin,
  rpName: "Tessera",
}).attachUserCallbacks(callbacks);

export const { startSignInWithGithub, completeSignInWithGithub } = setupGithub(auth, {
  component: components.authGithub,
  ...oauthOptions,
}).attachUserCallbacks(callbacks);

export const { startSignInWithGoogle, completeSignInWithGoogle } = setupGoogle(auth, {
  component: components.authGoogle,
  ...oauthOptions,
}).attachUserCallbacks(callbacks);

export const { startSignInWithDiscord, completeSignInWithDiscord } = setupDiscord(auth, {
  component: components.authDiscord,
  ...oauthOptions,
}).attachUserCallbacks(callbacks);

export const { startSignInWithApple, completeSignInWithApple } = setupApple(auth, {
  component: components.authApple,
  ...oauthOptions,
}).attachUserCallbacks(callbacks);

export const { sendEmailMagicLink, signInWithEmailMagicLink } = setupEmailMagicLink(auth, {
  component: components.authEmail,
  emailSender: {
    kind: "resend",
    sendEmail: components.resend.lib.sendEmail,
    apiKey: process.env.AUTH_RESEND_KEY ?? "",
    from: process.env.AUTH_EMAIL_FROM ?? "Tessera <auth@localhost>",
  },
  url: new URL("/sign-in", SITE_URL).toString(),
}).attachUserCallbacks(callbacks);

/** Enterprise SSO (OIDC), configured on the Organization page; see docs/SSO.md and lib/sso.ts. */
export const { completeSignInWithSso } = setupSso(auth).attachUserCallbacks(callbacks);

const methodsV = v.object({
  password: v.boolean(),
  passkey: v.boolean(),
  emailLink: v.boolean(),
  github: v.boolean(),
  google: v.boolean(),
  discord: v.boolean(),
  apple: v.boolean(),
  /** An enabled SSO connection exists; the sign-in page then asks for the email (`sso.lookup`). */
  sso: v.boolean(),
});

/** Which sign-in methods the deployment has configured. Public: the sign-in page reads it. */
export const methods = unguardedQuery({
  args: {},
  returns: methodsV,
  handler: async (ctx) => {
    const env = process.env;
    const connections = await ctx.db.query("ssoConnections").take(20);
    return {
      password: true,
      passkey: true,
      emailLink: Boolean(env.AUTH_RESEND_KEY && env.AUTH_EMAIL_FROM),
      github: Boolean(env.AUTH_GITHUB_ID && env.AUTH_GITHUB_SECRET),
      google: Boolean(env.AUTH_GOOGLE_ID && env.AUTH_GOOGLE_SECRET),
      discord: Boolean(env.AUTH_DISCORD_ID && env.AUTH_DISCORD_SECRET),
      apple: Boolean(
        env.AUTH_APPLE_ID &&
          env.AUTH_APPLE_TEAM_ID &&
          env.AUTH_APPLE_KEY_ID &&
          env.AUTH_APPLE_PRIVATE_KEY,
      ),
      sso: connections.some((connection) => connection.enabled),
    };
  },
});

/** The signed-in user's sign-in methods and passkeys, for the Account page. */
export const account = query({
  args: {},
  returns: v.object({
    username: v.union(v.string(), v.null()),
    hasPassword: v.boolean(),
    identities: v.array(
      v.object({
        method: v.string(),
        label: v.union(v.string(), v.null()),
        email: v.union(v.string(), v.null()),
        lastSignInAt: v.union(v.number(), v.null()),
      }),
    ),
    passkeys: v.array(
      v.object({
        passkeyId: v.string(),
        name: v.union(v.string(), v.null()),
        createdAt: v.number(),
      }),
    ),
  }),
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const [username, rows, passkeys] = await Promise.all([
      ctx.runQuery(components.authUsername.public.getUsername, { userId }),
      ctx.db
        .query("authIdentities")
        .withIndex("by_user_method", (q) => q.eq("userId", userId))
        .collect(),
      ctx.runQuery(components.authPasskey.registration.listPasskeys, { userId }),
    ]);
    const identities: {
      method: string;
      label: string | null;
      email: string | null;
      lastSignInAt: number | null;
    }[] = rows
      // Passkeys have their own list; the method shows while at least one is registered.
      .filter((row) => row.method !== "usernamePasskey" || passkeys.length > 0)
      .map((row) => ({
        method: row.method,
        label: row.label ?? null,
        email: row.email ?? null,
        lastSignInAt: row.lastSignInAt,
      }));
    // Accounts made before identities were recorded could only use username + password.
    if (rows.length === 0 && username !== null) {
      identities.push({
        method: "usernamePassword",
        label: username,
        email: null,
        lastSignInAt: null,
      });
    }
    return {
      username,
      hasPassword: identities.some((identity) => identity.method === "usernamePassword"),
      identities,
      passkeys: passkeys
        .map((passkey) => ({
          passkeyId: passkey.passkeyId,
          name: passkey.name ?? null,
          createdAt: passkey.createdAt,
        }))
        .sort((a, b) => b.createdAt - a.createdAt),
    };
  },
});

const passwordErrorV = v.object({ error: v.string(), retryAfterMs: v.optional(v.number()) });

/** Base64url without padding, the encoding of WebAuthn's JSON options. */
function base64url(buffer: ArrayBuffer): string {
  let binary = "";
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Starts adding a passkey for a user who confirms with their password. The library's
 * `startAddPasskey` confirms with an existing passkey, so it can't add a password user's first
 * one. Finish with `finishAddPasskey`, as for the library flow.
 */
export const startAddPasskeyWithPassword = mutation({
  args: { password: v.string() },
  returns: v.union(
    v.object({ success: v.literal(true), options: v.any() }),
    v.object({ success: v.literal(false), userError: passwordErrorV }),
  ),
  handler: async (ctx, { password }) => {
    const userId = await requireUserId(ctx);
    const verified = await ctx.runMutation(components.authPassword.public.verifyPassword, {
      userId,
      password,
    });
    if (!verified.success) return { success: false as const, userError: verified.userError };
    const [username, passkeys] = await Promise.all([
      ctx.runQuery(components.authUsername.public.getUsername, { userId }),
      ctx.runQuery(components.authPasskey.registration.listPasskeys, { userId }),
    ]);
    if (username === null) return { success: false as const, userError: { error: "NO_USERNAME" } };
    // The library's limit (MAX_PASSKEYS_PER_USER), which `finishAddPasskey` enforces too.
    if (passkeys.length >= 20) {
      return { success: false as const, userError: { error: "TOO_MANY_PASSKEYS" } };
    }
    const { challenge, userHandle, excludeCredentials } = await ctx.runMutation(
      components.authPasskey.registration.startRegistrationForExistingUser,
      { verifiedUserId: userId },
    );
    // Mirrors the library's registration options: a discoverable credential with user
    // verification, ES256 or RS256, no attestation and no extensions.
    return {
      success: true as const,
      options: {
        rp: { id: SITE_URL.hostname, name: "Tessera" },
        user: { id: base64url(userHandle), name: username, displayName: username },
        challenge: base64url(challenge),
        pubKeyCredParams: [
          { alg: -7, type: "public-key" as const },
          { alg: -257, type: "public-key" as const },
        ],
        timeout: 9 * 60 * 1000,
        excludeCredentials: excludeCredentials.map((credential) => ({
          id: base64url(credential.id),
          type: "public-key" as const,
          ...(credential.transports ? { transports: credential.transports } : {}),
        })),
        authenticatorSelection: {
          residentKey: "required" as const,
          requireResidentKey: true,
          userVerification: "required" as const,
        },
        attestation: "none" as const,
        extensions: {},
      },
    };
  },
});

/** Removes a passkey after the user confirms with their password (any passkey, even the last). */
export const removePasskeyWithPassword = mutation({
  args: { passkeyId: v.string(), password: v.string() },
  returns: v.union(
    v.object({ success: v.literal(true) }),
    v.object({ success: v.literal(false), userError: passwordErrorV }),
  ),
  handler: async (ctx, { passkeyId, password }) => {
    const userId = await requireUserId(ctx);
    const verified = await ctx.runMutation(components.authPassword.public.verifyPassword, {
      userId,
      password,
    });
    if (!verified.success) return { success: false as const, userError: verified.userError };
    const deleted = await ctx.runMutation(components.authPasskey.registration.deletePasskey, {
      userId,
      passkeyId,
    });
    return deleted.success
      ? { success: true as const }
      : { success: false as const, userError: deleted.userError };
  },
});
