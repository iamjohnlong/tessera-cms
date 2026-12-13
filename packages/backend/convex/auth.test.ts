import { registerGithubOauth } from "@convex-dev/auth/components/github/test";
import { registerPasskey } from "@convex-dev/auth/components/passkey/test";
import { afterEach, describe, expect, test, vi } from "vitest";
import { newBackend, setSignupPolicy, signUp, TEST_PASSWORD } from "../test/setup";
import { api, components, internal } from "./_generated/api";

function backend() {
  const t = newBackend();
  registerPasskey(t);
  registerGithubOauth(t);
  return t;
}

const githubProfile = (
  overrides: Partial<{ id: string; email: string; emailVerified: boolean }>,
) => ({
  id: "1001",
  login: "octo",
  email: "octo@example.com",
  emailVerified: true,
  ...overrides,
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("auth.methods", () => {
  test("shows only the providers whose env vars are set", async () => {
    const t = backend();
    expect(await t.query(api.auth.methods, {})).toEqual({
      password: true,
      passkey: true,
      emailLink: false,
      github: false,
      google: false,
      discord: false,
      apple: false,
      sso: false,
    });
    vi.stubEnv("AUTH_GITHUB_ID", "id");
    vi.stubEnv("AUTH_GITHUB_SECRET", "secret");
    vi.stubEnv("AUTH_RESEND_KEY", "re_key");
    vi.stubEnv("AUTH_GOOGLE_ID", "only-half");
    const methods = await t.query(api.auth.methods, {});
    expect(methods.github).toBe(true);
    // AUTH_EMAIL_FROM is missing, and Google lacks its secret.
    expect(methods.emailLink).toBe(false);
    expect(methods.google).toBe(false);
  });
});

describe("auth.account", () => {
  test("a password sign-up is recorded as the password method", async () => {
    const t = backend();
    const owner = await signUp(t, "owner");
    const account = await owner.query(api.auth.account, {});
    expect(account.username).toBe("owner");
    expect(account.hasPassword).toBe(true);
    expect(account.identities.map((identity) => identity.method)).toEqual(["usernamePassword"]);
    expect(account.passkeys).toEqual([]);
  });
});

describe("passkeys", () => {
  test("adding a first passkey requires the password and yields creation options", async () => {
    const t = backend();
    const owner = await signUp(t, "owner");
    const wrong = await owner.mutation(api.auth.startAddPasskeyWithPassword, {
      password: "not the password at all",
    });
    expect(wrong).toEqual({ success: false, userError: { error: "INVALID_CREDENTIALS" } });

    const started = await owner.mutation(api.auth.startAddPasskeyWithPassword, {
      password: TEST_PASSWORD,
    });
    if (!started.success) throw new Error(JSON.stringify(started.userError));
    expect(started.options.rp).toEqual({ id: "localhost", name: "Tessera" });
    expect(started.options.user.name).toBe("owner");
    expect(started.options.challenge).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(started.options.authenticatorSelection.userVerification).toBe("required");
  });

  test("username-first passkey sign-in picks register for a free name and authenticate otherwise", async () => {
    const t = backend();
    await signUp(t, "owner");
    const taken = await t.mutation(api.auth.startSignInWithUsernamePasskey, { username: "owner" });
    expect(taken).toMatchObject({ success: true, step: "authenticate" });
    const free = await t.mutation(api.auth.startSignInWithUsernamePasskey, { username: "newbie" });
    expect(free).toMatchObject({ success: true, step: "register" });
    if (free.success && free.step === "register") expect(free.options.rp.id).toBe("localhost");
  });

  test("removing a passkey with the password checks the password", async () => {
    const t = backend();
    const owner = await signUp(t, "owner");
    const result = await owner.mutation(api.auth.removePasskeyWithPassword, {
      passkeyId: "missing",
      password: TEST_PASSWORD,
    });
    expect(result).toEqual({ success: false, userError: { error: "PASSKEY_NOT_FOUND" } });
  });
});

describe("OAuth", () => {
  test("GitHub sign-in redirects to GitHub with the client id and the component callback", async () => {
    vi.stubEnv("CLIENT_ID", "gh-client");
    // convex-test doesn't apply the component's httpPrefix to its CONVEX_SITE_URL as Convex does.
    vi.stubEnv("CONVEX_SITE_URL", "https://tessera-test.convex.site/oauth/github");
    const t = backend();
    const { redirect, state } = await t.mutation(api.auth.startSignInWithGithub, {
      redirectTo: "http://localhost:3000/sign-in",
    });
    const url = new URL(redirect);
    expect(url.origin + url.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(url.searchParams.get("client_id")).toBe("gh-client");
    expect(url.searchParams.get("state")).toBe(state);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://tessera-test.convex.site/oauth/github/callback",
    );
  });

  test("redirects outside the Studio origin are refused", async () => {
    const t = backend();
    await expect(
      t.mutation(api.auth.startSignInWithGithub, { redirectTo: "https://evil.example/" }),
    ).rejects.toThrow(/allowedRedirectOrigins/);
  });
});

describe("account linking", () => {
  test("a verified OAuth email links to the user that already has it", async () => {
    const t = backend();
    // The third account below is a new user: open sign-ups (lib/signups.ts).
    await setSignupPolicy(t, "open");
    const first = await t.mutation(internal.users.createUser, {
      method: { name: "github", profile: githubProfile({}) },
    });
    await t.mutation(internal.users.onSignIn, {
      method: { name: "github", profile: githubProfile({}) },
      userId: first,
    });
    const again = await t.mutation(internal.users.createUser, {
      method: {
        name: "google",
        profile: { id: "g-1", email: "Octo@Example.com", emailVerified: true },
      },
    });
    expect(again).toBe(first);
    // An unverified email never links.
    const unverified = await t.mutation(internal.users.createUser, {
      method: { name: "github", profile: githubProfile({ id: "1002", emailVerified: false }) },
    });
    expect(unverified).not.toBe(first);
  });

  test("connecting a provider while signed in links it to the signed-in user", async () => {
    const t = backend();
    const owner = await signUp(t, "owner");
    const linked = await owner.mutation(internal.users.createUser, {
      method: { name: "github", profile: githubProfile({ emailVerified: false }) },
    });
    expect(linked).toBe(owner.userId);
    await owner.mutation(internal.users.onSignIn, {
      method: { name: "github", profile: githubProfile({ emailVerified: false }) },
      userId: linked,
    });
    const account = await owner.query(api.auth.account, {});
    expect(account.hasPassword).toBe(true);
    expect(account.identities.map((identity) => identity.method).sort()).toEqual([
      "github",
      "usernamePassword",
    ]);
  });

  test("OAuth accounts get a unique username from the profile", async () => {
    const t = backend();
    await signUp(t, "octo");
    const userId = await t.mutation(internal.users.createUser, {
      method: { name: "github", profile: githubProfile({}) },
    });
    await t.mutation(internal.users.onSignIn, {
      method: { name: "github", profile: githubProfile({}) },
      userId,
    });
    const username = await t.run((ctx) =>
      ctx.runQuery(components.authUsername.public.getUsername, { userId }),
    );
    expect(username).toBe("octo-2");
  });
});
