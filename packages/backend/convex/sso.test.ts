import { sessionIdentity } from "@convex-dev/auth/test";
import { exportJWK, type GenerateKeyPairResult, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  type Backend,
  errorCode,
  newBackend,
  setupProject,
  signUp,
  TEST_PASSWORD,
} from "../test/setup";
import { api } from "./_generated/api";

const ISSUER = "https://idp.example.test";
const CLIENT_ID = "tessera-client";
const CLIENT_SECRET = "s3cret-value";
const STUDIO = "http://localhost:3000";

type KeyPair = GenerateKeyPairResult;
let idpKey: KeyPair;
let otherKey: KeyPair;
/** What the stubbed token endpoint returns next. */
let nextIdToken = "";
/** The PKCE verifier the token endpoint received. */
let receivedVerifier: string | null = null;

beforeEach(async () => {
  vi.stubEnv("SITE_URL", STUDIO);
  vi.stubEnv("TESSERA_ENCRYPTION_KEY", "test-encryption-key-0123456789abcdef");
  idpKey ??= await generateKeyPair("RS256", { extractable: true });
  otherKey ??= await generateKeyPair("RS256", { extractable: true });
  const jwk = { ...(await exportJWK(idpKey.publicKey)), kid: "idp-key", alg: "RS256", use: "sig" };
  receivedVerifier = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url === `${ISSUER}/.well-known/openid-configuration`) {
        return Response.json({
          issuer: ISSUER,
          authorization_endpoint: `${ISSUER}/authorize`,
          token_endpoint: `${ISSUER}/token`,
          jwks_uri: `${ISSUER}/jwks`,
          token_endpoint_auth_methods_supported: ["client_secret_basic"],
        });
      }
      if (url === `${ISSUER}/jwks`) return Response.json({ keys: [jwk] });
      if (url === `${ISSUER}/token`) {
        const headers = new Headers(init?.headers);
        if (headers.get("Authorization") !== `Basic ${btoa(`${CLIENT_ID}:${CLIENT_SECRET}`)}`) {
          return Response.json({ error: "invalid_client" }, { status: 401 });
        }
        receivedVerifier = new URLSearchParams(String(init?.body)).get("code_verifier");
        return Response.json({ id_token: nextIdToken, token_type: "Bearer" });
      }
      return new Response("not found", { status: 404 });
    }),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function configure(t: Backend, overrides: { requireSso?: boolean } = {}) {
  const { owner, projectId } = await setupProject(t);
  await owner.action(api.sso.saveConnection, {
    name: "Example IdP",
    issuer: `${ISSUER}/`,
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    domains: ["Example.com"],
    defaultRole: "member",
    requireSso: overrides.requireSso ?? false,
    trustEmail: false,
    enabled: true,
  });
  return { owner, projectId };
}

interface IdTokenOptions {
  claims?: Record<string, unknown>;
  audience?: string;
  key?: KeyPair;
  nonce?: string;
}

/** Runs the redirect half of a sign-in: start, IdP (an id_token we sign), callback. */
async function callback(t: Backend, email: string, options: IdTokenOptions = {}) {
  const { redirect, state } = await t.mutation(api.sso.start, {
    email,
    redirectTo: `${STUDIO}/sign-in`,
  });
  const authorize = new URL(redirect);
  nextIdToken = await new SignJWT({
    email,
    email_verified: true,
    name: "Jane Doe",
    nonce: options.nonce ?? authorize.searchParams.get("nonce"),
    ...options.claims,
  })
    .setProtectedHeader({ alg: "RS256", kid: "idp-key" })
    .setIssuer(ISSUER)
    .setAudience(options.audience ?? CLIENT_ID)
    .setSubject(`sub-${email}`)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign((options.key ?? idpKey).privateKey);
  const response = await t.fetch(`/sso/oidc/callback?code=idp-code&state=${state}`);
  return { response, state, authorize };
}

/** A full sign-in; returns the result of `completeSignInWithSso`. */
async function signIn(t: Backend, email: string, options: IdTokenOptions = {}) {
  const { response, state } = await callback(t, email, options);
  const location = new URL(response.headers.get("Location") ?? "");
  const code = location.searchParams.get("convexAuthCode");
  if (!code) throw new Error(`callback failed: ${location.searchParams.get("convexAuthError")}`);
  return await t.mutation(api.auth.completeSignInWithSso, { code, state });
}

async function callbackError(t: Backend, email: string, options: IdTokenOptions) {
  const { response } = await callback(t, email, options);
  expect(response.status).toBe(302);
  return new URL(response.headers.get("Location") ?? "").searchParams.get("convexAuthError");
}

describe("SSO connection settings", () => {
  test("stores the client secret sealed and never returns it", async () => {
    const t = newBackend();
    const { owner } = await configure(t);
    const settings = await owner.query(api.sso.settings, {});
    expect(settings.connection).toMatchObject({
      issuer: ISSUER,
      clientId: CLIENT_ID,
      hasClientSecret: true,
      domains: ["example.com"],
    });
    expect(JSON.stringify(settings)).not.toContain(CLIENT_SECRET);
    const stored = await t.run(async (ctx) => ctx.db.query("ssoConnections").first());
    expect(stored?.clientSecret).toMatch(/^v1\./);
    expect(stored?.clientSecret).not.toContain(CLIENT_SECRET);
    expect(stored?.tokenEndpoint).toBe(`${ISSUER}/token`);
  });

  test("only instance owners configure SSO", async () => {
    const t = newBackend();
    await configure(t);
    const member = await signUp(t, "member");
    await member.mutation(api.instance.ensureMember, {});
    expect(await errorCode(member.query(api.sso.settings, {}))).toBe("FORBIDDEN");
    expect(await errorCode(member.mutation(api.sso.removeConnection, {}))).toBe("FORBIDDEN");
  });

  test("the sign-in page sees SSO only for the connection's domains", async () => {
    const t = newBackend();
    expect((await t.query(api.auth.methods, {})).sso).toBe(false);
    await configure(t);
    expect((await t.query(api.auth.methods, {})).sso).toBe(true);
    expect(await t.query(api.sso.lookup, { email: "jane@EXAMPLE.com" })).toEqual({
      name: "Example IdP",
    });
    expect(await t.query(api.sso.lookup, { email: "jane@other.com" })).toBeNull();
    expect(
      await errorCode(
        t.mutation(api.sso.start, { email: "jane@other.com", redirectTo: `${STUDIO}/sign-in` }),
      ),
    ).toBe("NOT_FOUND");
    expect(
      await errorCode(
        t.mutation(api.sso.start, { email: "jane@example.com", redirectTo: "https://evil.test/" }),
      ),
    ).toBe("FORBIDDEN");
  });
});

describe("SSO sign-in", () => {
  test("provisions a user just in time, with PKCE, and signs the same IdP account back in", async () => {
    const t = newBackend();
    await configure(t);
    const { authorize } = await callback(t, "jane@example.com");
    expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authorize.searchParams.get("redirect_uri")).toBe(
      "https://tessera-test.convex.site/sso/oidc/callback",
    );

    const first = await signIn(t, "jane@example.com");
    if (first.status !== "complete") throw new Error(JSON.stringify(first));
    expect(receivedVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const jane = t.withIdentity(sessionIdentity(first.tokens));
    expect(await jane.query(api.instance.me, {})).toMatchObject({
      userId: first.tokens.userId,
      username: "jane",
      role: "member",
    });

    const again = await signIn(t, "jane@example.com");
    if (again.status !== "complete") throw new Error(JSON.stringify(again));
    expect(again.tokens.userId).toBe(first.tokens.userId);
    const audit = await t.run(async (ctx) => ctx.db.query("instanceAuditLog").collect());
    expect(audit.map((row) => row.action)).toEqual(
      expect.arrayContaining(["sso.update", "user.provision", "sso.signIn"]),
    );
  });

  test("the first user of an empty install becomes its owner", async () => {
    const t = newBackend();
    await t.run(async (ctx) => {
      await ctx.db.insert("ssoConnections", {
        name: "Example IdP",
        issuer: ISSUER,
        clientId: CLIENT_ID,
        authorizationEndpoint: `${ISSUER}/authorize`,
        tokenEndpoint: `${ISSUER}/token`,
        jwksUri: `${ISSUER}/jwks`,
        tokenAuthMethod: "client_secret_post",
        domains: ["example.com"],
        defaultRole: "member",
        requireSso: false,
        trustEmail: false,
        enabled: true,
        updatedBy: "setup",
        updatedAt: 0,
      });
    });
    // client_secret_post without a stored secret: the stub's Basic check fails, so allow it here.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url === `${ISSUER}/jwks`) {
          const jwk = { ...(await exportJWK(idpKey.publicKey)), kid: "idp-key", alg: "RS256" };
          return Response.json({ keys: [jwk] });
        }
        return Response.json({ id_token: nextIdToken });
      }),
    );
    const result = await signIn(t, "first@example.com");
    if (result.status !== "complete") throw new Error(JSON.stringify(result));
    const first = t.withIdentity(sessionIdentity(result.tokens));
    expect((await first.query(api.instance.me, {})).role).toBe("owner");
  });

  test("links to the user who already has the verified email", async () => {
    const t = newBackend();
    await configure(t);
    const existing = await signUp(t, "jane-local");
    await existing.mutation(api.instance.ensureMember, {});
    await t.run(async (ctx) => {
      await ctx.db.insert("authIdentities", {
        userId: existing.userId,
        method: "github",
        accountId: "42",
        email: "jane@example.com",
        lastSignInAt: 1,
      });
    });
    const result = await signIn(t, "jane@example.com");
    expect(result.status === "complete" && result.tokens.userId).toBe(existing.userId);
  });

  test("an unknown or replayed state is refused", async () => {
    const t = newBackend();
    await configure(t);
    const unknown = await t.fetch("/sso/oidc/callback?code=x&state=forged");
    expect(unknown.status).toBe(400);

    const { response, state } = await callback(t, "jane@example.com");
    expect(response.status).toBe(302);
    const replay = await t.fetch(`/sso/oidc/callback?code=idp-code&state=${state}`);
    expect(replay.status).toBe(400);
  });

  test("the one-time code only works with the tab's state", async () => {
    const t = newBackend();
    await configure(t);
    const { response } = await callback(t, "jane@example.com");
    const code = new URL(response.headers.get("Location") ?? "").searchParams.get("convexAuthCode");
    const result = await t.mutation(api.auth.completeSignInWithSso, {
      code: code ?? "",
      state: "another-tab",
    });
    expect(result).toEqual({ status: "error", userError: { error: "INVALID_CODE" } });
  });

  test("rejects an id_token with the wrong nonce", async () => {
    const t = newBackend();
    await configure(t);
    expect(await callbackError(t, "jane@example.com", { nonce: "replayed" })).toBe(
      "INVALID_ID_TOKEN",
    );
  });

  test("rejects an id_token signed by another key", async () => {
    const t = newBackend();
    await configure(t);
    expect(await callbackError(t, "jane@example.com", { key: otherKey })).toBe("INVALID_ID_TOKEN");
  });

  test("rejects an id_token for another audience", async () => {
    const t = newBackend();
    await configure(t);
    expect(await callbackError(t, "jane@example.com", { audience: "someone-else" })).toBe(
      "INVALID_ID_TOKEN",
    );
  });

  test("rejects an unverified email, and one outside the connection's domains", async () => {
    const t = newBackend();
    await configure(t);
    expect(await callbackError(t, "jane@example.com", { claims: { email_verified: false } })).toBe(
      "EMAIL_NOT_VERIFIED",
    );
    expect(
      await callbackError(t, "jane@example.com", { claims: { email: "jane@evil.test" } }),
    ).toBe("DOMAIN_NOT_ALLOWED");
    expect(await t.run(async (ctx) => ctx.db.query("ssoAccounts").collect())).toEqual([]);
  });
});

describe("domain-enforced SSO", () => {
  test("refuses password sign-in for usernames in an SSO-only domain; owners are exempt", async () => {
    const t = newBackend();
    const { owner } = await configure(t);
    const jane = await signUp(t, "jane@example.com");
    await jane.mutation(api.instance.ensureMember, {});
    await signUp(t, "bob");

    await owner.action(api.sso.saveConnection, {
      name: "Example IdP",
      issuer: ISSUER,
      clientId: CLIENT_ID,
      domains: ["example.com"],
      defaultRole: "member",
      requireSso: true,
      trustEmail: false,
      enabled: true,
    });
    expect(
      await errorCode(
        t.mutation(api.auth.signInWithUsernamePassword, {
          username: "jane@example.com",
          password: TEST_PASSWORD,
        }),
      ),
    ).toBe("FORBIDDEN");
    const bob = await t.mutation(api.auth.signInWithUsernamePassword, {
      username: "bob",
      password: TEST_PASSWORD,
    });
    expect(bob.status).toBe("complete");
    const ownerAgain = await t.mutation(api.auth.signInWithUsernamePassword, {
      username: "owner",
      password: TEST_PASSWORD,
    });
    expect(ownerAgain.status).toBe("complete");
    // SSO itself still works for the domain.
    expect((await signIn(t, "jane@example.com")).status).toBe("complete");
  });

  test("a new password account named after an SSO-only address is signed out at once", async () => {
    const t = newBackend();
    await configure(t, { requireSso: true });
    vi.useFakeTimers();
    const squatter = await signUp(t, "ceo@example.com");
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    vi.useRealTimers();
    expect(await errorCode(squatter.query(api.instance.me, {}))).toBe("UNAUTHENTICATED");
  });
});
