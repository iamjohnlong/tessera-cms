import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Icon,
  NumberField,
  PasswordField,
  RelativeTime,
  SwitchField,
  TextField,
  tableClasses,
} from "@tessera/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { MenuItem, MenuItemIcon } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { api } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import type { FormErrors } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import {
  type Confirmation,
  ConfirmDialog,
  FormError,
  Mono,
  RowMenu,
  RowsSkeleton,
  SettingsSection,
  ViewOnlyBadge,
} from "./parts";

/** Delivery settings as the backend returns them (convex/delivery.ts `get`). */
interface Saved {
  enabled: boolean;
  sMaxAge: number;
  staleWhileRevalidate: number;
  staleIfError: number;
  cacheTokenReads: boolean;
  edgePurgeUrl: string | null;
  hasEdgePurgeSecret: boolean;
  cloudflareZoneId: string | null;
  hasCloudflareApiToken: boolean;
  canSealSecrets: boolean;
}

/** The form: secrets are only ever typed in, never shown; `clear…` removes a stored one. */
interface Draft {
  enabled: boolean;
  sMaxAge: number;
  staleWhileRevalidate: number;
  staleIfError: number;
  cacheTokenReads: boolean;
  edgePurgeUrl: string;
  edgePurgeSecret: string;
  clearEdgePurgeSecret: boolean;
  cloudflareZoneId: string;
  cloudflareApiToken: string;
  clearCloudflareApiToken: boolean;
}

const toDraft = (saved: Saved): Draft => ({
  enabled: saved.enabled,
  sMaxAge: saved.sMaxAge,
  staleWhileRevalidate: saved.staleWhileRevalidate,
  staleIfError: saved.staleIfError,
  cacheTokenReads: saved.cacheTokenReads,
  edgePurgeUrl: saved.edgePurgeUrl ?? "",
  edgePurgeSecret: "",
  clearEdgePurgeSecret: false,
  cloudflareZoneId: saved.cloudflareZoneId ?? "",
  cloudflareApiToken: "",
  clearCloudflareApiToken: false,
});

const PURGE_STATUSES: Record<
  string,
  { label: string; tone: "success" | "danger" | "warning" | "neutral" }
> = {
  done: { label: "Purged", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  sending: { label: "Sending", tone: "neutral" },
  queued: { label: "Queued", tone: "warning" },
};

/** What caused a purge, in the Studio's words. */
const REASONS: Record<string, string> = {
  "entry.publish": "Entry published",
  "entry.unpublish": "Entry unpublished",
  "entry.delete": "Entry deleted",
  "entry.restore": "Entry restored",
  "entry.purge": "Entry purged from trash",
  "asset.create": "Asset uploaded",
  "asset.update": "Asset changed",
  "asset.delete": "Asset deleted",
  "schema.apply": "Schema changed",
  "publicAccess.update": "Public API changed",
  "environment.promote": "Alias promoted",
  "token.revoke": "Token revoked",
  "token.update": "Token restricted",
  "delivery.update": "Caching turned off",
  manual: "Purge everything",
  test: "Test purge",
};

/** CDN caching of the Content API (CDN-01..03): cache lifetimes, purge targets, recent purges. */
export function DeliverySection() {
  const workspace = useWorkspace();
  const environmentId = () => workspace().environment._id;
  const settings = useQuery(() =>
    convexQuery(api.delivery.get, { environmentId: environmentId() }),
  );
  const purgeNow = useConvexMutation(api.delivery.purgeNow);
  const confirm = createConfirm<Confirmation>();
  const canWrite = () => workspace().permissions.includes("settings:write");

  const send = async (kind: "test" | "all") => {
    try {
      await purgeNow({ environmentId: environmentId(), kind });
      toast(kind === "test" ? "Test purge sent" : "Purge sent", {
        description: "Its result shows in Recent purges.",
      });
    } catch (error) {
      toast("Couldn't send the purge", { description: toAppError(error).message });
    }
  };

  const onPurgeAll = async () => {
    const confirmed = await confirm({
      title: "Purge every cached read?",
      description: `Edge caches drop everything they hold for ${workspace().environment.displayName}; the next reads go to Tessera.`,
      action: "Purge everything",
    });
    if (confirmed) await send("all");
  };

  return (
    <SettingsSection
      id="delivery"
      title="Delivery"
      description="How CDNs cache published Content API reads, and where Tessera sends purges when content changes. Drafts, previews and mutations are never cached."
      actions={
        <Show when={canWrite()} fallback={<ViewOnlyBadge permission="settings:write" />}>
          <Button onClick={() => void send("test")}>
            <Icon name="send" class="size-4" />
            Test purge
          </Button>
          <RowMenu label="More delivery actions">
            <MenuItem
              destructive
              data-agent-confirm="Drops every cached read of this environment from edge caches"
              onSelect={() => void onPurgeAll()}
            >
              <MenuItemIcon>
                <Icon name="trash" class="size-4" />
              </MenuItemIcon>
              Purge everything
            </MenuItem>
          </RowMenu>
        </Show>
      }
    >
      <Loading fallback={<RowsSkeleton rows={6} />}>
        <Show when={settings.data}>
          {(saved) => <DeliveryForm saved={saved()} canWrite={canWrite()} />}
        </Show>
      </Loading>
      <PurgeLog />
      <ConfirmDialog controller={confirm.controller} />
    </SettingsSection>
  );
}

function DeliveryForm(props: { saved: Saved; canWrite: boolean }) {
  const workspace = useWorkspace();
  const update = useConvexMutation(api.delivery.update);
  const [draft, setDraft] = createSignal(toDraft(props.saved));
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [fieldErrors, setFieldErrors] = createSignal<FormErrors>({});
  const patch = (next: Partial<Draft>) => setDraft({ ...draft(), ...next });
  const dirty = () => JSON.stringify(draft()) !== JSON.stringify(toDraft(props.saved));
  const disabled = () => !props.canWrite || !draft().enabled;

  const submit = async () => {
    const value = draft();
    setSaving(true);
    setError(null);
    setFieldErrors({});
    // A typed secret replaces the stored one; "Remove" clears it; otherwise it's kept.
    const secret = (typed: string, clear: boolean) =>
      typed.trim() ? { value: typed.trim() } : clear ? { value: null } : {};
    const edgeSecret = secret(value.edgePurgeSecret, value.clearEdgePurgeSecret);
    const cloudflareToken = secret(value.cloudflareApiToken, value.clearCloudflareApiToken);
    try {
      await update({
        environmentId: workspace().environment._id,
        enabled: value.enabled,
        sMaxAge: value.sMaxAge,
        staleWhileRevalidate: value.staleWhileRevalidate,
        staleIfError: value.staleIfError,
        cacheTokenReads: value.cacheTokenReads,
        edgePurgeUrl: value.edgePurgeUrl.trim() || null,
        cloudflareZoneId: value.cloudflareZoneId.trim() || null,
        ...("value" in edgeSecret ? { edgePurgeSecret: edgeSecret.value } : {}),
        ...("value" in cloudflareToken ? { cloudflareApiToken: cloudflareToken.value } : {}),
      });
      patch({
        edgePurgeSecret: "",
        clearEdgePurgeSecret: false,
        cloudflareApiToken: "",
        clearCloudflareApiToken: false,
      });
      toast("Saved delivery settings");
    } catch (cause) {
      const appError = toAppError(cause);
      const byField = fieldErrorsOf(appError);
      setFieldErrors(byField);
      if (Object.keys(byField).length === 0) setError(appError.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      class="flex flex-col gap-5"
      aria-label="Delivery settings"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Card
        title="Caching"
        description="Published reads without a token are public: shared caches keep them, tagged with the project, environment, models and entries they hold, and purged when those change."
      >
        <div class="flex flex-col gap-5">
          <SwitchField
            label="Cache published reads"
            description="Off: every response is private, and nothing is purged."
            disabled={!props.canWrite}
            checked={draft().enabled}
            onCheckedChange={(enabled) => patch({ enabled })}
          />
          <div class="grid gap-x-6 gap-y-4 md:grid-cols-3">
            <NumberField
              label="Fresh for (seconds)"
              description="s-maxage: served from the cache without asking Tessera."
              disabled={disabled()}
              error={fieldErrors()["s-maxage"]}
              value={draft().sMaxAge}
              onValueChange={(sMaxAge) => patch({ sMaxAge: sMaxAge ?? 0 })}
            />
            <NumberField
              label="Stale while refreshing (seconds)"
              description="stale-while-revalidate: served while a fresh copy loads."
              disabled={disabled()}
              error={fieldErrors()["stale-while-revalidate"]}
              value={draft().staleWhileRevalidate}
              onValueChange={(seconds) => patch({ staleWhileRevalidate: seconds ?? 0 })}
            />
            <NumberField
              label="Stale on errors (seconds)"
              description="stale-if-error: served when Tessera can't answer."
              disabled={disabled()}
              error={fieldErrors()["stale-if-error"]}
              value={draft().staleIfError}
              onValueChange={(seconds) => patch({ staleIfError: seconds ?? 0 })}
            />
          </div>
          <SwitchField
            label="Cache token reads at the edge"
            description="Reads with a read-only API token are cached by the Tessera edge Worker only, keyed by the token, and purged when it's revoked. Other caches keep treating them as private."
            disabled={disabled()}
            checked={draft().cacheTokenReads}
            onCheckedChange={(cacheTokenReads) => patch({ cacheTokenReads })}
          />
        </div>
      </Card>

      <Card
        title="Purges"
        description="Where Tessera sends the surrogate keys to purge when content is published, unpublished or deleted, or the schema changes. Configure one or both."
      >
        <div class="flex flex-col gap-6">
          <Show when={!props.saved.canSealSecrets}>
            <p class="rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-[0.8125rem] text-amber-900 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-200">
              Set the <Mono>TESSERA_ENCRYPTION_KEY</Mono> deployment variable (32+ random
              characters) before storing purge secrets.
            </p>
          </Show>
          <fieldset class="flex flex-col gap-4">
            <legend class="mb-3 text-sm font-medium">Tessera edge Worker</legend>
            <TextField
              label="Purge URL"
              type="url"
              placeholder="https://cdn.example.com/__tessera/purge"
              description="The Worker's purge endpoint (packages/edge)."
              disabled={!props.canWrite}
              error={fieldErrors().edgePurgeUrl}
              value={draft().edgePurgeUrl}
              onValueChange={(edgePurgeUrl) => patch({ edgePurgeUrl })}
            />
            <SecretField
              label="Purge secret"
              description="The Worker's PURGE_SECRET."
              stored={props.saved.hasEdgePurgeSecret}
              value={draft().edgePurgeSecret}
              cleared={draft().clearEdgePurgeSecret}
              disabled={!props.canWrite}
              onValueChange={(edgePurgeSecret) => patch({ edgePurgeSecret })}
              onClear={(clearEdgePurgeSecret) => patch({ clearEdgePurgeSecret })}
            />
          </fieldset>
          <fieldset class="flex flex-col gap-4 border-t border-line pt-5">
            <legend class="sr-only">Cloudflare</legend>
            <p class="text-sm font-medium" aria-hidden="true">
              Cloudflare purge by tag
            </p>
            <TextField
              label="Zone ID"
              placeholder="32 hex characters"
              description="The zone serving your Content API, from its Overview page."
              disabled={!props.canWrite}
              error={fieldErrors().cloudflareZoneId}
              value={draft().cloudflareZoneId}
              onValueChange={(cloudflareZoneId) => patch({ cloudflareZoneId })}
            />
            <SecretField
              label="API token"
              description="A token with the zone's Cache Purge permission."
              stored={props.saved.hasCloudflareApiToken}
              value={draft().cloudflareApiToken}
              cleared={draft().clearCloudflareApiToken}
              disabled={!props.canWrite}
              onValueChange={(cloudflareApiToken) => patch({ cloudflareApiToken })}
              onClear={(clearCloudflareApiToken) => patch({ clearCloudflareApiToken })}
            />
          </fieldset>
        </div>
      </Card>

      <FormError message={error()} />
      <Show when={props.canWrite}>
        <div class="flex items-center justify-end gap-3">
          <Show when={dirty()}>
            <span class="text-xs text-muted">Unsaved changes</span>
            <Button variant="ghost" onClick={() => setDraft(toDraft(props.saved))}>
              Discard
            </Button>
          </Show>
          <Button type="submit" variant="solid" disabled={saving() || !dirty()}>
            Save delivery settings
          </Button>
        </div>
      </Show>
    </form>
  );
}

/** A write-only secret: typing replaces the stored one, "Remove" clears it on save. */
function SecretField(props: {
  label: string;
  description: string;
  stored: boolean;
  value: string;
  cleared: boolean;
  disabled: boolean;
  onValueChange: (value: string) => void;
  onClear: (cleared: boolean) => void;
}) {
  return (
    <div class="flex flex-col gap-2">
      <PasswordField
        label={props.label}
        description={
          props.stored && !props.cleared
            ? `${props.description} Stored; type a new one to replace it.`
            : props.description
        }
        autocomplete="new-password"
        disabled={props.disabled}
        value={props.value}
        onValueChange={(value) => props.onValueChange(value)}
      />
      <Show when={props.stored && !props.disabled}>
        <div class="flex items-center gap-2 text-xs text-muted">
          <Show
            when={props.cleared}
            fallback={
              <>
                <Badge tone="success">
                  <Icon name="check" class="size-3" />
                  Stored
                </Badge>
                <Button size="sm" variant="ghost" onClick={() => props.onClear(true)}>
                  Remove {props.label.toLowerCase()}
                </Button>
              </>
            }
          >
            <span>Removed when you save.</span>
            <Button size="sm" variant="ghost" onClick={() => props.onClear(false)}>
              Keep it
            </Button>
          </Show>
        </div>
      </Show>
    </div>
  );
}

/** The environment's most recent purges and how each went. */
function PurgeLog() {
  const workspace = useWorkspace();
  const purges = useQuery(() =>
    convexQuery(api.delivery.purges, { environmentId: workspace().environment._id }),
  );

  return (
    <Card title="Recent purges" flush>
      <Loading fallback={<RowsSkeleton />}>
        <Show
          when={purges.data.length > 0}
          fallback={
            <EmptyState
              icon="zap"
              title="No purges yet"
              description="Once a purge target is set, publishing content sends one here."
            />
          }
        >
          <div class={tableClasses.scroller}>
            <table class={tableClasses.table} aria-label="Recent purges">
              <thead class={tableClasses.head}>
                <tr>
                  <th class={tableClasses.headCell}>When</th>
                  <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>Why</th>
                  <th class={tableClasses.headCell}>Keys</th>
                  <th class={tableClasses.headCell}>Status</th>
                </tr>
              </thead>
              <tbody>
                <For each={purges.data}>
                  {(purge) => (
                    <tr class={tableClasses.row}>
                      <td class={`${tableClasses.cell} whitespace-nowrap text-muted`}>
                        <RelativeTime time={purge.completedAt ?? purge._creationTime} />
                      </td>
                      <td
                        class={`${tableClasses.cell} whitespace-nowrap ${tableClasses.hideBelow.sm}`}
                      >
                        {purge.reasons.map((reason) => REASONS[reason] ?? reason).join(", ")}
                      </td>
                      <td class={`${tableClasses.cell} max-w-0 w-full`}>
                        <span
                          class="block truncate font-mono text-xs text-muted"
                          title={purge.tags.join("\n")}
                        >
                          {purge.tags.join(" ")}
                        </span>
                      </td>
                      <td class={`${tableClasses.cell} whitespace-nowrap`}>
                        <span class="flex items-center gap-2" title={purge.lastError ?? undefined}>
                          <Badge tone={PURGE_STATUSES[purge.status]?.tone ?? "neutral"}>
                            {PURGE_STATUSES[purge.status]?.label ?? purge.status}
                          </Badge>
                          <Show when={purge.attempts > 1}>
                            <span class="text-xs text-muted">{purge.attempts} attempts</span>
                          </Show>
                        </span>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
      </Loading>
    </Card>
  );
}
