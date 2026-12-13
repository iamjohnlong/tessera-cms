import { sessionIdentity } from "@convex-dev/auth/test";
import { describe, expect, test } from "vitest";
import {
  type Backend,
  errorCode,
  newBackend,
  setSignupPolicy,
  setupProject,
  signUp,
  TEST_PASSWORD,
} from "../test/setup";
import { api, internal } from "./_generated/api";

const githubProfile = {
  id: "2002",
  login: "newcomer",
  email: "new@example.com",
  emailVerified: true,
};

/** An owner with project "demo", an invitation link to it, and sign-ups left invite-only. */
async function invited(t: Backend) {
  const { owner, projectId } = await setupProject(t);
  await setSignupPolicy(t, "invite");
  const [viewer] = (await owner.query(api.roles.list, { projectId })).filter(
    (role) => role.key === "viewer",
  );
  if (!viewer) throw new Error("no viewer role");
  const { invitationId, secret } = await owner.mutation(api.invitations.create, {
    projectId,
    roleId: viewer._id,
  });
  return { owner, projectId, invitationId, secret };
}

const signUpWith = (t: Backend, username: string, invite?: string) =>
  t.mutation(api.auth.signUpWithUsernamePassword, {
    username,
    password: TEST_PASSWORD,
    ...(invite ? { invite } : {}),
  });

describe("sign-up policy", () => {
  test("the install's first account is always allowed and becomes the owner", async () => {
    const t = newBackend();
    expect(await t.query(api.instance.signupPolicy, {})).toEqual({
      signups: "invite",
      firstAccount: true,
    });
    const result = await signUpWith(t, "first");
    expect(result.status).toBe("complete");
    expect(await t.query(api.instance.signupPolicy, {})).toEqual({
      signups: "invite",
      firstAccount: false,
    });
  });

  test("invite-only refuses a password sign-up, whether or not the username exists", async () => {
    const t = newBackend();
    await invited(t);
    expect(await errorCode(signUpWith(t, "stranger"))).toBe("SIGNUPS_CLOSED");
    // A taken username gets the same refusal, not USERNAME_TAKEN.
    expect(await errorCode(signUpWith(t, "owner"))).toBe("SIGNUPS_CLOSED");
    // The method's own mutation creates no account either.
    expect(
      await errorCode(
        t.mutation(api.auth.rawSignUpWithUsernamePassword, {
          username: "stranger",
          password: TEST_PASSWORD,
        }),
      ),
    ).toBe("SIGNUPS_CLOSED");
  });

  test("invite-only refuses a new OAuth account, and still links known ones", async () => {
    const t = newBackend();
    const { owner } = await invited(t);
    expect(
      await errorCode(
        t.mutation(internal.users.createUser, {
          method: { name: "github", profile: githubProfile },
        }),
      ),
    ).toBe("SIGNUPS_CLOSED");
    // Connecting a provider while signed in is no sign-up.
    const linked = await owner.mutation(internal.users.createUser, {
      method: { name: "github", profile: githubProfile },
    });
    expect(linked).toBe(owner.userId);
  });

  test("an invitation lets one account be created, which then accepts it", async () => {
    const t = newBackend();
    const { projectId, invitationId, secret } = await invited(t);
    const result = await signUpWith(t, "invitee", secret);
    if (result.status !== "complete") throw new Error("sign-up failed");
    const invitation = await t.run((ctx) => ctx.db.get(invitationId));
    expect(invitation?.signupUserId).toBe(result.tokens.userId);
    expect(await t.run((ctx) => ctx.db.query("signupGrants").collect())).toEqual([]);
    // The link creates one account only.
    expect(await errorCode(signUpWith(t, "second", secret))).toBe("SIGNUPS_CLOSED");

    const session = t.withIdentity(sessionIdentity(result.tokens));
    expect(await session.mutation(api.instance.ensureMember, {})).toBe("member");
    expect(await session.mutation(api.invitations.accept, { secret })).toBe("demo");
    const member = await t.run((ctx) =>
      ctx.db
        .query("projectMembers")
        .withIndex("by_project_user", (q) =>
          q.eq("projectId", projectId).eq("userId", result.tokens.userId),
        )
        .unique(),
    );
    expect(member).not.toBeNull();
  });

  test("an expired or revoked invitation is refused", async () => {
    const t = newBackend();
    const { owner, invitationId, secret } = await invited(t);
    await t.run((ctx) => ctx.db.patch(invitationId, { expiresAt: Date.now() - 1 }));
    expect(await errorCode(signUpWith(t, "late", secret))).toBe("SIGNUPS_CLOSED");
    await owner.mutation(api.invitations.revoke, { invitationId });
    expect(await errorCode(signUpWith(t, "revoked", secret))).toBe("SIGNUPS_CLOSED");
  });

  test("open sign-ups allow anyone", async () => {
    const t = newBackend();
    const { owner } = await invited(t);
    await owner.mutation(api.instance.setSignupPolicy, { signups: "open" });
    expect((await signUpWith(t, "walk-in")).status).toBe("complete");
    const userId = await t.mutation(internal.users.createUser, {
      method: { name: "github", profile: githubProfile },
    });
    expect(userId).toBeTruthy();
  });

  test("SSO-provisioned users are allowed while invite-only", async () => {
    const t = newBackend();
    await invited(t);
    const userId = await t.mutation(internal.users.createUser, {
      method: {
        name: "sso",
        profile: {
          id: "https://idp.example#sub-1",
          issuer: "https://idp.example",
          email: "sso@example.com",
          emailVerified: true,
        },
      },
    });
    expect(userId).toBeTruthy();
  });

  test("only instance owners and admins change the policy, and it is audited", async () => {
    const t = newBackend();
    const { owner } = await setupProject(t);
    const member = await signUp(t, "member");
    await member.mutation(api.instance.ensureMember, {});
    expect(
      await errorCode(member.mutation(api.instance.setSignupPolicy, { signups: "open" })),
    ).toBe("FORBIDDEN");
    // The test helper opened sign-ups; close them, as an owner.
    await owner.mutation(api.instance.setSignupPolicy, { signups: "invite" });
    expect((await t.query(api.instance.signupPolicy, {})).signups).toBe("invite");
    const log = await owner.query(api.instanceAudit.list, {
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(log.page[0]).toMatchObject({
      action: "signups.update",
      details: { signups: "invite", previous: "open" },
    });
  });
});
