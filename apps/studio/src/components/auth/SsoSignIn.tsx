import { useConvex, useConvexAuth } from "@tessera/convex-solid";
import { Button, Icon, TextField } from "@tessera/ui";
import { createSignal, Show } from "solid-js";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";

/**
 * "Sign in with SSO" (docs/SSO.md): asks for the work email, routes to the connection for its
 * domain, and opens the identity provider. The provider comes back to this page, where the
 * OAuth redirect handling of the sign-in page finishes it (`auth.completeSignInWithSso`).
 */
export function SsoSignIn(props: { disabled: boolean; onError: (message: string) => void }) {
  const auth = useConvexAuth();
  const convex = useConvex();
  const [open, setOpen] = createSignal(false);
  const [email, setEmail] = createSignal("");
  const [busy, setBusy] = createSignal(false);

  const continueWithSso = async () => {
    props.onError("");
    const address = email().trim();
    setBusy(true);
    try {
      const connection = await convex.query(api.sso.lookup, { email: address });
      if (!connection) {
        props.onError(
          `Single sign-on isn't set up for ${address.split("@")[1] ?? "that domain"}. Sign in another way.`,
        );
        return;
      }
      // Back to this page (with its ?redirect), where the callback is finished.
      const url = await auth.startOAuth(
        api.sso.start,
        api.auth.completeSignInWithSso,
        window.location.href,
        { email: address },
      );
      window.location.assign(url);
    } catch (error) {
      props.onError(toAppError(error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Show
      when={open()}
      fallback={
        <Button class="w-full" disabled={props.disabled} onClick={() => setOpen(true)}>
          <Icon name="shield" class="size-4" />
          Sign in with SSO
        </Button>
      }
    >
      <form
        class="mt-2 flex flex-col gap-2 border-t border-line pt-4"
        aria-label="Single sign-on"
        onSubmit={(event) => {
          event.preventDefault();
          void continueWithSso();
        }}
      >
        <TextField
          label="Work email"
          name="sso-email"
          type="email"
          autocomplete="email"
          placeholder="you@company.com"
          description="We'll send you to your organization's sign-in page."
          value={email()}
          onValueChange={setEmail}
        />
        <Button
          type="submit"
          class="w-full"
          disabled={props.disabled || busy() || !email().includes("@")}
        >
          <Icon name="shield" class="size-4" />
          {busy() ? "Redirecting…" : "Continue with SSO"}
        </Button>
      </form>
    </Show>
  );
}
