import type { TokenBundle } from "@convex-dev/auth";
import type { AuthCore } from "@convex-dev/auth/server";
import type { FunctionReference, RegisteredMutation } from "convex/server";
import { type VString, v } from "convex/values";
import { components, internal } from "../_generated/api";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { hashToken } from "./apiTokens";
import { ensureInstanceMember, instanceAudit, instanceMember } from "./directory";
import { fail } from "./errors";
import { emailDomain } from "./oidc";

/**
 * Enterprise SSO as a Convex Auth sign-in method (docs/SSO.md).
 *
 * Convex Auth 2.1.0 ships no public generic OIDC method: `methods/oauth` is internal and its
 * provider catalog is fixed at deploy time, while Tessera's connection is configured in the
 * Studio. So the OIDC protocol lives in lib/oidc.ts and the callback route (lib/ssoHttp.ts),
 * and only the last step goes through Convex Auth: the core's method binding (`bindMethod`,
 * the API every built-in method uses) gives `completeSignUp`/`completeSignIn`, which run the
 * app's user callbacks (users.ts) and mint the session. Tessera never signs tokens itself.
 */

export const METHOD_NAME = "sso";

/** The `purpose` the client secret is sealed under (lib/secrets.ts). */
export const SECRET_PURPOSE = "sso-client-secret";

/** The OIDC redirect URI: the deployment's HTTP actions origin (lib/ssoHttp.ts). */
export function callbackUrl(): string {
  const site = process.env.CONVEX_SITE_URL ?? "http://127.0.0.1:3211";
  return `${site.replace(/\/+$/, "")}/sso/oidc/callback`;
}
/** What the user callbacks receive as `method.profile`. */
export const ssoProfileV = v.object({
  id: v.string(),
  issuer: v.string(),
  email: v.string(),
  emailVerified: v.boolean(),
  name: v.optional(v.string()),
  username: v.optional(v.string()),
});
type SsoProfile = typeof ssoProfileV.type;

const signInResultV = v.union(
  v.object({
    status: v.literal("complete"),
    tokens: v.object({
      accessToken: v.string(),
      refreshToken: v.string(),
      refreshTokenExpiresAt: v.number(),
      userId: v.string(),
    }),
  }),
  v.object({ status: v.literal("error"), userError: v.object({ error: v.string() }) }),
);
type SignInResult = typeof signInResultV.type;

/** The helpers Convex Auth's core puts on `ctx.convexAuth` in a bound method's mutations. */
interface BoundHelpers {
  completeSignUp(args: { profile: SsoProfile; authenticatedBy: object }): Promise<TokenBundle>;
  completeSignIn(args: {
    userId: string;
    profile: SsoProfile;
    authenticatedBy: object;
  }): Promise<TokenBundle>;
}

type CompleteArgs = { code: string; state: string };

/**
 * `AuthCore.bindMethod`, which the package's public typings leave out (it is marked internal
 * until custom methods are stable). Typed here for the one mutation SSO builds with it.
 */
interface MethodBinding {
  bindMethod(options: {
    name: typeof METHOD_NAME;
    createUser: FunctionReference<"mutation", "internal">;
    onSignIn?: FunctionReference<"mutation", "internal">;
  }): {
    authMutation(fn: {
      args: { code: VString; state: VString };
      returns: typeof signInResultV;
      handler: (
        ctx: MutationCtx & { convexAuth: BoundHelpers },
        args: CompleteArgs,
      ) => Promise<SignInResult>;
    }): RegisteredMutation<"public", CompleteArgs, Promise<SignInResult>>;
  };
}

function hasMethodBinding(core: AuthCore): core is AuthCore & MethodBinding {
  return typeof (core as Partial<MethodBinding>).bindMethod === "function";
}

/** Sets up the SSO method on Convex Auth's core, like the built-in `setup…` functions. */
export function setupSso(core: AuthCore) {
  if (!hasMethodBinding(core)) {
    throw new Error("This @convex-dev/auth version has no method binding; see docs/SSO.md");
  }
  return {
    attachUserCallbacks(callbacks: {
      createUser: FunctionReference<"mutation", "internal">;
      onSignIn?: FunctionReference<"mutation", "internal">;
    }) {
      const { authMutation } = core.bindMethod({ name: METHOD_NAME, ...callbacks });
      /**
       * Finishes an SSO sign-in: the Studio presents the one-time code the callback route put
       * in its URL and the state this tab kept since `sso.start`. Links the IdP account to its
       * Tessera user (by IdP subject, else by verified email, else SCIM's email), or creates
       * one just in time, then mints the session.
       */
      const completeSignInWithSso = authMutation({
        args: { code: v.string(), state: v.string() },
        returns: signInResultV,
        handler: async (ctx, { code, state }) => {
          const error = (code: string): SignInResult => ({
            status: "error",
            userError: { error: code },
          });
          const ticketHash = await hashToken(code);
          const request = await ctx.db
            .query("ssoAuthRequests")
            .withIndex("by_ticket", (q) => q.eq("ticketHash", ticketHash))
            .unique();
          if (!request?.identity || request.stateHash !== (await hashToken(state))) {
            return error("INVALID_CODE");
          }
          await ctx.db.delete(request._id);
          if (request.expiresAt < Date.now()) return error("EXPIRED");
          const connection = await ctx.db.get(request.connectionId);
          if (!connection?.enabled) return error("SSO_NOT_CONFIGURED");

          const { identity } = request;
          const profile: SsoProfile = {
            id: `${connection.issuer}#${identity.subject}`,
            issuer: connection.issuer,
            email: identity.email,
            emailVerified: true,
            ...(identity.name ? { name: identity.name } : {}),
            ...(identity.username ? { username: identity.username } : {}),
          };
          const account = await ctx.db
            .query("ssoAccounts")
            .withIndex("by_subject", (q) =>
              q.eq("connectionId", connection._id).eq("subject", identity.subject),
            )
            .unique();
          const known =
            account?.userId ??
            (
              await ctx.db
                .query("authIdentities")
                .withIndex("by_email", (q) => q.eq("email", identity.email))
                .first()
            )?.userId ??
            (
              await ctx.db
                .query("scimUsers")
                .withIndex("by_email", (q) => q.eq("email", identity.email))
                .first()
            )?.userId;

          let tokens: TokenBundle;
          if (known) {
            const member = await instanceMember(ctx, known);
            if (member?.deactivatedAt !== undefined) return error("ACCOUNT_DEACTIVATED");
            tokens = await ctx.convexAuth.completeSignIn({
              userId: known,
              profile,
              authenticatedBy: components.auth,
            });
          } else {
            tokens = await ctx.convexAuth.completeSignUp({
              profile,
              authenticatedBy: components.auth,
            });
          }
          const userId = tokens.userId;
          if (!account) {
            await ctx.db.insert("ssoAccounts", {
              connectionId: connection._id,
              subject: identity.subject,
              userId,
              email: identity.email,
            });
          } else if (account.email !== identity.email) {
            await ctx.db.patch(account._id, { email: identity.email });
          }
          const isNew = (await instanceMember(ctx, userId)) === null;
          await ensureInstanceMember(ctx, userId, connection.defaultRole);
          await instanceAudit(ctx, {
            actorId: userId,
            action: isNew ? "user.provision" : "sso.signIn",
            targetType: "user",
            targetId: userId,
            details: { connection: connection.name, email: identity.email, source: "sso" },
          });
          return { status: "complete", tokens };
        },
      });
      return { completeSignInWithSso };
    },
  };
}

/** The enabled connection that signs in `domain`, if any. */
export async function connectionForDomain(ctx: QueryCtx, domain: string) {
  const connections = await ctx.db.query("ssoConnections").take(20);
  return (
    connections.find(
      (connection) => connection.enabled && connection.domains.includes(domain.toLowerCase()),
    ) ?? null
  );
}

/** The email addresses Tessera knows for a user: their username when it is one, verified emails. */
async function knownEmails(ctx: QueryCtx, userId: string, username: string | null) {
  const emails = new Set<string>();
  if (username && emailDomain(username)) emails.add(username.toLowerCase());
  const identities = await ctx.db
    .query("authIdentities")
    .withIndex("by_user_method", (q) => q.eq("userId", userId))
    .collect();
  for (const identity of identities) if (identity.email) emails.add(identity.email);
  const scim = await ctx.db
    .query("scimUsers")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  for (const email of scim?.emails ?? []) emails.add(email.value.toLowerCase());
  return emails;
}

/**
 * Called by `users.onSignIn` for every sign-in of every method. Refuses deactivated users, and,
 * when a connection requires SSO for its domains, any other method for a user whose username
 * or known email is in one of them. Instance owners are exempt from the SSO requirement, so a
 * broken IdP can't lock the install out (docs/SSO.md).
 *
 * A brand-new username + password (or passkey) account has no username yet when this runs (the
 * method sets it after the session is minted), so `checkNewAccount` runs right after it.
 */
export async function assertSignInAllowed(
  ctx: MutationCtx,
  userId: string,
  method: string,
  attestedEmail: string | undefined,
): Promise<void> {
  const member = await instanceMember(ctx, userId);
  if (member?.deactivatedAt !== undefined) {
    fail("FORBIDDEN", "This account is deactivated. Ask an administrator to reactivate it.", {
      reason: "ACCOUNT_DEACTIVATED",
    });
  }
  if (method === METHOD_NAME || member?.role === "owner") return;
  const enforced = (await ctx.db.query("ssoConnections").take(20))
    .filter((connection) => connection.enabled && connection.requireSso)
    .flatMap((connection) => connection.domains);
  if (enforced.length === 0) return;
  const username = await ctx.runQuery(components.authUsername.public.getUsername, { userId });
  if (username === null && (method === "usernamePassword" || method === "usernamePasskey")) {
    await ctx.scheduler.runAfter(0, internal.sso.checkNewAccount, { userId });
    return;
  }
  const emails = await knownEmails(ctx, userId, username);
  if (attestedEmail) emails.add(attestedEmail);
  for (const email of emails) {
    const domain = emailDomain(email);
    if (domain && enforced.includes(domain)) {
      fail("FORBIDDEN", `${domain} accounts sign in with single sign-on (“Sign in with SSO”).`, {
        reason: "SSO_REQUIRED",
        domain,
      });
    }
  }
}

/**
 * After a username sign-up: when the new username is an address in a domain that requires SSO,
 * end the account's sessions (its next sign-in is refused by `assertSignInAllowed`).
 */
export async function enforceOnNewAccount(ctx: MutationCtx, userId: string): Promise<void> {
  const enforced = (await ctx.db.query("ssoConnections").take(20))
    .filter((connection) => connection.enabled && connection.requireSso)
    .flatMap((connection) => connection.domains);
  const username = await ctx.runQuery(components.authUsername.public.getUsername, { userId });
  const domain = username ? emailDomain(username) : null;
  if (!domain || !enforced.includes(domain)) return;
  const sessions = await ctx.runQuery(components.auth.public.listSessions, { userId });
  await ctx.runMutation(components.auth.public.revokeSessions, {
    sessionIds: sessions.map((session) => session.sessionId),
  });
}
