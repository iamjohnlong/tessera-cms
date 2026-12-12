import { useConvex, useConvexAuth } from "@tessera-cms/convex-solid";
import { Button, Icon, TextField } from "@tessera-cms/ui";
import { createSignal, Show } from "solid-js";
import { t } from "~/i18n";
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
          t("ssoSignIn.singleSignOnIsntSetUp", {
            value: address.split("@")[1] ?? t("ssoSignIn.thatDomain"),
          }),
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
          {t("ssoSignIn.signInWithSso")}
        </Button>
      }
    >
      <form
        class="mt-2 flex flex-col gap-2 border-t border-line pt-4"
        aria-label={t("common.singleSignOn")}
        onSubmit={(event) => {
          event.preventDefault();
          void continueWithSso();
        }}
      >
        <TextField
          label={t("ssoSignIn.workEmail")}
          name="sso-email"
          type="email"
          autocomplete="email"
          placeholder="you@company.com"
          description={t("ssoSignIn.wellSendYouToYourOrganizations")}
          value={email()}
          onValueChange={setEmail}
        />
        <Button
          type="submit"
          class="w-full"
          disabled={props.disabled || busy() || !email().includes("@")}
        >
          <Icon name="shield" class="size-4" />
          {busy() ? t("ssoSignIn.redirecting") : t("ssoSignIn.continueWithSso")}
        </Button>
      </form>
    </Show>
  );
}
