import { createFileRoute, useNavigate } from "@tanstack/solid-router";
import { useConvexAuth } from "@tessera/convex-solid";
import { Button, PasswordField, TextField } from "@tessera/ui";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { createEffect, createSignal, Show } from "solid-js";
import { z } from "zod";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";

/** Only paths inside the Studio, so a crafted link can't send people elsewhere after sign-in. */
const searchSchema = z.object({
  redirect: z
    .string()
    .optional()
    .transform((path) => (path?.startsWith("/") && !path.startsWith("//") ? path : undefined)),
});

export const Route = createFileRoute("/sign-in")({
  ssr: false,
  validateSearch: searchSchema,
  component: SignInPage,
});

const credentialsSchema = z.object({
  username: z.string().trim().min(3, "Use at least 3 characters"),
  password: z.string().min(8, "Use at least 8 characters"),
});

type Mode = "signIn" | "signUp";

/** Messages for the `userError` codes of Convex Auth's username + password method. */
function describeUserError(error: { error: string } & Record<string, unknown>): string {
  switch (error.error) {
    case "USERNAME_TAKEN":
      return "That username is already taken.";
    case "USER_NOT_FOUND":
      return "No account exists with that username.";
    case "INVALID_CREDENTIALS":
      return "Incorrect username or password.";
    case "PASSWORD_TOO_SHORT":
      return `Password must be at least ${String(error.minimumLength)} characters.`;
    case "PASSWORD_TOO_COMMON":
      return "That password is too common. Choose another one.";
    case "USERNAME_HAS_INVALID_CHARACTERS":
      return "The username contains characters that aren't allowed.";
    case "RATE_LIMITED":
      return "Too many attempts. Try again in a minute.";
    default:
      return "Something went wrong. Please try again.";
  }
}

function SignInPage() {
  const auth = useConvexAuth();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const destination = () => search().redirect ?? "/projects";
  const invited = () => search().redirect?.startsWith("/invite/") ?? false;
  // Someone already signed in goes straight on.
  createEffect(
    () => auth.isAuthenticated(),
    (authenticated) => {
      if (authenticated) void navigate({ href: destination() });
    },
  );
  const [mode, setMode] = createSignal<Mode>("signIn");
  const [formError, setFormError] = createSignal("");

  const form = createForm({
    defaultValues: { username: "", password: "" },
    schema: credentialsSchema,
    onSubmit: async (values) => {
      setFormError("");
      try {
        const result =
          mode() === "signUp"
            ? await auth.signIn(api.auth.signUpWithUsernamePassword, values)
            : await auth.signIn(api.auth.signInWithUsernamePassword, values);
        // Once the session is in, the effect above moves on.
        if (result.status === "complete") return;
        setFormError(describeUserError(result.userError));
      } catch (error) {
        setFormError(toAppError(error).message);
      }
    },
  });

  return (
    <main class="flex min-h-screen items-center justify-center p-6">
      <form
        class="flex w-full max-w-sm flex-col gap-4 rounded-xl border border-line p-6 shadow-sm"
        onSubmit={(event) => {
          event.preventDefault();
          void form.submit();
        }}
      >
        <div class="flex flex-col gap-1">
          <h1 class="text-xl font-semibold">Tessera Studio</h1>
          <p class="text-sm text-muted">
            {invited()
              ? "Sign in, or create an account, to accept your invitation."
              : mode() === "signIn"
                ? "Sign in to your workspace."
                : "Create an account."}
          </p>
        </div>
        <SegmentedControl<Mode>
          aria-label="Account"
          value={mode()}
          onValueChange={(value) => {
            if (value) setMode(value);
          }}
        >
          <SegmentedControlIndicator />
          <SegmentedControlItem value="signIn">Sign in</SegmentedControlItem>
          <SegmentedControlItem value="signUp">Create account</SegmentedControlItem>
        </SegmentedControl>
        <TextField
          label="Username"
          name="username"
          autocomplete="username"
          value={form.values().username}
          onValueChange={(value) => form.setValue("username", value)}
          error={form.errors().username}
        />
        <PasswordField
          label="Password"
          name="password"
          autocomplete={mode() === "signUp" ? "new-password" : "current-password"}
          value={form.values().password}
          onValueChange={(value) => form.setValue("password", value)}
          error={form.errors().password}
        />
        <Show when={formError()}>
          <p role="alert" class="text-sm text-red-600">
            {formError()}
          </p>
        </Show>
        <Button type="submit" variant="solid" disabled={form.isSubmitting()}>
          {mode() === "signIn" ? "Sign in" : "Create account"}
        </Button>
      </form>
    </main>
  );
}
