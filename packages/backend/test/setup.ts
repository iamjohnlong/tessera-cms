/// <reference types="vite/client" />
import { registerPassword } from "@convex-dev/auth/components/password/test";
import { registerUsername } from "@convex-dev/auth/components/username/test";
import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { ConvexError } from "convex/values";
import { convexTest, type TestConvex } from "convex-test";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";

/** Convex function modules and generated code, without tests and type declarations. */
export const modules = import.meta.glob([
  "../convex/**/*.{ts,js}",
  "!../convex/**/*.test.ts",
  "!../convex/**/*.d.ts",
]);

export const TEST_PASSWORD = "correct horse battery staple";

export type Backend = TestConvex<typeof schema>;

/** A fresh in-memory backend with the Convex Auth components mounted. */
export function newBackend(): Backend {
  const t = convexTest(schema, modules);
  registerCore(t);
  registerPassword(t);
  registerUsername(t);
  return t;
}

/** Signs a user up for real and returns a client acting as that user's session. */
export async function signUp(t: Backend, username: string) {
  const result = await t.mutation(api.auth.signUpWithUsernamePassword, {
    username,
    password: TEST_PASSWORD,
  });
  if (result.status !== "complete") {
    throw new Error(`sign-up of ${username} failed: ${JSON.stringify(result.userError)}`);
  }
  const client = t.withIdentity(sessionIdentity(result.tokens));
  return Object.assign(client, { userId: result.tokens.userId });
}

/** The `data.code` of a ConvexError thrown by `promise`. */
export async function errorCode(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const data: unknown = error instanceof ConvexError ? error.data : undefined;
    if (
      typeof data === "object" &&
      data !== null &&
      "code" in data &&
      typeof data.code === "string"
    ) {
      return data.code;
    }
    throw error;
  }
  throw new Error("expected the call to fail");
}
