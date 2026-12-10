import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { PERMISSION_INFO } from "@tessera/core";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FormDrawer,
  Icon,
  MultiSelectField,
  RelativeTime,
  SelectField,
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
import { TokenAliasField } from "~/components/environments/TokenAliasField";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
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
} from "./parts";
import { TokenRoleField } from "./RoleAccess";
import {
  IpAllowlistDialog,
  IpAllowlistField,
  ipAllowlistEntries,
  ipAllowlistError,
  type RestrictableToken,
} from "./TokenIpAllowlist";

/** Where the deployment serves HTTP actions; the GraphQL endpoint lives there. */
const SITE_URL = import.meta.env.VITE_CONVEX_SITE_URL as string | undefined;

const ACCESS_OPTIONS = [
  { value: "published", label: "Published content" },
  { value: "preview", label: "Published and draft content (preview)" },
];
const STAGES_BY_ACCESS: Record<string, string[]> = {
  published: ["PUBLISHED"],
  preview: ["DRAFT", "PUBLISHED"],
};
/** Write permissions a token may have, with the short label the token list shows. */
const WRITE_OPTIONS = (
  [
    ["content:create", "Create"],
    ["content:update", "Update"],
    ["content:delete", "Delete"],
    ["content:publish", "Publish"],
    ["schema:write", "Schema"],
    ["settings:write", "Settings"],
    ["members:manage", "Roles"],
  ] as const
).map(([permission, short]) => ({
  value: permission,
  label:
    permission === "members:manage"
      ? "Edit custom roles (for the CLI)"
      : permission === "schema:write" || permission === "settings:write"
        ? `${PERMISSION_INFO[permission].label} (for the CLI)`
        : PERMISSION_INFO[permission].label,
  short,
}));
const EXPIRY_OPTIONS = [
  { value: "never", label: "Never" },
  { value: "30", label: "In 30 days" },
  { value: "90", label: "In 90 days" },
  { value: "365", label: "In a year" },
];

const DAY_MS = 24 * 60 * 60 * 1000;
/** MCP OAuth access levels (backend lib/oauth.ts `OAUTH_SCOPES`), as the token list names them. */
const OAUTH_LEVELS: Record<string, string> = {
  "content:read": "Read content",
  "content:write": "Edit content",
  "schema:write": "Manage schema",
};

export function ApiTokensSection() {
  const workspace = useWorkspace();
  const [created, setCreated] = createSignal<string | null>(null);

  return (
    <SettingsSection
      id="api-tokens"
      title="API tokens"
      description={
        <>
          Tokens read, and with write permissions change, this environment's content over the
          GraphQL and REST APIs. Send one as{" "}
          <code class="font-mono text-xs text-ink">Authorization: Bearer …</code>.
        </>
      }
      actions={
        <Show
          when={workspace().permissions.includes("settings:write")}
          fallback={<ViewOnlyBadge permission="settings:write" />}
        >
          <TokenDrawer onCreated={setCreated} />
        </Show>
      }
    >
      <Show when={SITE_URL}>
        {(site) => (
          <Card title="Endpoints" flush>
            <dl class="m-0 divide-y divide-line">
              <DetailRow label="GraphQL">
                <Mono class="min-w-0 truncate">{`${site()}/graphql`}</Mono>
                <CopyButton
                  value={`${site()}/graphql`}
                  label="Copy the GraphQL endpoint"
                  copied="Endpoint copied"
                />
              </DetailRow>
              <DetailRow label="REST">
                <Mono class="min-w-0 truncate">{`${site()}/rest/v1`}</Mono>
                <CopyButton
                  value={`${site()}/rest/v1`}
                  label="Copy the REST base URL"
                  copied="Endpoint copied"
                />
              </DetailRow>
              <DetailRow label="OpenAPI">
                <Mono class="min-w-0 truncate">{`${site()}/rest/v1/openapi.json`}</Mono>
                <CopyButton
                  value={`${site()}/rest/v1/openapi.json`}
                  label="Copy the OpenAPI document URL"
                  copied="URL copied"
                />
              </DetailRow>
              {/* AI-04: MCP clients connect here, with a token or through OAuth (docs/MCP.md). */}
              <DetailRow label="MCP">
                <Mono class="min-w-0 truncate">{`${site()}/mcp`}</Mono>
                <CopyButton
                  value={`${site()}/mcp`}
                  label="Copy the MCP server URL"
                  copied="URL copied"
                />
              </DetailRow>
            </dl>
          </Card>
        )}
      </Show>
      <Card title="Tokens" flush>
        <Loading fallback={<RowsSkeleton />}>
          <TokensTable />
        </Loading>
      </Card>
      <Dialog open={created() !== null} onOpenChange={(open) => !open && setCreated(null)}>
        <DialogBackdrop />
        <DialogContent class="w-full max-w-lg">
          <div class="flex flex-col gap-4">
            <div class="flex flex-col gap-1.5">
              <DialogTitle class="text-base font-semibold">Copy your token</DialogTitle>
              <DialogDescription class="text-[0.8125rem] text-muted">
                This is the only time it is shown. Store it somewhere safe; if it's lost, revoke it
                and create another.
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

function TokensTable() {
  const workspace = useWorkspace();
  const tokens = useQuery(() =>
    convexQuery(api.apiTokens.list, { projectId: workspace().project._id }),
  );
  const revoke = useConvexMutation(api.apiTokens.revoke);
  const confirm = createConfirm<Confirmation>();
  // IP allowlists (TokenIpAllowlist.tsx): the token whose allowlist is being edited.
  const [restricting, setRestricting] = createSignal<RestrictableToken | null>(null);
  const environmentTokens = () =>
    tokens.data.filter((token) => token.environmentId === workspace().environment._id);
  const stageName = (apiId: string) =>
    workspace().environment.stages.find((stage) => stage.apiId === apiId)?.displayName ?? apiId;

  const onRevoke = async (tokenId: Id<"apiTokens">, name: string) => {
    const confirmed = await confirm({
      title: `Revoke ${name}?`,
      description: "Requests with this token fail from now on.",
      action: "Revoke token",
    });
    if (!confirmed) return;
    try {
      await revoke({ tokenId });
      toast("Token revoked", { description: name });
    } catch (error) {
      toast("Couldn't revoke the token", { description: toAppError(error).message });
    }
  };

  return (
    <Show
      when={environmentTokens().length > 0}
      fallback={
        <EmptyState
          icon="key"
          title="No API tokens yet"
          description={`Create one for each site or app that reads ${workspace().environment.displayName} content, so you can revoke them one by one.`}
        />
      }
    >
      <div class={tableClasses.scroller}>
        <table class={tableClasses.table} aria-label="API tokens">
          <thead class={tableClasses.head}>
            <tr>
              <th class={tableClasses.headCell}>Name</th>
              <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>Token</th>
              <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.lg}`}>Reads</th>
              <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.lg}`}>Writes</th>
              <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>Last used</th>
              <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>Expires</th>
              <th class={tableClasses.headCell}>
                <span class="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <For each={environmentTokens()}>
              {(token) => (
                <tr class={tableClasses.row}>
                  <td class={`${tableClasses.cell} font-medium min-w-32 wrap-anywhere`}>
                    <span class="inline-flex items-center gap-2">
                      {token.name}
                      <Show when={token.alias}>
                        {(alias) => <Badge tone="info">Follows {alias()}</Badge>}
                      </Show>
                      <Show when={token.ipAllowlist?.length}>
                        {(count) => (
                          <Badge tone="neutral">
                            {count() === 1 ? "1 IP range" : `${count()} IP ranges`}
                          </Badge>
                        )}
                      </Show>
                      {/* AI-04: an MCP client someone connected through OAuth (docs/MCP.md). */}
                      <Show when={token.oauth}>
                        {(grant) => (
                          <Badge tone="info">
                            MCP · {OAUTH_LEVELS[grant().scope] ?? grant().scope}
                          </Badge>
                        )}
                      </Show>
                    </span>
                  </td>
                  <td class={`${tableClasses.cell} whitespace-nowrap ${tableClasses.hideBelow.sm}`}>
                    <span class="inline-flex items-center gap-0.5">
                      <Mono>{token.prefix}••••••••</Mono>
                      <CopyButton
                        value={token.prefix}
                        label={`Copy the prefix of ${token.name}`}
                        copied="Token prefix copied"
                      />
                    </span>
                  </td>
                  <td class={`${tableClasses.cell} ${tableClasses.hideBelow.lg}`}>
                    <div class="flex gap-1">
                      <For each={token.stages}>
                        {(stage) => (
                          <Badge tone={stage === "PUBLISHED" ? "success" : "neutral"}>
                            {stageName(stage)}
                          </Badge>
                        )}
                      </For>
                    </div>
                  </td>
                  <td class={`${tableClasses.cell} ${tableClasses.hideBelow.lg}`}>
                    <div class="flex flex-wrap gap-1">
                      <For
                        each={WRITE_OPTIONS.filter((option) =>
                          token.permissions.includes(option.value),
                        )}
                        fallback={<span class="text-[0.8125rem] text-muted">Read-only</span>}
                      >
                        {(option) => <Badge tone="warning">{option.short}</Badge>}
                      </For>
                    </div>
                  </td>
                  <td
                    class={`${tableClasses.cell} text-[0.8125rem] whitespace-nowrap text-muted ${tableClasses.hideBelow.md}`}
                  >
                    <Show when={token.lastUsedAt} fallback="Never">
                      {(time) => <RelativeTime time={time()} />}
                    </Show>
                  </td>
                  <td
                    class={`${tableClasses.cell} text-[0.8125rem] whitespace-nowrap text-muted ${tableClasses.hideBelow.md}`}
                  >
                    <Show when={token.oauth?.refreshExpiresAt ?? token.expiresAt} fallback="Never">
                      {(time) => (
                        <Show
                          when={time() > Date.now()}
                          fallback={<Badge tone="danger">Expired</Badge>}
                        >
                          <RelativeTime time={time()} />
                        </Show>
                      )}
                    </Show>
                  </td>
                  <td class={`${tableClasses.cell} w-px`}>
                    <Show when={workspace().permissions.includes("settings:write")}>
                      <div class="flex justify-end">
                        <RowMenu label={`Actions for token ${token.name}`}>
                          <MenuItem
                            aria-label={`Restrict IP addresses of ${token.name}`}
                            onSelect={() => setRestricting(token)}
                          >
                            <MenuItemIcon>
                              <Icon name="shield" class="size-4" />
                            </MenuItemIcon>
                            Restrict IP addresses…
                          </MenuItem>
                          <MenuItem
                            destructive
                            aria-label={`Revoke token ${token.name}`}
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
      <IpAllowlistDialog token={restricting()} onClose={() => setRestricting(null)} />
    </Show>
  );
}

interface TokenFormValues extends Record<string, unknown> {
  name: string;
  access: string;
  writes: string[];
  expiry: string;
  /** Content permissions: the custom role whose rules the token follows, or "" for none. */
  roleId: Id<"roles"> | "";
  /** An environment alias the token follows (components/environments), or "" for this one. */
  alias: string;
  /** SEC-05: addresses and CIDR ranges, one per line; empty: any address. */
  ipAllowlist: string;
}

const EMPTY_TOKEN: TokenFormValues = {
  name: "",
  access: "published",
  writes: [],
  expiry: "never",
  roleId: "",
  alias: "",
  ipAllowlist: "",
};

function TokenDrawer(props: { onCreated: (token: string) => void }) {
  const workspace = useWorkspace();
  const create = useConvexMutation(api.apiTokens.create);
  const [open, setOpen] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  const form = createForm<TokenFormValues>({
    defaultValues: EMPTY_TOKEN,
    onSubmit: async (values) => {
      // Mutations return the draft they wrote, so a token that writes content must read drafts.
      if (
        values.writes.some((permission) => permission.startsWith("content:")) &&
        values.access === "published"
      ) {
        setError("A token that writes needs to read drafts: choose “Published and draft content”.");
        return;
      }
      if (ipAllowlistError(values.ipAllowlist)) return;
      const ipAllowlist = ipAllowlistEntries(values.ipAllowlist);
      try {
        const { token } = await create({
          environmentId: workspace().environment._id,
          name: values.name,
          permissions: ["content:read", ...values.writes],
          stages: STAGES_BY_ACCESS[values.access] ?? ["PUBLISHED"],
          ...(values.expiry === "never"
            ? {}
            : { expiresAt: Date.now() + Number(values.expiry) * DAY_MS }),
          ...(values.roleId ? { roleId: values.roleId } : {}),
          ...(values.alias ? { alias: values.alias } : {}),
          ...(ipAllowlist.length > 0 ? { ipAllowlist } : {}),
        });
        setOpen(false);
        props.onCreated(token);
      } catch (cause) {
        setError(toAppError(cause).message);
      }
    },
  });

  return (
    <FormDrawer
      trigger="Create token"
      title="Create API token"
      description={`For the ${workspace().environment.displayName} environment.`}
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          form.reset(EMPTY_TOKEN);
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
          description="Where the token is used, like “Website” or “Mobile app”."
          placeholder="Website"
          value={form.values().name}
          onValueChange={(value) => form.setValue("name", value)}
        />
        <TokenAliasField
          value={form.values().alias}
          onValueChange={(value) => form.setValue("alias", value)}
        />
        <SelectField
          label="Expires"
          options={EXPIRY_OPTIONS}
          value={form.values().expiry}
          onValueChange={(value) => form.setValue("expiry", value ?? "never")}
        />
      </FormGroup>
      <FormGroup title="Access" description="What requests with this token may read and change.">
        <SelectField
          label="Can read"
          options={ACCESS_OPTIONS}
          value={form.values().access}
          onValueChange={(value) => form.setValue("access", value ?? "published")}
        />
        <MultiSelectField
          label="Can write"
          description="Content writes let the token run mutations; schema, settings and role changes let the CLI apply tessera.config.ts. Leave empty for a read-only token."
          placeholder="Nothing (read-only)"
          options={WRITE_OPTIONS}
          value={form.values().writes}
          onValueChange={(value) => form.setValue("writes", value)}
        />
        {/* Content permissions: a custom role's content rules and field access (RoleAccess.tsx). */}
        <TokenRoleField
          value={form.values().roleId}
          onValueChange={(value) => form.setValue("roleId", value)}
        />
        <IpAllowlistField
          value={form.values().ipAllowlist}
          onValueChange={(value) => form.setValue("ipAllowlist", value)}
        />
      </FormGroup>
      <FormError message={error()} />
    </FormDrawer>
  );
}
