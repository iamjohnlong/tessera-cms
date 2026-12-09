import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import {
  Badge,
  Button,
  Card,
  CheckboxControl,
  Icon,
  MultiSelectField,
  PasswordField,
  RelativeTime,
  SelectField,
  SwitchField,
  TextField,
  tableClasses,
} from "@tessera/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { MenuItem, MenuItemIcon } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createSignal, Errored, For, Loading, Show } from "solid-js";
import { api, type Id } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import type { FormErrors } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import {
  type Confirmation,
  ConfirmDialog,
  CopyButton,
  DetailRow,
  FormError,
  Mono,
  RowMenu,
  RowsSkeleton,
} from "./parts";

/** Where the deployment serves HTTP actions; the search proxy lives there. */
const SITE_URL = import.meta.env.VITE_CONVEX_SITE_URL as string | undefined;

type Settings = FunctionReturnType<typeof api.externalSearch.get>;
type Provider = "meilisearch" | "typesense" | "algolia";

const PROVIDERS: { value: Provider; label: string }[] = [
  { value: "meilisearch", label: "Meilisearch" },
  { value: "typesense", label: "Typesense" },
  { value: "algolia", label: "Algolia" },
];

const URL_PLACEHOLDERS: Record<Provider, string> = {
  meilisearch: "https://search.example.com",
  typesense: "https://xyz.a1.typesense.net",
  algolia: "Optional: a proxy in front of Algolia",
};

const STATES: Record<
  string,
  { label: string; tone: "success" | "danger" | "warning" | "info" | "neutral" }
> = {
  synced: { label: "In sync", tone: "success" },
  syncing: { label: "Syncing", tone: "info" },
  reindexing: { label: "Reindexing", tone: "info" },
  retrying: { label: "Retrying", tone: "danger" },
  off: { label: "Paused", tone: "neutral" },
};

/** What a synced field becomes in the engine (lib/searchMapping.ts in the backend). */
const ROLE_HINTS: Record<string, string> = {
  text: "searchable text",
  facet: "facet and filter",
  number: "range filter and sort",
};

/** The form: keys are only ever typed in, never shown; `clear…` removes a stored one. */
interface Draft {
  enabled: boolean;
  provider: Provider;
  url: string;
  appId: string;
  apiKey: string;
  searchApiKey: string;
  clearSearchApiKey: boolean;
  indexPattern: string;
  stages: string[];
  locales: string[];
  /** Synced models by id, with their fields. */
  models: Record<string, string[]>;
  publicOnly: boolean;
  roleId: string;
}

function toDraft(settings: Settings, defaultLocale: string): Draft {
  const config = settings.config;
  return {
    enabled: config?.enabled ?? true,
    provider: config?.provider ?? "meilisearch",
    url: config?.url ?? "",
    appId: config?.appId ?? "",
    apiKey: "",
    searchApiKey: "",
    clearSearchApiKey: false,
    indexPattern: config?.indexPattern ?? settings.defaultIndexPattern,
    stages: config?.stages ?? ["PUBLISHED"],
    locales: config?.locales ?? [defaultLocale],
    models: Object.fromEntries((config?.models ?? []).map((m) => [m.modelId, m.fieldIds])),
    publicOnly: config?.publicOnly ?? true,
    roleId: config?.roleId ?? "",
  };
}

/**
 * External search engines (SRCH-03, docs/SEARCH.md): Meilisearch, Typesense or Algolia, kept
 * in sync from the change feed. Rendered inside Settings → Search.
 */
export function ExternalSearchCard(props: {
  environmentId: Id<"environments">;
  projectSlug: string;
}) {
  const settings = useQuery(() =>
    convexQuery(api.externalSearch.get, { environmentId: props.environmentId }),
  );
  return (
    // A failing read shows here instead of taking down the whole Settings page.
    <Errored
      fallback={(error) => (
        <Card title="External search engine">
          <p role="alert" class="text-[0.8125rem] text-muted">
            Couldn't load the search engine settings: {toAppError(error()).message}
          </p>
        </Card>
      )}
    >
      <Loading fallback={<RowsSkeleton rows={5} />}>
        <Show when={settings.data}>
          {(saved) => (
            <ExternalSearch
              saved={saved()}
              environmentId={props.environmentId}
              projectSlug={props.projectSlug}
            />
          )}
        </Show>
      </Loading>
    </Errored>
  );
}

function ExternalSearch(props: {
  saved: Settings;
  environmentId: Id<"environments">;
  projectSlug: string;
}) {
  const workspace = useWorkspace();
  const canWrite = () => workspace().permissions.includes("settings:write");
  const reindex = useConvexMutation(api.externalSearch.reindex);
  const remove = useConvexMutation(api.externalSearch.remove);
  const confirm = createConfirm<Confirmation>();

  const onReindex = async () => {
    try {
      await reindex({ environmentId: props.environmentId });
      toast("Reindex started", { description: "The indexes are emptied and filled again." });
    } catch (error) {
      toast("Couldn't start the reindex", { description: toAppError(error).message });
    }
  };
  const onRemove = async () => {
    const confirmed = await confirm({
      title: "Disconnect the search engine?",
      description:
        "Tessera stops syncing and forgets the keys. The engine keeps its indexes and documents; delete them there.",
      action: "Disconnect",
    });
    if (!confirmed) return;
    try {
      await remove({ environmentId: props.environmentId });
      toast("Search engine disconnected");
    } catch (error) {
      toast("Couldn't disconnect", { description: toAppError(error).message });
    }
  };

  return (
    <div class="flex flex-col gap-5">
      <Show when={props.saved.config && props.saved.status}>
        <Card
          title="External search engine"
          description="Content is copied to your engine as it changes."
          actions={
            <Show when={canWrite()}>
              <Button
                size="sm"
                disabled={!props.saved.config?.enabled}
                onClick={() => void onReindex()}
              >
                <Icon name="history" class="size-4" />
                Reindex now
              </Button>
              <RowMenu label="More search engine actions">
                <MenuItem
                  destructive
                  data-agent-confirm="Stops syncing and forgets the engine's keys"
                  onSelect={() => void onRemove()}
                >
                  <MenuItemIcon>
                    <Icon name="trash" class="size-4" />
                  </MenuItemIcon>
                  Disconnect
                </MenuItem>
              </RowMenu>
            </Show>
          }
          flush
        >
          <SyncStatus saved={props.saved} projectSlug={props.projectSlug} />
        </Card>
      </Show>
      {/* A fresh form once connected or disconnected, so it starts from what's saved. */}
      <Show when={props.saved.config ? "connected" : "new"} keyed>
        <SettingsForm
          saved={props.saved}
          environmentId={props.environmentId}
          canWrite={canWrite()}
        />
      </Show>
      <Show when={(props.saved.status?.errors.length ?? 0) > 0}>
        <Card title="Recent sync errors" flush>
          <div class={tableClasses.scroller}>
            <table class={tableClasses.table} aria-label="Recent sync errors">
              <thead class={tableClasses.head}>
                <tr>
                  <th class={tableClasses.headCell}>When</th>
                  <th class={tableClasses.headCell}>Error</th>
                </tr>
              </thead>
              <tbody>
                <For each={props.saved.status?.errors ?? []}>
                  {(error) => (
                    <tr class={tableClasses.row}>
                      <td class={`${tableClasses.cell} whitespace-nowrap text-muted`}>
                        <RelativeTime time={error.at} />
                      </td>
                      <td class={`${tableClasses.cell} w-full max-w-0`}>
                        <span class="block truncate font-mono text-xs" title={error.message}>
                          {error.message}
                        </span>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Card>
      </Show>
      <ConfirmDialog controller={confirm.controller} />
    </div>
  );
}

/** Status, lag, progress and the proxy URL of a configured engine. */
function SyncStatus(props: { saved: Settings; projectSlug: string }) {
  const status = () => props.saved.status;
  const config = () => props.saved.config;
  const state = () => STATES[status()?.state ?? "off"] ?? { label: "Unknown", tone: "neutral" };
  const proxyUrl = (site: string) => `${site}/rest/v1/search?project=${props.projectSlug}&q=`;
  return (
    <dl class="m-0 divide-y divide-line">
      <DetailRow label="Status">
        <Badge tone={state().tone}>{state().label}</Badge>
        <Show when={status()?.reindex}>
          {(reindex) => (
            <span class="text-xs text-muted">
              {reindex().documents} documents sent · step{" "}
              {Math.min(reindex().step + 1, reindex().steps)} of {reindex().steps}
            </span>
          )}
        </Show>
        <Show when={status()?.state === "retrying" && status()?.retryAt}>
          {(retryAt) => (
            <span class="text-xs text-muted">
              attempt {(status()?.attempts ?? 0) + 1} <RelativeTime time={retryAt()} />
            </span>
          )}
        </Show>
      </DetailRow>
      <DetailRow label="Last sync">
        <Show when={status()?.lastSyncedAt} fallback={<span class="text-muted">Not yet</span>}>
          {(at) => <RelativeTime time={at()} />}
        </Show>
        <Show when={(status()?.backlog ?? 0) > 0}>
          <span class="text-xs text-muted">
            · {status()?.backlog} changes waiting
            <Show when={status()?.oldestPendingAt}>
              {(oldest) => (
                <>
                  , oldest <RelativeTime time={oldest()} />
                </>
              )}
            </Show>
          </span>
        </Show>
      </DetailRow>
      <DetailRow label="Last full reindex">
        <Show when={status()?.lastReindexAt} fallback={<span class="text-muted">Not yet</span>}>
          {(at) => <RelativeTime time={at()} />}
        </Show>
      </DetailRow>
      <Show when={status()?.lastError}>
        {(message) => (
          <DetailRow label="Last error">
            <span
              class="min-w-0 truncate font-mono text-xs text-red-600 dark:text-red-400"
              title={message()}
            >
              {message()}
            </span>
          </DetailRow>
        )}
      </Show>
      <DetailRow label="Indexes">
        <span class="flex min-w-0 flex-wrap gap-1.5">
          <For each={config()?.indexes ?? []}>{(name) => <Mono>{name}</Mono>}</For>
        </span>
      </DetailRow>
      <Show when={SITE_URL && config()?.hasSearchApiKey ? SITE_URL : undefined}>
        {(site) => (
          <DetailRow label="Search proxy">
            <Mono class="min-w-0 truncate">{proxyUrl(site())}</Mono>
            <CopyButton value={proxyUrl(site())} label="Copy the search proxy URL" />
          </DetailRow>
        )}
      </Show>
    </dl>
  );
}

function SettingsForm(props: {
  saved: Settings;
  environmentId: Id<"environments">;
  canWrite: boolean;
}) {
  const workspace = useWorkspace();
  const update = useConvexMutation(api.externalSearch.update);
  const initial = () => toDraft(props.saved, workspace().environment.defaultLocale);
  const [draft, setDraft] = createSignal(initial());
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [fieldErrors, setFieldErrors] = createSignal<FormErrors>({});
  const patch = (next: Partial<Draft>) => setDraft({ ...draft(), ...next });
  const dirty = () => JSON.stringify(draft()) !== JSON.stringify(initial());
  const disabled = () => !props.canWrite;
  const configured = () => props.saved.config !== null;
  const storedKey = () => props.saved.config?.hasApiKey ?? false;
  const storedSearchKey = () => props.saved.config?.hasSearchApiKey ?? false;

  const submit = async () => {
    const value = draft();
    setSaving(true);
    setError(null);
    setFieldErrors({});
    try {
      await update({
        environmentId: props.environmentId,
        enabled: value.enabled,
        provider: value.provider,
        url: value.url.trim() || null,
        appId: value.provider === "algolia" ? value.appId.trim() || null : null,
        ...(value.apiKey.trim() ? { apiKey: value.apiKey.trim() } : {}),
        ...(value.searchApiKey.trim()
          ? { searchApiKey: value.searchApiKey.trim() }
          : value.clearSearchApiKey
            ? { searchApiKey: null }
            : {}),
        indexPattern: value.indexPattern,
        stages: value.stages,
        locales: value.locales,
        models: Object.entries(value.models).map(([modelId, fieldIds]) => ({ modelId, fieldIds })),
        publicOnly: value.publicOnly,
        roleId: props.saved.roles.find((role) => role.id === value.roleId)?.id ?? null,
      });
      patch({ apiKey: "", searchApiKey: "", clearSearchApiKey: false });
      toast(configured() ? "Saved search engine settings" : "Search engine connected", {
        description: value.enabled ? "Syncing starts in a moment." : "Syncing is paused.",
      });
    } catch (cause) {
      const appError = toAppError(cause);
      const byField = fieldErrorsOf(appError);
      setFieldErrors(byField);
      if (Object.keys(byField).length === 0) setError(appError.message);
    } finally {
      setSaving(false);
    }
  };

  const stageOptions = () =>
    workspace().environment.stages.map((stage) => ({
      value: stage.apiId,
      label: stage.displayName,
    }));
  const localeOptions = () =>
    workspace().environment.locales.map((locale) => ({
      value: locale.code,
      label: `${locale.displayName} (${locale.code})`,
    }));
  const roleOptions = () => [
    { value: "", label: "None: every field" },
    ...props.saved.roles.map((role) => ({ value: role.id, label: role.name })),
  ];

  return (
    <form
      class="flex flex-col gap-5"
      aria-label="Search engine settings"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Card
        title={configured() ? "Engine" : "Connect a search engine"}
        description={
          configured()
            ? undefined
            : "Copy content to Meilisearch, Typesense or Algolia for typo tolerance, facets and CJK search. Tessera keeps it in sync from the change feed."
        }
      >
        <div class="flex flex-col gap-5">
          <Show when={!props.saved.canSealSecrets}>
            <p class="rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-[0.8125rem] text-amber-900 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-200">
              Set the <Mono>TESSERA_ENCRYPTION_KEY</Mono> deployment variable (32+ random
              characters) before storing engine keys.
            </p>
          </Show>
          <SwitchField
            label="Sync to the engine"
            description="Off: syncing pauses; the engine keeps what it has."
            disabled={disabled()}
            checked={draft().enabled}
            onCheckedChange={(enabled) => patch({ enabled })}
          />
          <div class="grid gap-x-6 gap-y-4 md:grid-cols-2">
            <SelectField
              label="Engine"
              options={PROVIDERS}
              disabled={disabled()}
              value={draft().provider}
              onValueChange={(provider) =>
                patch({ provider: (provider as Provider | null) ?? "meilisearch" })
              }
            />
            <Show
              when={draft().provider === "algolia"}
              fallback={
                <TextField
                  label="URL"
                  type="url"
                  placeholder={URL_PLACEHOLDERS[draft().provider]}
                  disabled={disabled()}
                  error={fieldErrors().url}
                  value={draft().url}
                  onValueChange={(url) => patch({ url })}
                />
              }
            >
              <TextField
                label="Application ID"
                placeholder="e.g. ABC123XYZ"
                disabled={disabled()}
                error={fieldErrors().appId}
                value={draft().appId}
                onValueChange={(appId) => patch({ appId })}
              />
            </Show>
            <PasswordField
              label="Admin API key"
              description={
                storedKey()
                  ? "Stored; type a new one to replace it. Writes and configures indexes."
                  : "A key that can write documents and change index settings."
              }
              autocomplete="new-password"
              disabled={disabled()}
              error={fieldErrors().apiKey}
              value={draft().apiKey}
              onValueChange={(apiKey) => patch({ apiKey })}
            />
            <div class="flex flex-col gap-2">
              <PasswordField
                label="Search-only key"
                description={
                  storedSearchKey() && !draft().clearSearchApiKey
                    ? "Stored; type a new one to replace it. Used by the search proxy."
                    : "Optional: lets /rest/v1/search answer frontends. Never give it write rights."
                }
                autocomplete="new-password"
                disabled={disabled()}
                value={draft().searchApiKey}
                onValueChange={(searchApiKey) => patch({ searchApiKey })}
              />
              <Show when={storedSearchKey() && props.canWrite}>
                <Button
                  size="sm"
                  variant="ghost"
                  class="self-start"
                  onClick={() => patch({ clearSearchApiKey: !draft().clearSearchApiKey })}
                >
                  {draft().clearSearchApiKey
                    ? "Keep the search-only key"
                    : "Remove the search-only key"}
                </Button>
              </Show>
            </div>
          </div>
          <Show when={props.saved.config && draft().provider !== "algolia"}>
            <p class="text-xs text-muted">
              Local engines (localhost, private networks) need{" "}
              <Mono>TESSERA_REMOTE_ALLOW_PRIVATE=1</Mono> on the deployment.
            </p>
          </Show>
        </div>
      </Card>

      <Card
        title="What's synced"
        description="One search document per entry, stage and locale, holding only the fields you pick."
      >
        <div class="flex flex-col gap-5">
          <div class="grid gap-x-6 gap-y-4 md:grid-cols-2">
            <MultiSelectField
              label="Stages"
              options={stageOptions()}
              disabled={disabled()}
              error={fieldErrors().stages}
              value={draft().stages}
              onValueChange={(stages) => patch({ stages })}
            />
            <MultiSelectField
              label="Locales"
              options={localeOptions()}
              disabled={disabled()}
              error={fieldErrors().locales}
              value={draft().locales}
              onValueChange={(locales) => patch({ locales })}
            />
          </div>
          <TextField
            label="Index name"
            description="Placeholders: {project} {environment} {stage} {locale} {model}. With {locale}, each index gets its language's tokenizing."
            disabled={disabled()}
            error={fieldErrors().indexPattern}
            value={draft().indexPattern}
            onValueChange={(indexPattern) => patch({ indexPattern })}
          />
          <Show when={draft().stages.includes("DRAFT")}>
            <p
              role="note"
              class="flex items-start gap-2 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-[0.8125rem] text-amber-900 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-200"
            >
              <Icon name="shield" class="mt-0.5 size-4 shrink-0" />
              Drafts will be in the engine: anyone holding a search key for it can find unpublished
              work.
            </p>
          </Show>
          <fieldset class="m-0 flex min-w-0 flex-col border-0 p-0">
            <legend class="mb-2 text-[0.8125rem] font-medium">Models and fields</legend>
            <div class={tableClasses.frame}>
              <table class={tableClasses.table} aria-label="Synced models">
                <thead class={tableClasses.head}>
                  <tr>
                    <th class={`${tableClasses.headCell} w-10`}>
                      <span class="sr-only">Synced</span>
                    </th>
                    <th class={tableClasses.headCell}>Model</th>
                    <th class={tableClasses.headCell}>Fields</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={props.saved.models}>
                    {(model) => {
                      const fieldIds = () => draft().models[model.modelId];
                      return (
                        <tr class={tableClasses.row}>
                          <td class={tableClasses.cell}>
                            <CheckboxControl
                              label={`Sync ${model.displayName}`}
                              disabled={disabled()}
                              checked={fieldIds() !== undefined}
                              onCheckedChange={(checked) => {
                                const models = { ...draft().models };
                                if (checked) models[model.modelId] = model.defaultFieldIds;
                                else delete models[model.modelId];
                                patch({ models });
                              }}
                            />
                          </td>
                          <td class={tableClasses.cell}>
                            <span class="block font-medium min-w-32 wrap-anywhere">
                              {model.displayName}
                            </span>
                            <span class="block font-mono text-xs text-muted">{model.apiId}</span>
                            <Show
                              when={
                                fieldIds() &&
                                draft().publicOnly &&
                                !props.saved.publicModels.some(
                                  (entry) =>
                                    entry.modelId === model.modelId &&
                                    entry.stages.some((stage) => draft().stages.includes(stage)),
                                )
                              }
                            >
                              <span
                                class="mt-1 flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300"
                                title="Only public content is on, and this model isn't public in the synced stages (Settings → Public API)"
                              >
                                <Icon name="eye" class="size-3" />
                                Not public: nothing sent
                              </span>
                            </Show>
                          </td>
                          <td class={`${tableClasses.cell} w-full`}>
                            <Show
                              when={fieldIds()}
                              fallback={<span class="text-xs text-muted">Not synced</span>}
                            >
                              {(chosen) => (
                                <fieldset class="m-0 flex min-w-0 flex-wrap gap-1.5 border-0 p-0">
                                  <legend class="sr-only">Fields of {model.displayName}</legend>
                                  <For each={model.fields}>
                                    {(field) => {
                                      const on = () => chosen().includes(field.id);
                                      return (
                                        <button
                                          type="button"
                                          aria-pressed={on() ? "true" : "false"}
                                          disabled={disabled()}
                                          title={`${field.apiId}: ${ROLE_HINTS[field.role] ?? field.role}`}
                                          class={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-xs transition-colors disabled:opacity-60 ${
                                            on()
                                              ? "border-brand/40 bg-brand-soft text-ink"
                                              : "border-line text-muted hover:border-slate-300 hover:text-ink dark:hover:border-white/20"
                                          }`}
                                          onClick={() => {
                                            patch({
                                              models: {
                                                ...draft().models,
                                                [model.modelId]: on()
                                                  ? chosen().filter((id) => id !== field.id)
                                                  : [...chosen(), field.id],
                                              },
                                            });
                                          }}
                                        >
                                          <Show when={on()}>
                                            <Icon name="check" class="size-3 text-brand" />
                                          </Show>
                                          {field.displayName}
                                          <span class="sr-only">
                                            , {ROLE_HINTS[field.role] ?? field.role}
                                          </span>
                                        </button>
                                      );
                                    }}
                                  </For>
                                </fieldset>
                              )}
                            </Show>
                          </td>
                        </tr>
                      );
                    }}
                  </For>
                </tbody>
              </table>
            </div>
            <Show when={fieldErrors().models}>
              {(message) => <p class="mt-2 text-xs text-red-600 dark:text-red-400">{message()}</p>}
            </Show>
          </fieldset>
        </div>
      </Card>

      <Card
        title="Access"
        description="The sync runs on the server and isn't limited by anyone's role: decide here what may leave Tessera."
      >
        <div class="grid gap-x-6 gap-y-4 md:grid-cols-2">
          <SwitchField
            label="Only public content"
            description="Send only models and stages the Public API makes readable without a token."
            disabled={disabled()}
            checked={draft().publicOnly}
            onCheckedChange={(publicOnly) => patch({ publicOnly })}
          />
          <SelectField
            label="Follow a role"
            description="Leave out entries the role can't read and fields hidden from it."
            options={roleOptions()}
            disabled={disabled()}
            error={fieldErrors().roleId}
            value={draft().roleId}
            onValueChange={(roleId) => patch({ roleId: roleId ?? "" })}
          />
        </div>
      </Card>

      <FormError message={error()} />
      <Show when={props.canWrite}>
        <div class="flex items-center justify-end gap-3">
          <Show when={dirty()}>
            <span class="text-xs text-muted">Unsaved changes</span>
            <Button variant="ghost" onClick={() => setDraft(initial())}>
              Discard
            </Button>
          </Show>
          <Button type="submit" variant="solid" disabled={saving() || (configured() && !dirty())}>
            {configured() ? "Save search engine settings" : "Connect search engine"}
          </Button>
        </div>
      </Show>
    </form>
  );
}
