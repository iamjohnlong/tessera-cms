import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import {
  Button,
  Card,
  EmptyState,
  FormDrawer,
  Icon,
  RelativeTime,
  TextField,
  tableClasses,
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
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";

/** SCIM 2.0 provisioning: the endpoint, its tokens, and how groups map to projects. */
export function ScimSection() {
  return (
    <Loading fallback={<RowsSkeleton rows={3} />}>
      <Scim />
    </Loading>
  );
}

function Scim() {
  const settings = useQuery(() => convexQuery(api.scim.settings, {}));
  const [created, setCreated] = createSignal<string | null>(null);

  return (
    <SettingsSection
      id="scim"
      title="User provisioning (SCIM)"
      description={
        <>
          Your identity provider creates, updates and deactivates people here, and its groups grant
          project roles. Deactivated people are signed out everywhere and lose their project access;
          their history stays.
        </>
      }
      actions={
        <Show when={settings.data.canEdit} fallback={<ViewOnlyBadge permission="instance owner" />}>
          <TokenDrawer onCreated={setCreated} />
        </Show>
      }
    >
      <Card title="Endpoint" flush>
        <dl class="m-0 divide-y divide-line">
          <DetailRow label="SCIM base URL">
            <Mono class="min-w-0 truncate">{settings.data.baseUrl}</Mono>
            <CopyButton
              value={settings.data.baseUrl}
              label="Copy the SCIM base URL"
              copied="Base URL copied"
            />
          </DetailRow>
          <DetailRow label="Authentication">
            <span class="text-[0.8125rem] text-muted">
              HTTP header <code class="font-mono text-xs text-ink">Authorization: Bearer …</code>{" "}
              with a SCIM token
            </span>
          </DetailRow>
          <DetailRow label="Unique identifier">
            <span class="text-[0.8125rem] text-muted">
              <code class="font-mono text-xs text-ink">userName</code> (usually the work email)
            </span>
          </DetailRow>
        </dl>
      </Card>
      <Card title="Tokens" flush>
        <TokensTable tokens={settings.data.tokens} canEdit={settings.data.canEdit} />
      </Card>
      <Card
        title="Group mapping"
        description="Push groups named after a project and role to give their members that role."
      >
        <div class="flex flex-col gap-3 text-[0.8125rem] leading-5 text-muted">
          <p>
            Name a group{" "}
            <code class="rounded bg-canvas px-1.5 py-0.5 font-mono text-xs text-ink">
              tessera:&lt;project slug&gt;:&lt;role key&gt;
            </code>
            , for example{" "}
            <code class="rounded bg-canvas px-1.5 py-0.5 font-mono text-xs text-ink">
              tessera:demo:editor
            </code>
            . Role keys are <span class="text-ink">owner</span>, <span class="text-ink">admin</span>
            , <span class="text-ink">developer</span>, <span class="text-ink">editor</span>,{" "}
            <span class="text-ink">contributor</span>, <span class="text-ink">viewer</span>, or a
            custom role's key.
          </p>
          <p>
            Someone in several groups for one project gets the role with the most permissions.
            Removing them from the group removes the role it granted; memberships added in the
            Studio are never removed by SCIM. Other groups are kept but grant nothing.
          </p>
        </div>
      </Card>
      <Dialog open={created() !== null} onOpenChange={(open) => !open && setCreated(null)}>
        <DialogBackdrop />
        <DialogContent class="w-full max-w-lg">
          <div class="flex flex-col gap-4">
            <div class="flex flex-col gap-1.5">
              <DialogTitle class="text-base font-semibold">Copy your SCIM token</DialogTitle>
              <DialogDescription class="text-[0.8125rem] text-muted">
                Paste it into your identity provider's provisioning settings. This is the only time
                it is shown.
              </DialogDescription>
            </div>
            <div class="flex items-start gap-2 rounded-lg border border-line bg-canvas py-2 pr-2 pl-3">
              <Icon name="key" class="mt-0.5 size-3.5 shrink-0 text-muted" />
              <code class="min-w-0 flex-1 font-mono text-xs leading-5 break-all select-all">
                {created()}
              </code>
            </div>
            <div class="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  void navigator.clipboard.writeText(created() ?? "");
                  toast("Token copied");
                }}
              >
                <Icon name="copy" class="size-3.5" />
                Copy
              </Button>
              <DialogClose data-variant="solid">Done</DialogClose>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </SettingsSection>
  );
}

function TokensTable(props: {
  tokens: {
    _id: Id<"scimTokens">;
    name: string;
    prefix: string;
    createdAt: number;
    lastUsedAt: number | null;
  }[];
  canEdit: boolean;
}) {
  const revoke = useConvexMutation(api.scim.revokeToken);
  const confirm = createConfirm<Confirmation>();

  const onRevoke = async (tokenId: Id<"scimTokens">, name: string) => {
    const confirmed = await confirm({
      title: `Revoke ${name}?`,
      description: "Provisioning with this token stops working at once.",
      action: "Revoke token",
    });
    if (!confirmed) return;
    try {
      await revoke({ tokenId });
      toast("SCIM token revoked", { description: name });
    } catch (error) {
      toast("Couldn't revoke the token", { description: toAppError(error).message });
    }
  };

  return (
    <Show
      when={props.tokens.length > 0}
      fallback={
        <EmptyState
          icon="key"
          title="No SCIM tokens"
          description="Create one for your identity provider to start provisioning."
        />
      }
    >
      <div class={tableClasses.scroller}>
        <table class={tableClasses.table} aria-label="SCIM tokens">
          <thead class={tableClasses.head}>
            <tr>
              <th class={tableClasses.headCell}>Name</th>
              <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>Token</th>
              <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>Created</th>
              <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>Last used</th>
              <th class={tableClasses.headCell}>
                <span class="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <For each={props.tokens}>
              {(token) => (
                <tr class={tableClasses.row}>
                  <td class={`${tableClasses.cell} font-medium min-w-32 wrap-anywhere`}>
                    {token.name}
                  </td>
                  <td class={`${tableClasses.cell} whitespace-nowrap ${tableClasses.hideBelow.sm}`}>
                    <Mono>{token.prefix}••••••••</Mono>
                  </td>
                  <td
                    class={`${tableClasses.cell} text-[0.8125rem] whitespace-nowrap text-muted ${tableClasses.hideBelow.md}`}
                  >
                    <RelativeTime time={token.createdAt} />
                  </td>
                  <td
                    class={`${tableClasses.cell} text-[0.8125rem] whitespace-nowrap text-muted ${tableClasses.hideBelow.sm}`}
                  >
                    <Show when={token.lastUsedAt} fallback="Never">
                      {(time) => <RelativeTime time={time()} />}
                    </Show>
                  </td>
                  <td class={`${tableClasses.cell} w-px`}>
                    <Show when={props.canEdit}>
                      <div class="flex justify-end">
                        <RowMenu label={`Actions for SCIM token ${token.name}`}>
                          <MenuItem
                            destructive
                            data-agent-confirm
                            aria-label={`Revoke SCIM token ${token.name}`}
                            onSelect={() => void onRevoke(token._id, token.name)}
                          >
                            <MenuItemIcon>
                              <Icon name="x" class="size-4" />
                            </MenuItemIcon>
                            Revoke token
                          </MenuItem>
                        </RowMenu>
                      </div>
                    </Show>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </div>
      <ConfirmDialog controller={confirm.controller} />
    </Show>
  );
}

function TokenDrawer(props: { onCreated: (token: string) => void }) {
  const create = useConvexMutation(api.scim.createToken);
  const [open, setOpen] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const form = createForm<{ name: string }>({
    defaultValues: { name: "" },
    onSubmit: async (values) => {
      try {
        const { token } = await create({ name: values.name });
        setOpen(false);
        props.onCreated(token);
      } catch (cause) {
        setError(toAppError(cause).message);
      }
    },
  });

  return (
    <FormDrawer
      trigger="Create SCIM token"
      triggerVariant="outline"
      title="Create SCIM token"
      description="A bearer token for your identity provider's provisioning app."
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          form.reset({ name: "" });
          setError(null);
        }
        setOpen(next);
      }}
      onSubmit={() => void form.submit()}
      submitLabel="Create token"
      submitting={form.isSubmitting()}
    >
      <FormGroup title="Token">
        <TextField
          label="Name"
          description="The identity provider that uses it, like “Okta” or “Entra ID”."
          placeholder="Okta"
          value={form.values().name}
          onValueChange={(value) => form.setValue("name", value)}
        />
      </FormGroup>
      <FormError message={error()} />
    </FormDrawer>
  );
}
