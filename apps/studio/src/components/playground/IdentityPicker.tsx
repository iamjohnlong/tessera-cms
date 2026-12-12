import { useConvexMutation } from "@tessera-cms/convex-solid";
import { PERMISSION_INFO, type Permission } from "@tessera-cms/core";
import {
  Badge,
  Button,
  Icon,
  type IconName,
  PasswordField,
  relativeTime,
  SelectField,
} from "@tessera-cms/ui";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/solid/popover";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { toast } from "@ui-sdk/solid/toast";
import { createEffect, createSignal, For, Show } from "solid-js";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { permissionLabel } from "~/lib/permissionText";
import type { Identity, PlaygroundContext } from "./model";

type Scope = "published" | "preview" | "write" | "manage";

const SCOPE_OPTIONS: { value: Scope; label: string }[] = [
  {
    value: "published",
    get label() {
      return t("identityPicker.readPublishedContent");
    },
  },
  {
    value: "preview",
    get label() {
      return t("identityPicker.readEveryStage");
    },
  },
  {
    value: "write",
    get label() {
      return t("identityPicker.readAndWriteContent");
    },
  },
  {
    value: "manage",
    get label() {
      return t("identityPicker.everythingICanDoManagementApi");
    },
  },
];

const EXPIRY_OPTIONS = [
  {
    value: "15",
    get label() {
      return t("identityPicker.text15Minutes");
    },
  },
  {
    value: "60",
    get label() {
      return t("identityPicker.text1Hour");
    },
  },
  {
    value: "480",
    get label() {
      return t("identityPicker.text8Hours");
    },
  },
  {
    value: "1440",
    get label() {
      return t("identityPicker.text24Hours");
    },
  },
];

const IDENTITY_ICONS: Record<Identity["kind"], IconName> = {
  session: "users",
  token: "key",
  public: "globe",
};

/** What `GET /management/v1/viewer` answers for a token (docs/MANAGEMENT-API.md). */
interface TokenViewer {
  project: string | null;
  environment: string;
  token: {
    name: string;
    permissions: string[];
    stages: string[];
    role: string | null;
    alias: string | null;
    ipAllowlist: string[];
    expiresAt: string | null;
  };
}

const secretsKey = (projectId: string) => `tessera:playground:${projectId}:tokens`;

/** Secrets of temporary tokens created in this tab, by token id; gone when the tab closes. */
function knownSecrets(projectId: string): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(secretsKey(projectId)) ?? "{}");
    return typeof parsed === "object" && parsed !== null
      ? Object.fromEntries(Object.entries(parsed))
      : {};
  } catch {
    return {};
  }
}

const permissionName = (permission: string) =>
  permission in PERMISSION_INFO ? permissionLabel(permission as Permission) : permission;

/**
 * Chooses who playground requests run as: the signed-in member, an API token (pasted, or a
 * temporary one created here) or nobody (public access), and shows what that identity may do.
 */
export function IdentityPicker(props: {
  identity: Identity;
  onChange: (identity: Identity) => void;
  context: PlaygroundContext;
  projectId: string;
  projectSlug: string;
  environmentId: PlaygroundContext["environments"][number]["_id"];
  /** The chosen environment's apiId, or the alias it was chosen by. */
  environment: string;
  alias: string | null;
  /** The signed-in member's permissions in the project. */
  permissions: readonly string[];
  /** Whether the open endpoint takes the signed-in member (the Content GraphQL API only). */
  sessionAllowed: boolean;
  site: string | undefined;
}) {
  const createToken = useConvexMutation(api.playground.createToken);
  const revokeToken = useConvexMutation(api.playground.revokeToken);
  const [open, setOpen] = createSignal(false);
  const [mode, setMode] = createSignal<Identity["kind"]>("session");
  const [pasted, setPasted] = createSignal("");
  const [scope, setScope] = createSignal<Scope>("published");
  const [expiry, setExpiry] = createSignal("60");
  const [creating, setCreating] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [secrets, setSecrets] = createSignal<Record<string, string>>({});
  const [viewer, setViewer] = createSignal<
    { secret: string; data?: TokenViewer; error?: string } | undefined
  >();

  createEffect(
    () => props.projectId,
    (projectId) => {
      setSecrets(knownSecrets(projectId));
    },
  );
  createEffect(
    () => props.identity.kind,
    (kind) => {
      setMode(kind);
    },
  );
  // What the chosen token may do, asked from the API itself.
  createEffect(
    () => (props.identity.kind === "token" ? props.identity.secret : null),
    (secret) => {
      if (!secret || !props.site) return;
      setViewer({ secret });
      fetch(`${props.site}/management/v1/viewer`, {
        headers: { Authorization: `Bearer ${secret}` },
      })
        .then(async (response) => {
          const body = await response.json();
          setViewer(
            response.ok
              ? { secret, data: body }
              : { secret, error: body?.error?.message ?? t("identityPicker.thisTokenDoesntWork") },
          );
        })
        .catch(() => setViewer({ secret, error: t("identityPicker.theApiCouldntBeReached") }));
    },
  );

  const remember = (tokenId: string, secret: string | null) => {
    const next = { ...secrets() };
    if (secret === null) delete next[tokenId];
    else next[tokenId] = secret;
    setSecrets(next);
    sessionStorage.setItem(secretsKey(props.projectId), JSON.stringify(next));
  };

  const create = async () => {
    setError(null);
    setCreating(true);
    try {
      const created = await createToken({
        environmentId: props.environmentId,
        ...(props.alias ? { alias: props.alias } : {}),
        scope: scope(),
        expiresInMinutes: Number(expiry()),
      });
      remember(created.tokenId, created.token);
      props.onChange({
        kind: "token",
        secret: created.token,
        label: created.name,
        tokenId: created.tokenId,
      });
      toast(t("identityPicker.temporaryTokenCreated"), {
        description: t("identityPicker.requestsNowRunAsItIts"),
      });
    } catch (cause) {
      setError(toAppError(cause).message);
    } finally {
      setCreating(false);
    }
  };

  const revoke = async (tokenId: PlaygroundContext["tokens"][number]["tokenId"]) => {
    try {
      await revokeToken({ tokenId });
      remember(tokenId, null);
      if (props.identity.kind === "token" && props.identity.tokenId === tokenId) {
        props.onChange({ kind: "session" });
      }
      toast(t("common.tokenRevoked"));
    } catch (cause) {
      toast(t("identityPicker.couldntRevokeIt"), { description: toAppError(cause).message });
    }
  };

  const usePasted = () => {
    const secret = pasted().trim();
    if (!secret) return;
    props.onChange({ kind: "token", secret, label: `${secret.slice(0, 12)}…` });
    setPasted("");
  };

  const choose = (next: Identity["kind"]) => {
    setMode(next);
    setError(null);
    if (next === "session") props.onChange({ kind: "session" });
    if (next === "public") props.onChange({ kind: "public" });
  };

  const summary = () =>
    props.identity.kind === "session"
      ? t("identityPicker.you")
      : props.identity.kind === "public"
        ? t("common.public")
        : props.identity.label;

  return (
    <Popover open={open()} onOpenChange={(next) => setOpen(next)}>
      <PopoverTrigger
        data-size="sm"
        class="max-w-full min-w-0 shrink"
        aria-label={t("identityPicker.runAs")}
        title={t("identityPicker.whoRequestsRunAs")}
      >
        <Icon name={IDENTITY_ICONS[props.identity.kind]} class="size-3.5 shrink-0 text-muted" />
        <span class="shrink-0 text-muted">{t("identityPicker.runAs")}</span>
        <span class="min-w-0 truncate font-medium">{summary()}</span>
        <Show when={!props.sessionAllowed && props.identity.kind === "session"}>
          <Badge tone="warning">{t("identityPicker.needsAToken")}</Badge>
        </Show>
        <Icon name="chevronDown" class="size-3 shrink-0 text-muted" />
      </PopoverTrigger>
      <PopoverContent class="max-h-[min(36rem,80svh)] w-[min(24rem,calc(100vw-2rem))] gap-3 overflow-y-auto p-3">
        <PopoverTitle class="text-sm font-semibold">
          {t("identityPicker.runRequestsAs")}
        </PopoverTitle>
        <SegmentedControl<Identity["kind"]>
          aria-label={t("identityPicker.identity")}
          value={mode()}
          onValueChange={(next) => next && choose(next)}
          class="w-full"
        >
          <SegmentedControlIndicator />
          <SegmentedControlItem value="session" class="flex-1">
            {t("identityPicker.you")}
          </SegmentedControlItem>
          <SegmentedControlItem value="token" class="flex-1">
            {t("common.apiToken")}
          </SegmentedControlItem>
          <SegmentedControlItem value="public" class="flex-1">
            {t("common.public")}
          </SegmentedControlItem>
        </SegmentedControl>

        <Show when={mode() === "session"}>
          <Show when={!props.sessionAllowed}>
            <p class="m-0 rounded-md bg-amber-50 px-2.5 py-2 text-xs text-amber-800 dark:bg-amber-400/10 dark:text-amber-300">
              {t("identityPicker.thisApiTakesApiTokensNot")}
            </p>
          </Show>
          <section aria-label={t("identityPicker.yourPermissions")} class="flex flex-col gap-2">
            <p class="m-0 text-xs text-muted">
              {t("identityPicker.yourStudioSessionLiveResultsOver")}
            </p>
            <ul aria-label={t("common.permissions")} class="m-0 flex list-none flex-wrap gap-1 p-0">
              <For each={props.permissions}>
                {(permission) => (
                  <li>
                    <Badge>{permissionName(permission)}</Badge>
                  </li>
                )}
              </For>
            </ul>
          </section>
        </Show>

        <Show when={mode() === "token"}>
          <Show when={props.identity.kind === "token" ? props.identity : undefined}>
            {(token) => (
              <section
                aria-label={t("identityPicker.tokenPermissions")}
                class="flex flex-col gap-2 rounded-lg border border-line bg-canvas/50 p-2.5"
              >
                <div class="flex min-w-0 items-center gap-2">
                  <Icon name="key" class="size-3.5 shrink-0 text-muted" />
                  <span class="min-w-0 flex-1 truncate text-[0.8125rem] font-medium">
                    {viewer()?.data?.token.name ?? token().label}
                  </span>
                  <Badge tone="info">{t("identityPicker.inUse")}</Badge>
                </div>
                <Show when={viewer()?.error}>
                  {(message) => (
                    <p class="m-0 text-xs text-red-600 dark:text-red-400" role="alert">
                      {message()}
                    </p>
                  )}
                </Show>
                <Show when={viewer()?.data}>
                  {(data) => (
                    <>
                      <ul
                        aria-label={t("common.permissions")}
                        class="m-0 flex list-none flex-wrap gap-1 p-0"
                      >
                        <For each={data().token.permissions}>
                          {(permission) => (
                            <li>
                              <Badge>{permissionName(permission)}</Badge>
                            </li>
                          )}
                        </For>
                      </ul>
                      <dl class="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
                        <dt class="text-muted">{t("common.stages")}</dt>
                        <dd class="m-0 truncate">{data().token.stages.join(", ")}</dd>
                        <dt class="text-muted">{t("common.environment")}</dt>
                        <dd class="m-0 truncate">
                          {data().token.alias
                            ? `${data().token.alias} → ${data().environment}`
                            : data().environment}
                        </dd>
                        <Show when={data().token.role}>
                          <dt class="text-muted">{t("common.role")}</dt>
                          <dd class="m-0 truncate">{data().token.role}</dd>
                        </Show>
                        <Show when={data().token.expiresAt}>
                          {(expiresAt) => (
                            <>
                              <dt class="text-muted">{t("common.expires")}</dt>
                              <dd class="m-0 truncate">{relativeTime(Date.parse(expiresAt()))}</dd>
                            </>
                          )}
                        </Show>
                        <Show when={data().token.ipAllowlist.length > 0}>
                          <dt class="text-muted">{t("identityPicker.ipAllowlist")}</dt>
                          <dd class="m-0 truncate">{data().token.ipAllowlist.join(", ")}</dd>
                        </Show>
                      </dl>
                      <Show when={data().project !== props.projectSlug}>
                        <p class="m-0 text-xs text-amber-700 dark:text-amber-400">
                          {t("identityPicker.thisTokenBelongsToAnotherProject", {
                            project: data().project,
                          })}
                        </p>
                      </Show>
                    </>
                  )}
                </Show>
              </section>
            )}
          </Show>

          <form
            class="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              usePasted();
            }}
          >
            <PasswordField
              label={t("identityPicker.pasteAToken")}
              description={t("identityPicker.keptInThisTabsMemoryOnly")}
              value={pasted()}
              onValueChange={setPasted}
            />
            <Button size="sm" type="submit" disabled={!pasted().trim()}>
              {t("identityPicker.useThisToken")}
            </Button>
          </form>

          <section
            aria-label={t("identityPicker.temporaryTokens")}
            class="flex flex-col gap-2.5 border-t border-line pt-3"
          >
            <h3 class="m-0 text-[0.8125rem] font-semibold">
              {t("identityPicker.orCreateATemporaryToken")}
            </h3>
            <Show
              when={props.context.canCreateTokens}
              fallback={
                <p class="m-0 text-xs text-muted">
                  {t("identityPicker.creatingTokensTakesTheChangeSettings")}
                </p>
              }
            >
              <SelectField
                label={t("identityPicker.scope")}
                options={SCOPE_OPTIONS}
                value={scope()}
                onValueChange={(next) => next && setScope(next as Scope)}
              />
              <SelectField
                label={t("identityPicker.expiresAfter")}
                options={EXPIRY_OPTIONS}
                value={expiry()}
                onValueChange={(next) => next && setExpiry(next)}
              />
              <p class="m-0 text-xs text-muted">
                {t("identityPicker.itReadsTheEnvironmentNeverMore", {
                  environment: props.environment,
                })}
              </p>
              <Show when={error()}>
                {(message) => (
                  <p class="m-0 text-xs text-red-600 dark:text-red-400" role="alert">
                    {message()}
                  </p>
                )}
              </Show>
              <Button size="sm" variant="solid" disabled={creating()} onClick={() => void create()}>
                {t("identityPicker.createAndUse")}
              </Button>
            </Show>
            <Show when={props.context.tokens.length > 0}>
              <ul
                aria-label={t("identityPicker.yourTemporaryTokens")}
                class="m-0 flex list-none flex-col gap-1 p-0"
              >
                <For each={props.context.tokens}>
                  {(token) => (
                    <li class="flex min-w-0 items-center gap-2 rounded-md border border-line px-2 py-1.5">
                      <span class="flex min-w-0 flex-1 flex-col">
                        <span class="truncate text-[0.8125rem]" title={token.name}>
                          {token.name}
                        </span>
                        <span class="truncate text-xs text-muted">
                          {t("identityPicker.expires", {
                            relativeTime: relativeTime(token.expiresAt),
                          })}
                        </span>
                      </span>
                      <Show when={secrets()[token.tokenId]}>
                        {(secret) => (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={t("identityPicker.use", { name: token.name })}
                            onClick={() =>
                              props.onChange({
                                kind: "token",
                                secret: secret(),
                                label: token.name,
                                tokenId: token.tokenId,
                              })
                            }
                          >
                            {t("common.use")}
                          </Button>
                        )}
                      </Show>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={t("identityPicker.revoke", { name: token.name })}
                        data-agent-confirm={t("identityPicker.revokesThisTemporaryToken")}
                        onClick={() => void revoke(token.tokenId)}
                      >
                        {t("identityPicker.revoke2")}
                      </Button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </section>
        </Show>

        <Show when={mode() === "public"}>
          <section aria-label={t("identityPicker.publicAccess")} class="flex flex-col gap-2">
            <p class="m-0 text-xs text-muted">
              {t("identityPicker.noTokenWhatAnyoneOnThe", { environment: props.environment })}
            </p>
            <Show
              when={props.context.publicModels.length > 0}
              fallback={
                <p class="m-0 rounded-md bg-canvas px-2.5 py-2 text-xs">
                  {t("identityPicker.nothingIsPublicHereSoRequests")}
                </p>
              }
            >
              <ul
                aria-label={t("identityPicker.publicModels")}
                class="m-0 flex list-none flex-col gap-1 p-0"
              >
                <For each={props.context.publicModels}>
                  {(model) => (
                    <li class="flex items-center justify-between gap-2 text-[0.8125rem]">
                      <span class="min-w-0 truncate font-mono">{model.apiId}</span>
                      <span class="shrink-0 text-xs text-muted">{model.stages.join(", ")}</span>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </section>
        </Show>
      </PopoverContent>
    </Popover>
  );
}
