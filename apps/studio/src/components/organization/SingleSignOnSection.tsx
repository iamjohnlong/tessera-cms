import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexAction, useConvexMutation } from "@tessera/convex-solid";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FormDrawer,
  Icon,
  PasswordField,
  SelectField,
  SwitchField,
  TextField,
} from "@tessera/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { MenuItem, MenuItemIcon } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import {
  type Confirmation,
  ConfirmDialog,
  CopyButton,
  DetailRow,
  FormError,
  FormGroup,
  Mono,
  RowMenu,
  RowsSkeleton,
  SettingsSection,
  ViewOnlyBadge,
} from "~/components/settings/parts";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";

const ROLE_OPTIONS = [
  { value: "member", label: "Member (no project access until granted)" },
  { value: "admin", label: "Admin (every project)" },
];

/** What "Test connection" found at the issuer. */
type TestResult =
  | {
      ok: true;
      issuer: string;
      authorizationEndpoint: string;
      tokenEndpoint: string;
      jwksUri: string;
      keys: number;
      scopes: string[];
    }
  | { ok: false; error: string };

/** Single sign-on over OIDC for the whole install (docs/SSO.md). */
export function SingleSignOnSection() {
  return (
    <Loading fallback={<RowsSkeleton rows={4} />}>
      <SingleSignOn />
    </Loading>
  );
}

function SingleSignOn() {
  const settings = useQuery(() => convexQuery(api.sso.settings, {}));
  const test = useConvexAction(api.sso.testConnection);
  const remove = useConvexMutation(api.sso.removeConnection);
  const confirm = createConfirm<Confirmation>();
  const [result, setResult] = createSignal<TestResult | null>(null);
  const [testing, setTesting] = createSignal(false);

  const runTest = async (issuer: string) => {
    setTesting(true);
    try {
      const outcome = await test({ issuer });
      setResult(outcome);
      if (outcome.ok) {
        toast("Connection works", {
          description: `${outcome.keys} signing ${outcome.keys === 1 ? "key" : "keys"}`,
        });
      }
    } catch (error) {
      setResult({ ok: false, error: toAppError(error).message });
    } finally {
      setTesting(false);
    }
  };

  const onRemove = async () => {
    const confirmed = await confirm({
      title: "Remove the SSO connection?",
      description:
        "People can no longer sign in with SSO, and the links between their Tessera accounts and the identity provider are forgotten. Their accounts stay.",
      action: "Remove connection",
    });
    if (!confirmed) return;
    try {
      await remove({});
      setResult(null);
      toast("SSO connection removed");
    } catch (error) {
      toast("Couldn't remove the connection", { description: toAppError(error).message });
    }
  };

  return (
    <SettingsSection
      id="sso"
      title="Single sign-on"
      description={
        <>
          Let people sign in with your identity provider over OpenID Connect: Okta, Microsoft Entra
          ID, Google Workspace, or SAML through a bridge. New people are added on their first
          sign-in.
        </>
      }
      actions={
        <Show when={settings.data.canEdit} fallback={<ViewOnlyBadge permission="instance owner" />}>
          <ConnectionDrawer />
        </Show>
      }
    >
      <Card
        title="Redirect URI"
        description="Register this callback with your identity provider."
        flush
      >
        <dl class="m-0 divide-y divide-line">
          <DetailRow label="Sign-in redirect URI">
            <Mono class="min-w-0 truncate">{settings.data.redirectUri}</Mono>
            <CopyButton
              value={settings.data.redirectUri}
              label="Copy the redirect URI"
              copied="Redirect URI copied"
            />
          </DetailRow>
          <DetailRow label="Scopes">
            <Mono>openid email profile</Mono>
          </DetailRow>
        </dl>
      </Card>
      <Show
        when={settings.data.connection}
        fallback={
          <Card flush>
            <EmptyState
              icon="shield"
              title="No SSO connection"
              description="Set one up with your identity provider's issuer URL, client ID and secret, and the email domains it signs in."
            />
          </Card>
        }
      >
        {(connection) => (
          <Card
            title={connection().name}
            actions={
              <div class="flex items-center gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={testing()}
                  onClick={() => void runTest(connection().issuer)}
                >
                  <Icon name="zap" class="size-3.5" />
                  {testing() ? "Testing…" : "Test connection"}
                </Button>
                <Show when={settings.data.canEdit}>
                  <RowMenu label="Actions for the SSO connection">
                    <MenuItem
                      destructive
                      data-agent-confirm
                      aria-label="Remove the SSO connection"
                      onSelect={() => void onRemove()}
                    >
                      <MenuItemIcon>
                        <Icon name="trash" class="size-4" />
                      </MenuItemIcon>
                      Remove connection
                    </MenuItem>
                  </RowMenu>
                </Show>
              </div>
            }
            flush
          >
            <dl class="m-0 divide-y divide-line">
              <DetailRow label="Status">
                <Show when={connection().enabled} fallback={<Badge tone="neutral">Disabled</Badge>}>
                  <Badge tone="success">Enabled</Badge>
                </Show>
                <Show when={connection().requireSso}>
                  <Badge tone="warning">Required for its domains</Badge>
                </Show>
              </DetailRow>
              <DetailRow label="Issuer">
                <Mono class="min-w-0 truncate">{connection().issuer}</Mono>
              </DetailRow>
              <DetailRow label="Client ID">
                <Mono class="min-w-0 truncate">{connection().clientId}</Mono>
              </DetailRow>
              <DetailRow label="Client secret">
                <span class="text-[0.8125rem] text-muted">
                  {connection().hasClientSecret
                    ? "Stored encrypted; never shown again"
                    : "None (public client with PKCE)"}
                </span>
              </DetailRow>
              <DetailRow label="Email domains">
                <div class="flex flex-wrap gap-1">
                  <For each={connection().domains}>{(domain) => <Badge>{domain}</Badge>}</For>
                </div>
              </DetailRow>
              <DetailRow label="New people join as">
                <span class="text-sm">
                  {connection().defaultRole === "admin" ? "Admin" : "Member"}
                </span>
              </DetailRow>
              <Show when={connection().trustEmail}>
                <DetailRow label="Email verification">
                  <span class="text-[0.8125rem] text-muted">
                    Trusted without an email_verified claim
                  </span>
                </DetailRow>
              </Show>
            </dl>
            <Show when={result()}>{(outcome) => <TestOutcome result={outcome()} />}</Show>
          </Card>
        )}
      </Show>
      <ConfirmDialog controller={confirm.controller} />
    </SettingsSection>
  );
}

function TestOutcome(props: { result: TestResult }) {
  return (
    <div
      role="status"
      class={`flex items-start gap-2.5 border-t px-5 py-3 text-[0.8125rem] ${
        props.result.ok
          ? "border-line bg-emerald-50/60 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200"
          : "border-line bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300"
      }`}
    >
      <Icon name={props.result.ok ? "circleCheck" : "x"} class="mt-0.5 size-4 shrink-0" />
      {props.result.ok ? (
        <span class="flex min-w-0 flex-col gap-0.5">
          <span class="font-medium">
            Discovery document and {props.result.keys} signing{" "}
            {props.result.keys === 1 ? "key" : "keys"} found
          </span>
          <span class="truncate opacity-80">Authorize: {props.result.authorizationEndpoint}</span>
          <span class="truncate opacity-80">Token: {props.result.tokenEndpoint}</span>
        </span>
      ) : (
        <span>{props.result.error}</span>
      )}
    </div>
  );
}

interface ConnectionValues extends Record<string, unknown> {
  name: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
  domains: string;
  defaultRole: string;
  enabled: boolean;
  requireSso: boolean;
  trustEmail: boolean;
}

function ConnectionDrawer() {
  const settings = useQuery(() => convexQuery(api.sso.settings, {}));
  const save = useConvexAction(api.sso.saveConnection);
  const test = useConvexAction(api.sso.testConnection);
  const [open, setOpen] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [checked, setChecked] = createSignal<string | null>(null);

  const initial = (): ConnectionValues => {
    const connection = settings.data.connection;
    return {
      name: connection?.name ?? "",
      issuer: connection?.issuer ?? "",
      clientId: connection?.clientId ?? "",
      clientSecret: "",
      domains: connection?.domains.join(", ") ?? "",
      defaultRole: connection?.defaultRole ?? "member",
      enabled: connection?.enabled ?? true,
      requireSso: connection?.requireSso ?? false,
      trustEmail: connection?.trustEmail ?? false,
    };
  };

  const form = createForm<ConnectionValues>({
    defaultValues: initial(),
    onSubmit: async (values) => {
      setError(null);
      try {
        await save({
          name: values.name,
          issuer: values.issuer,
          clientId: values.clientId,
          // Empty keeps the stored secret; a new value replaces it.
          ...(values.clientSecret ? { clientSecret: values.clientSecret } : {}),
          domains: values.domains.split(/[\s,]+/).filter(Boolean),
          defaultRole: values.defaultRole === "admin" ? "admin" : "member",
          enabled: values.enabled,
          requireSso: values.requireSso,
          trustEmail: values.trustEmail,
        });
        setOpen(false);
        toast("SSO connection saved");
      } catch (cause) {
        setError(toAppError(cause).message);
      }
    },
  });

  const checkIssuer = async () => {
    setChecked(null);
    setError(null);
    try {
      const outcome = await test({ issuer: form.values().issuer });
      if (outcome.ok) {
        setChecked(
          `Found ${outcome.issuer} with ${outcome.keys} signing ${outcome.keys === 1 ? "key" : "keys"}.`,
        );
      } else setError(outcome.error);
    } catch (cause) {
      setError(toAppError(cause).message);
    }
  };

  return (
    <FormDrawer
      trigger={settings.data.connection ? "Edit connection" : "Set up SSO"}
      triggerVariant={settings.data.connection ? "outline" : "solid"}
      title={settings.data.connection ? "Edit SSO connection" : "Set up single sign-on"}
      description="An OpenID Connect application at your identity provider."
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          form.reset(initial());
          setError(null);
          setChecked(null);
        }
        setOpen(next);
      }}
      onSubmit={() => void form.submit()}
      submitLabel="Save connection"
      submitting={form.isSubmitting()}
    >
      <FormGroup title="Identity provider">
        <TextField
          label="Name"
          description="Shown to people when they sign in, e.g. “Okta”."
          placeholder="Okta"
          value={form.values().name}
          onValueChange={(value) => form.setValue("name", value)}
        />
        <TextField
          label="Issuer URL"
          type="url"
          description="Its discovery document is read from <issuer>/.well-known/openid-configuration."
          placeholder="https://example.okta.com"
          value={form.values().issuer}
          onValueChange={(value) => form.setValue("issuer", value)}
        />
        <div class="flex items-center gap-2">
          <Button
            size="sm"
            disabled={!form.values().issuer.trim()}
            onClick={() => void checkIssuer()}
          >
            <Icon name="zap" class="size-3.5" />
            Test connection
          </Button>
          <Show when={checked()}>
            {(message) => (
              <span class="text-xs text-emerald-700 dark:text-emerald-300">{message()}</span>
            )}
          </Show>
        </div>
        <TextField
          label="Client ID"
          value={form.values().clientId}
          onValueChange={(value) => form.setValue("clientId", value)}
        />
        <PasswordField
          label="Client secret"
          description={
            settings.data.connection?.hasClientSecret
              ? "A secret is stored. Leave empty to keep it."
              : settings.data.canSealSecrets
                ? "Encrypted before it is stored; never shown again."
                : "Set the TESSERA_ENCRYPTION_KEY deployment variable first (docs/SSO.md)."
          }
          autocomplete="new-password"
          value={form.values().clientSecret}
          onValueChange={(value) => form.setValue("clientSecret", value)}
        />
      </FormGroup>
      <FormGroup
        title="Who signs in"
        description="People whose verified email is in these domains use this connection."
      >
        <TextField
          label="Email domains"
          description="Separate several with commas."
          placeholder="example.com, example.org"
          value={form.values().domains}
          onValueChange={(value) => form.setValue("domains", value)}
        />
        <SelectField
          label="New people join as"
          options={ROLE_OPTIONS}
          value={form.values().defaultRole}
          onValueChange={(value) => form.setValue("defaultRole", value ?? "member")}
        />
        <SwitchField
          label="Enabled"
          description="Show “Sign in with SSO” on the sign-in page."
          checked={form.values().enabled}
          onCheckedChange={(value) => form.setValue("enabled", value)}
        />
        <SwitchField
          label="Require SSO for these domains"
          description="Refuse passwords, passkeys and other providers for these people. Instance owners keep their other methods."
          checked={form.values().requireSso}
          onCheckedChange={(value) => form.setValue("requireSso", value)}
        />
        <SwitchField
          label="Trust emails without email_verified"
          description="For Microsoft Entra ID, which sends no email_verified claim. Only for a provider that owns its users' addresses."
          checked={form.values().trustEmail}
          onCheckedChange={(value) => form.setValue("trustEmail", value)}
        />
      </FormGroup>
      <FormError message={error()} />
    </FormDrawer>
  );
}
