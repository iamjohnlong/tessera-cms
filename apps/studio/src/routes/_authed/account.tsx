import { useQuery } from "@tanstack/solid-query";
import { createFileRoute } from "@tanstack/solid-router";
import {
  convexQuery,
  createPasskey,
  getPasskey,
  type PasskeyCreationOptions,
  passkeysSupported,
  useConvex,
  useConvexAuth,
} from "@tessera/convex-solid";
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  Icon,
  Page,
  PageHeader,
  PasswordField,
  RelativeTime,
  Skeleton,
  TextField,
} from "@tessera/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { MenuItem, MenuItemIcon } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, onSettled, Show } from "solid-js";
import { z } from "zod";
import { ConnectedApps } from "~/components/account/ConnectedApps";
import { NotificationSettings } from "~/components/account/NotificationSettings";
import {
  describeAuthError,
  isPasskeyCancel,
  METHOD_LABELS,
  OAUTH_PROVIDERS,
} from "~/components/auth/providers";
import {
  type Confirmation,
  ConfirmDialog,
  FormError,
  RowMenu,
  RowsSkeleton,
} from "~/components/settings/parts";
import { AppShell } from "~/components/shell/AppShell";
import { Breadcrumbs } from "~/components/shell/Breadcrumbs";
import { BrandHeader, ProjectsGroup } from "~/components/shell/navigation";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";

export const Route = createFileRoute("/_authed/account")({
  ssr: false,
  component: AccountPage,
});

const ROLE_LABELS: Record<string, string> = { owner: "Owner", admin: "Admin", member: "Member" };

function AccountPage() {
  const auth = useConvexAuth();

  // Back from connecting an OAuth provider: finish linking it to this account.
  onSettled(() => {
    void auth
      .completeRedirect()
      .then((result) => {
        if (result.status === "complete") toast("Sign-in method connected");
        if (result.status === "error") {
          toast("Couldn't connect the sign-in method", {
            description: describeAuthError({ error: result.error }),
          });
        }
      })
      .catch((error: unknown) =>
        toast("Couldn't connect the sign-in method", { description: toAppError(error).message }),
      );
  });

  return (
    <AppShell
      header={<BrandHeader />}
      navigation={<ProjectsGroup />}
      breadcrumbs={<Breadcrumbs crumbs={[{ label: "Account" }]} />}
    >
      <Page width="narrow">
        <PageHeader
          title="Account"
          description="Your profile, the ways you sign in to this workspace, and your notifications."
          actions={
            <Button onClick={() => void auth.signOut()}>
              <Icon name="logOut" class="size-4" />
              Sign out
            </Button>
          }
        />
        <Loading fallback={<AccountSkeleton />}>
          <AccountSections />
        </Loading>
      </Page>
    </AppShell>
  );
}

/** What the password dialog confirms: adding a passkey, or removing one. */
type PasswordPrompt = { kind: "add" } | { kind: "remove"; passkeyId: string; name: string };

function AccountSections() {
  const auth = useConvexAuth();
  const convex = useConvex();
  const me = useQuery(() => convexQuery(api.instance.me, {}));
  const account = useQuery(() => convexQuery(api.auth.account, {}));
  const methods = useQuery(() => convexQuery(api.auth.methods, {}));
  const confirm = createConfirm<Confirmation>();
  const [prompt, setPrompt] = createSignal<PasswordPrompt | null>(null);
  const [busy, setBusy] = createSignal(false);

  const linked = (method: string) =>
    account.data.identities.some((identity) => identity.method === method);
  const connectable = () =>
    OAUTH_PROVIDERS.filter((provider) => methods.data[provider.key] && !linked(provider.key));
  /** Adding or removing a passkey needs proof it's you: the password, or another passkey. */
  const canManagePasskeys = () => account.data.hasPassword || account.data.passkeys.length > 0;

  /** Runs a passkey change; returns the error message to show, or null when it worked. */
  const runPasskeyChange = async (change: () => Promise<string | null>, done: string) => {
    setBusy(true);
    try {
      const error = await change();
      if (error === null) toast(done);
      return error;
    } catch (error) {
      return isPasskeyCancel(error) ? null : toAppError(error).message;
    } finally {
      setBusy(false);
    }
  };

  /** Creates the passkey from registration options and stores it. */
  const register = async (options: PasskeyCreationOptions) => {
    const response = await createPasskey(options);
    const finished = await convex.mutation(api.auth.finishAddPasskey, { response });
    return finished.success ? null : describeAuthError(finished.userError);
  };

  const addWithPassword = (password: string) =>
    runPasskeyChange(async () => {
      const started = await convex.mutation(api.auth.startAddPasskeyWithPassword, { password });
      if (!started.success) return describeAuthError(started.userError);
      return await register(started.options);
    }, "Passkey added");

  const removeWithPassword = (passkeyId: string, password: string) =>
    runPasskeyChange(async () => {
      const removed = await convex.mutation(api.auth.removePasskeyWithPassword, {
        passkeyId,
        password,
      });
      return removed.success ? null : describeAuthError(removed.userError);
    }, "Passkey removed");

  const addWithPasskey = async () => {
    const error = await runPasskeyChange(async () => {
      const started = await convex.mutation(api.auth.startAddPasskey, {});
      if (!started.success) return describeAuthError(started.userError);
      const assertion = await getPasskey(started.options);
      const verified = await convex.mutation(api.auth.verifyAddPasskey, { response: assertion });
      if (!verified.success) return describeAuthError(verified.userError);
      return await register(verified.options);
    }, "Passkey added");
    if (error) toast("Couldn't add the passkey", { description: error });
  };

  const removeWithPasskey = async (passkeyId: string, name: string) => {
    const confirmed = await confirm({
      title: `Remove ${name}?`,
      description: "You can't sign in with it afterwards. Confirm with one of your other passkeys.",
      action: "Remove passkey",
    });
    if (!confirmed) return;
    const error = await runPasskeyChange(async () => {
      const started = await convex.mutation(api.auth.startRemovePasskey, { passkeyId });
      if (!started.success) return describeAuthError(started.userError);
      const response = await getPasskey(started.options);
      const removed = await convex.mutation(api.auth.finishRemovePasskey, { passkeyId, response });
      return removed.success ? null : describeAuthError(removed.userError);
    }, "Passkey removed");
    if (error) toast("Couldn't remove the passkey", { description: error });
  };

  const connect = async (provider: (typeof OAUTH_PROVIDERS)[number]) => {
    try {
      const url = await auth.startOAuth(provider.start, provider.complete, window.location.href);
      window.location.assign(url);
    } catch (error) {
      toast(`Couldn't connect ${provider.label}`, { description: toAppError(error).message });
    }
  };

  return (
    <>
      <Card>
        <div class="flex items-center gap-4">
          <Avatar name={account.data.username ?? "?"} size="md" class="size-11 text-base" />
          <div class="flex min-w-0 flex-col gap-0.5">
            <span class="truncate text-[0.9375rem] font-semibold">
              {account.data.username ?? "No username"}
            </span>
            <span class="text-[0.8125rem] text-muted">
              {ROLE_LABELS[me.data.role ?? ""] ?? "Member"} of this workspace
            </span>
          </div>
        </div>
      </Card>

      <Card title="Sign-in methods" description="Every way you can sign in to this account." flush>
        <ul class="divide-y divide-line">
          <For each={account.data.identities}>
            {(identity) => {
              const provider = OAUTH_PROVIDERS.find((item) => item.key === identity.method);
              return (
                <li class="flex items-center gap-3 px-5 py-3">
                  <span class="flex size-8 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-ink">
                    {provider ? (
                      provider.mark()
                    ) : (
                      <Icon
                        name={
                          identity.method === "emailMagicLink"
                            ? "send"
                            : identity.method === "usernamePasskey"
                              ? "key"
                              : "shield"
                        }
                        class="size-4 text-muted"
                      />
                    )}
                  </span>
                  <span class="flex min-w-0 flex-1 flex-col">
                    <span class="text-sm font-medium">
                      {METHOD_LABELS[identity.method] ?? identity.method}
                    </span>
                    <Show when={identity.label}>
                      <span class="truncate text-xs text-muted">{identity.label}</span>
                    </Show>
                  </span>
                  <Show
                    when={identity.lastSignInAt}
                    fallback={<span class="text-xs text-muted">—</span>}
                  >
                    {(time) => (
                      <span class="text-xs text-muted">
                        Last used <RelativeTime time={time()} />
                      </span>
                    )}
                  </Show>
                </li>
              );
            }}
          </For>
        </ul>
        <Show
          when={connectable().length > 0 || (methods.data.emailLink && !linked("emailMagicLink"))}
        >
          <div class="flex flex-col gap-3 border-t border-line bg-canvas/60 px-5 py-4">
            <p class="text-[0.8125rem] text-muted">
              Connect another provider to sign in with it too. If that account already belongs to
              someone else here, you'll be signed in as them instead.
            </p>
            <div class="flex flex-wrap gap-2">
              <For each={connectable()}>
                {(provider) => (
                  <Button size="sm" onClick={() => void connect(provider)}>
                    {provider.mark()}
                    Connect {provider.label}
                  </Button>
                )}
              </For>
            </div>
            <Show when={methods.data.emailLink && !linked("emailMagicLink")}>
              <ConnectEmail />
            </Show>
          </div>
        </Show>
      </Card>

      <Card
        title="Passkeys"
        description="Sign in with your fingerprint, face or device PIN instead of a password."
        flush
        actions={
          <Show when={passkeysSupported() && canManagePasskeys()}>
            <Button
              size="sm"
              disabled={busy()}
              onClick={() =>
                account.data.hasPassword ? setPrompt({ kind: "add" }) : void addWithPasskey()
              }
            >
              <Icon name="plus" class="size-3.5" />
              Add passkey
            </Button>
          </Show>
        }
      >
        <Show
          when={account.data.passkeys.length > 0}
          fallback={
            <EmptyState
              icon="key"
              title="No passkeys yet"
              description={
                !passkeysSupported()
                  ? "This browser doesn't support passkeys."
                  : canManagePasskeys()
                    ? "Add one to sign in without typing your password."
                    : "Passkeys need a password or another passkey to confirm it's you, and this account has neither."
              }
            />
          }
        >
          <ul class="divide-y divide-line">
            <For each={account.data.passkeys}>
              {(passkey) => {
                const name = () => passkey.name ?? "Passkey";
                return (
                  <li class="group/row flex items-center gap-3 px-5 py-3">
                    <span class="flex size-8 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas">
                      <Icon name="key" class="size-4 text-muted" />
                    </span>
                    <span class="flex min-w-0 flex-1 flex-col">
                      <span class="truncate text-sm font-medium">{name()}</span>
                      <span class="text-xs text-muted">
                        Added <RelativeTime time={passkey.createdAt} />
                      </span>
                    </span>
                    <RowMenu label={`Actions for ${name()}`}>
                      <MenuItem
                        value="remove"
                        data-agent-confirm=""
                        onClick={() =>
                          account.data.hasPassword
                            ? setPrompt({
                                kind: "remove",
                                passkeyId: passkey.passkeyId,
                                name: name(),
                              })
                            : void removeWithPasskey(passkey.passkeyId, name())
                        }
                      >
                        <MenuItemIcon>
                          <Icon name="trash" />
                        </MenuItemIcon>
                        Remove
                      </MenuItem>
                    </RowMenu>
                  </li>
                );
              }}
            </For>
          </ul>
        </Show>
      </Card>

      <Show when={account.data.hasPassword}>
        <ChangePasswordCard />
      </Show>

      {/* Notification channels, the digest and the notification email (COL-05). */}
      <NotificationSettings />

      {/* MCP clients connected through OAuth (AI-04). */}
      <ConnectedApps />

      <PasswordDialog
        prompt={prompt()}
        onClose={() => setPrompt(null)}
        onConfirm={async (password) => {
          const current = prompt();
          if (!current) return null;
          return current.kind === "add"
            ? await addWithPassword(password)
            : await removeWithPassword(current.passkeyId, password);
        }}
      />
      <ConfirmDialog controller={confirm.controller} />
    </>
  );
}

/** Links an email address by sending a sign-in link to it (opened in this browser). */
function ConnectEmail() {
  const auth = useConvexAuth();
  const [email, setEmail] = createSignal("");
  const [sentTo, setSentTo] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);

  return (
    <Show
      when={sentTo()}
      fallback={
        <form
          class="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            // The link lands on /sign-in; bring the person back here afterwards.
            localStorage.setItem("tessera:auth:emailLinkDestination", "/account");
            void auth
              .sendEmailLink(api.auth.sendEmailMagicLink, email().trim())
              .then((result) =>
                result.success
                  ? setSentTo(email().trim())
                  : setError(describeAuthError(result.userError)),
              )
              .catch((cause: unknown) => setError(toAppError(cause).message));
          }}
        >
          <div class="flex-1">
            <TextField
              label="Email address"
              type="email"
              autocomplete="email"
              value={email()}
              onValueChange={setEmail}
              error={error() ?? undefined}
            />
          </div>
          <Button type="submit" disabled={!email().includes("@")}>
            <Icon name="send" class="size-3.5" />
            Send link
          </Button>
        </form>
      }
    >
      {(address) => (
        <p role="status" class="text-[0.8125rem]">
          Open the link sent to <span class="font-medium">{address()}</span> in this browser to
          connect it.
        </p>
      )}
    </Show>
  );
}

const passwordSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password"),
  newPassword: z.string().min(8, "Use at least 8 characters"),
});

function ChangePasswordCard() {
  const convex = useConvex();
  const [error, setError] = createSignal<string | null>(null);
  const form = createForm({
    defaultValues: { currentPassword: "", newPassword: "" },
    schema: passwordSchema,
    onSubmit: async (values) => {
      setError(null);
      try {
        const result = await convex.mutation(api.auth.changePassword, values);
        if (!result.success) {
          setError(describeAuthError(result.userError));
          return;
        }
        form.reset();
        toast("Password changed");
      } catch (cause) {
        setError(toAppError(cause).message);
      }
    },
  });

  return (
    <Card title="Password" description="Change the password you sign in with.">
      <form
        class="flex max-w-sm flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void form.submit();
        }}
      >
        <PasswordField
          label="Current password"
          name="currentPassword"
          autocomplete="current-password"
          value={form.values().currentPassword}
          onValueChange={(value) => form.setValue("currentPassword", value)}
          error={form.errors().currentPassword}
        />
        <PasswordField
          label="New password"
          name="newPassword"
          autocomplete="new-password"
          value={form.values().newPassword}
          onValueChange={(value) => form.setValue("newPassword", value)}
          error={form.errors().newPassword}
        />
        <FormError message={error()} />
        <div>
          <Button type="submit" variant="solid" disabled={form.isSubmitting()}>
            {form.isSubmitting() ? "Changing…" : "Change password"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

/** Asks for the password before a passkey is added or removed. */
function PasswordDialog(props: {
  prompt: PasswordPrompt | null;
  onClose: () => void;
  onConfirm: (password: string) => Promise<string | null>;
}) {
  const [password, setPassword] = createSignal("");
  const [error, setError] = createSignal<string | null>(null);
  const [working, setWorking] = createSignal(false);
  const close = () => {
    setPassword("");
    setError(null);
    props.onClose();
  };

  return (
    <Dialog open={props.prompt !== null} onOpenChange={(open) => !open && close()}>
      <DialogBackdrop />
      <DialogContent class="w-full max-w-md">
        <form
          class="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            setWorking(true);
            setError(null);
            void props
              .onConfirm(password())
              .then((message) => (message === null ? close() : setError(message)))
              .finally(() => setWorking(false));
          }}
        >
          <div class="flex flex-col gap-1.5">
            <DialogTitle class="text-base font-semibold">
              {props.prompt?.kind === "remove" ? `Remove ${props.prompt.name}?` : "Add a passkey"}
            </DialogTitle>
            <DialogDescription class="text-[0.8125rem] text-muted">
              {props.prompt?.kind === "remove"
                ? "Confirm with your password. You can't sign in with this passkey afterwards."
                : "Confirm with your password, then follow your browser's prompt to create the passkey."}
            </DialogDescription>
          </div>
          <PasswordField
            label="Password"
            name="password"
            autocomplete="current-password"
            value={password()}
            onValueChange={setPassword}
          />
          <FormError message={error()} />
          <div class="flex justify-end gap-2">
            <DialogClose>Cancel</DialogClose>
            <Button
              type="submit"
              variant={props.prompt?.kind === "remove" ? "destructive" : "solid"}
              disabled={working() || password().length === 0}
              data-agent-confirm={props.prompt?.kind === "remove" ? "" : undefined}
            >
              {working()
                ? "Confirming…"
                : props.prompt?.kind === "remove"
                  ? "Remove passkey"
                  : "Continue"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AccountSkeleton() {
  return (
    <div class="flex flex-col gap-6" aria-hidden="true">
      <Card>
        <div class="flex items-center gap-4">
          <Skeleton class="size-11 rounded-full opacity-20" />
          <Skeleton class="h-4 w-40 opacity-20" />
        </div>
      </Card>
      <Card flush>
        <RowsSkeleton />
      </Card>
    </div>
  );
}
