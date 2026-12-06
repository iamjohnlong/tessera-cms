import { createFileRoute, useNavigate } from "@tanstack/solid-router";
import { useConvexAuth } from "@tessera/convex-solid";
import { Button, Icon, type IconName, PasswordField, TextField } from "@tessera/ui";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { createEffect, createSignal, For, Show } from "solid-js";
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
    <main class="grid min-h-screen bg-canvas lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <BrandPanel />
      <div class="flex items-center justify-center px-6 py-12">
        <div class="flex w-full max-w-[22rem] flex-col gap-7">
          <div class="flex flex-col gap-5">
            <span class="flex items-center gap-2.5 lg:hidden">
              <TesseraMark class="size-8" />
              <span class="text-[0.9375rem] font-semibold tracking-tight">Tessera Studio</span>
            </span>
            <div class="flex flex-col gap-1.5">
              <h1 class="text-2xl font-semibold tracking-tight">
                {mode() === "signIn" ? "Welcome back" : "Create your account"}
              </h1>
              <p class="text-sm text-muted">
                {invited()
                  ? "Sign in, or create an account, to accept your invitation."
                  : mode() === "signIn"
                    ? "Sign in to your workspace to keep building."
                    : "Pick a username and password to join this workspace."}
              </p>
            </div>
          </div>
          <Show when={invited()}>
            <p class="flex items-center gap-2.5 rounded-lg border border-indigo-200 bg-brand-soft px-3 py-2.5 text-[0.8125rem] text-indigo-800 dark:border-indigo-500/30 dark:text-indigo-200">
              <Icon name="send" class="size-4 shrink-0" />
              You've been invited to a project.
            </p>
          </Show>
          <form
            class="flex flex-col gap-4 rounded-xl border border-line bg-surface p-6 shadow-sm"
            onSubmit={(event) => {
              event.preventDefault();
              void form.submit();
            }}
          >
            <SegmentedControl<Mode>
              aria-label="Account"
              value={mode()}
              onValueChange={(value) => {
                if (!value) return;
                setMode(value);
                setFormError("");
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
              <p
                role="alert"
                class="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[0.8125rem] text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
              >
                <Icon name="x" class="mt-0.5 size-3.5 shrink-0" />
                {formError()}
              </p>
            </Show>
            <Button
              type="submit"
              variant="solid"
              disabled={form.isSubmitting()}
              class="mt-1 w-full"
            >
              {form.isSubmitting()
                ? mode() === "signIn"
                  ? "Signing in…"
                  : "Creating account…"
                : mode() === "signIn"
                  ? "Sign in"
                  : "Create account"}
            </Button>
          </form>
          <p class="text-center text-xs text-muted">
            Tessera is open source and self-hosted. Your content stays on your own deployment.
          </p>
        </div>
      </div>
    </main>
  );
}

const HIGHLIGHTS: { icon: IconName; title: string; text: string }[] = [
  {
    icon: "layers",
    title: "Model anything",
    text: "Schema changes are reviewable changesets, from the UI, code or Copilot.",
  },
  {
    icon: "zap",
    title: "Live by default",
    text: "Edits, presence and previews update in real time.",
  },
  {
    icon: "globe",
    title: "Every feature, free",
    text: "Unlimited locales, stages, environments and roles.",
  },
];

/** The product side of the page on wide screens: the mark, what Tessera is, and why. */
function BrandPanel() {
  return (
    <aside class="relative hidden overflow-hidden border-r border-white/10 bg-zinc-950 text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
      <div
        aria-hidden="true"
        class="pointer-events-none absolute inset-0 bg-[radial-gradient(60rem_40rem_at_0%_0%,rgb(99_102_241/0.45),transparent_60%),radial-gradient(40rem_30rem_at_100%_100%,rgb(168_85_247/0.35),transparent_60%)]"
      />
      <div
        aria-hidden="true"
        class="pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)] bg-[linear-gradient(to_right,rgb(255_255_255/0.06)_1px,transparent_1px),linear-gradient(to_bottom,rgb(255_255_255/0.06)_1px,transparent_1px)] bg-[size:2.5rem_2.5rem]"
      />
      <span class="relative flex items-center gap-3">
        <TesseraMark class="size-9" />
        <span class="flex flex-col leading-tight">
          <span class="font-semibold tracking-tight">Tessera</span>
          <span class="text-xs text-white/60">Studio</span>
        </span>
      </span>
      <div class="relative flex max-w-md flex-col gap-8">
        <div class="flex flex-col gap-3">
          <p class="text-[2rem] leading-tight font-semibold tracking-tight text-balance">
            Structured content, composed piece by piece.
          </p>
          <p class="text-[0.9375rem] text-white/65">
            The open-source headless CMS on Convex: GraphQL-native, real-time, and yours to host.
          </p>
        </div>
        <ul class="flex flex-col gap-4">
          <For each={HIGHLIGHTS}>
            {(item) => (
              <li class="flex gap-3">
                <span class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15 ring-inset">
                  <Icon name={item.icon} class="size-4 text-indigo-200" />
                </span>
                <span class="flex flex-col">
                  <span class="text-sm font-medium">{item.title}</span>
                  <span class="text-[0.8125rem] text-white/60">{item.text}</span>
                </span>
              </li>
            )}
          </For>
        </ul>
      </div>
      <p class="relative text-xs text-white/45">MIT licensed · Built on Convex</p>
    </aside>
  );
}

/** Tessera's mark: four mosaic tiles on the brand gradient. */
function TesseraMark(props: { class: string }) {
  return (
    <span
      aria-hidden="true"
      class={`flex shrink-0 items-center justify-center rounded-[25%] bg-linear-to-br from-indigo-400 to-violet-600 shadow-sm ring-1 ring-white/20 ring-inset ${props.class}`}
    >
      <svg viewBox="0 0 32 32" aria-hidden="true" class="size-full">
        <rect x="7" y="7" width="8" height="8" rx="2" fill="white" />
        <rect x="17" y="7" width="8" height="8" rx="2" fill="white" fill-opacity="0.55" />
        <rect x="7" y="17" width="8" height="8" rx="2" fill="white" fill-opacity="0.55" />
        <rect x="17" y="17" width="8" height="8" rx="2" fill="white" fill-opacity="0.85" />
      </svg>
    </span>
  );
}
