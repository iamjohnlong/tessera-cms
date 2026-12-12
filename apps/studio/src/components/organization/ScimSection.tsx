import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import {
  Button,
  Card,
  EmptyState,
  FormDrawer,
  Icon,
  RelativeTime,
  Skeleton,
  TextField,
  tableClasses,
} from "@tessera-cms/ui";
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
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";

/** SCIM 2.0 provisioning: the endpoint, its tokens, and how groups map to projects. */
export function ScimSection() {
  return (
    <Loading
      fallback={
        <SettingsSection
          id="scim"
          title={t("scimSection.userProvisioningScim")}
          description={t("scimSection.yourIdentityProviderCreatesUpdatesAnd")}
          actions={<Skeleton class="h-8 w-32" />}
        >
          <Card flush>
            <RowsSkeleton rows={3} />
          </Card>
        </SettingsSection>
      }
    >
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
      title={t("scimSection.userProvisioningScim")}
      description={t("scimSection.yourIdentityProviderCreatesUpdatesAnd")}
      actions={
        <Show
          when={settings.data.canEdit}
          fallback={<ViewOnlyBadge permission={t("scimSection.instanceOwner")} />}
        >
          <TokenDrawer onCreated={setCreated} />
        </Show>
      }
    >
      <Card title={t("common.endpoint")} flush>
        <dl class="m-0 divide-y divide-line">
          <DetailRow label={t("scimSection.scimBaseUrl")}>
            <Mono class="min-w-0 truncate">{settings.data.baseUrl}</Mono>
            <CopyButton
              value={settings.data.baseUrl}
              label={t("scimSection.copyTheScimBaseUrl")}
              copied={t("scimSection.baseUrlCopied")}
            />
          </DetailRow>
          <DetailRow label={t("scimSection.authentication")}>
            <span class="text-[0.8125rem] text-muted">
              <Trans
                message="scimSection.httpHeaderAuthorizationBearerWithA"
                tags={{
                  code: (children) => <code class="font-mono text-xs text-ink">{children}</code>,
                }}
              />
            </span>
          </DetailRow>
          <DetailRow label={t("scimSection.uniqueIdentifier")}>
            <span class="text-[0.8125rem] text-muted">
              <Trans
                message="scimSection.usernameUsuallyTheWorkEmail"
                tags={{
                  code: (children) => <code class="font-mono text-xs text-ink">{children}</code>,
                }}
              />
            </span>
          </DetailRow>
        </dl>
      </Card>
      <Card title={t("common.tokens")} flush>
        <TokensTable tokens={settings.data.tokens} canEdit={settings.data.canEdit} />
      </Card>
      <Card
        title={t("scimSection.groupMapping")}
        description={t("scimSection.pushGroupsNamedAfterAProject")}
      >
        <div class="flex flex-col gap-3 text-[0.8125rem] leading-5 text-muted">
          <p>
            <Trans
              message="scimSection.nameAGroupTesseraProjectSlug"
              tags={{
                code: (children) => (
                  <code class="rounded bg-canvas px-1.5 py-0.5 font-mono text-xs text-ink">
                    {children}
                  </code>
                ),
                code2: (children) => (
                  <code class="rounded bg-canvas px-1.5 py-0.5 font-mono text-xs text-ink">
                    {children}
                  </code>
                ),
                span: (children) => <span class="text-ink">{children}</span>,
                span2: (children) => <span class="text-ink">{children}</span>,
                span3: (children) => <span class="text-ink">{children}</span>,
                span4: (children) => <span class="text-ink">{children}</span>,
                span5: (children) => <span class="text-ink">{children}</span>,
                span6: (children) => <span class="text-ink">{children}</span>,
              }}
            />
          </p>
          <p>{t("scimSection.someoneInSeveralGroupsForOne")}</p>
        </div>
      </Card>
      <Dialog open={created() !== null} onOpenChange={(open) => !open && setCreated(null)}>
        <DialogBackdrop />
        <DialogContent class="w-full max-w-lg">
          <div class="flex flex-col gap-4">
            <div class="flex flex-col gap-1.5">
              <DialogTitle class="text-base font-semibold">
                {t("scimSection.copyYourScimToken")}
              </DialogTitle>
              <DialogDescription class="text-[0.8125rem] text-muted">
                {t("scimSection.pasteItIntoYourIdentityProviders")}
              </DialogDescription>
            </div>
            <div class="flex items-start gap-2 rounded-lg border border-line bg-canvas py-2 pe-2 ps-3">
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
                  toast(t("common.tokenCopied"));
                }}
              >
                <Icon name="copy" class="size-3.5" />
                {t("scimSection.copy")}
              </Button>
              <DialogClose data-variant="solid">{t("common.done")}</DialogClose>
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
      title: t("scimSection.revoke", { name }),
      description: t("scimSection.provisioningWithThisTokenStopsWorking"),
      action: t("scimSection.revokeToken"),
    });
    if (!confirmed) return;
    try {
      await revoke({ tokenId });
      toast(t("scimSection.scimTokenRevoked"), { description: name });
    } catch (error) {
      toast(t("scimSection.couldntRevokeTheToken"), { description: toAppError(error).message });
    }
  };

  return (
    <Show
      when={props.tokens.length > 0}
      fallback={
        <EmptyState
          icon="key"
          title={t("scimSection.noScimTokens")}
          description={t("scimSection.createOneForYourIdentityProvider")}
        />
      }
    >
      <div class={tableClasses.scroller}>
        <table class={tableClasses.table} aria-label={t("scimSection.scimTokens")}>
          <thead class={tableClasses.head}>
            <tr>
              <th class={tableClasses.headCell}>{t("common.name")}</th>
              <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>
                {t("common.token")}
              </th>
              <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>
                {t("common.created")}
              </th>
              <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>
                {t("scimSection.lastUsed")}
              </th>
              <th class={tableClasses.headCell}>
                <span class="sr-only">{t("common.actions")}</span>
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
                    <Show when={token.lastUsedAt} fallback={t("common.never")}>
                      {(time) => <RelativeTime time={time()} />}
                    </Show>
                  </td>
                  <td class={`${tableClasses.cell} w-px`}>
                    <Show when={props.canEdit}>
                      <div class="flex justify-end">
                        <RowMenu label={t("scimSection.actionsForScimToken", { name: token.name })}>
                          <MenuItem
                            destructive
                            data-agent-confirm
                            aria-label={t("scimSection.revokeScimToken", { name: token.name })}
                            onSelect={() => void onRevoke(token._id, token.name)}
                          >
                            <MenuItemIcon>
                              <Icon name="x" class="size-4" />
                            </MenuItemIcon>
                            {t("scimSection.revokeToken")}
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
      trigger={t("scimSection.createScimToken")}
      triggerVariant="outline"
      title={t("scimSection.createScimToken")}
      description={t("scimSection.aBearerTokenForYourIdentity")}
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          form.reset({ name: "" });
          setError(null);
        }
        setOpen(next);
      }}
      onSubmit={() => void form.submit()}
      submitLabel={t("scimSection.createToken")}
      submitting={form.isSubmitting()}
    >
      <FormGroup title={t("common.token")}>
        <TextField
          label={t("common.name")}
          description={t("scimSection.theIdentityProviderThatUsesIt")}
          placeholder={t("scimSection.okta")}
          value={form.values().name}
          onValueChange={(value) => form.setValue("name", value)}
        />
      </FormGroup>
      <FormError message={error()} />
    </FormDrawer>
  );
}
