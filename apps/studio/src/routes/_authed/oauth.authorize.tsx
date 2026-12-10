import { useQuery } from "@tanstack/solid-query";
import { createFileRoute } from "@tanstack/solid-router";
import { convexQuery, useConvexAction, useConvexMutation } from "@tessera/convex-solid";
import { Badge, Button, Icon, SelectField, Skeleton } from "@tessera/ui";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Radio, RadioGroup, RadioIndicator } from "@ui-sdk/solid/radio";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Loading,
  Match,
  Show,
  Switch,
} from "solid-js";
import { z } from "zod";
import { BrandLogo } from "~/components/branding/BrandLogo";
import { productName } from "~/lib/branding";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";

/**
 * The MCP OAuth consent page (AI-04, docs/MCP.md): the deployment's `/oauth/authorize` sends
 * people here with the client's authorization request. They sign in (the `_authed` guard), pick
 * a project, environment and access level, and approve; the client then gets an API token with
 * that level of their permissions, listed under Settings → API tokens.
 */

const searchSchema = z.object({
  response_type: z.string().optional(),
  client_id: z.string().optional(),
  redirect_uri: z.string().optional(),
  code_challenge: z.string().optional(),
  code_challenge_method: z.string().optional(),
  state: z.string().optional(),
  scope: z.string().optional(),
  resource: z.string().optional(),
});

export const Route = createFileRoute("/_authed/oauth/authorize")({
  ssr: false,
  validateSearch: searchSchema,
  component: ConsentPage,
});

/** The access levels, broadest last (lib/oauth.ts `OAUTH_SCOPES` on the server). */
const LEVELS = [
  {
    value: "content:read",
    label: "Read content",
    description: "Read the schema, entries, assets and releases.",
  },
  {
    value: "content:write",
    label: "Edit content",
    description: "Also create, change, publish and delete entries, assets and releases.",
  },
  {
    value: "schema:write",
    label: "Manage schema",
    description: "Also propose schema changes, which a person reviews and applies.",
  },
] as const;
type Level = (typeof LEVELS)[number]["value"];

function ConsentPage() {
  const search = Route.useSearch();
  const describe = useConvexAction(api.oauth.describeClient);
  const [client, setClient] = createSignal<{
    clientName: string;
    clientUri: string | null;
    verifiedDomain: string | null;
  } | null>(null);
  const [problem, setProblem] = createSignal<string | null>(null);
  createEffect(
    () => [search().client_id, search().redirect_uri, search().response_type] as const,
    ([clientId, redirectUri, responseType]) => {
      if (!clientId || !redirectUri) {
        setProblem("This link is missing the app's details. Start connecting from the app again.");
        return;
      }
      if (responseType !== "code") {
        setProblem("The app asked for an unsupported kind of authorization.");
        return;
      }
      describe({ clientId, redirectUri }).then(
        (described) => setClient(described),
        (error) => setProblem(toAppError(error).message),
      );
    },
  );

  return (
    <main class="flex min-h-dvh items-start justify-center bg-canvas px-4 pt-[10vh] pb-12 text-ink">
      <div class="flex w-full max-w-md flex-col gap-6">
        <div class="flex items-center justify-center gap-2.5">
          <BrandLogo class="size-8">
            <span class="flex size-8 items-center justify-center rounded-lg bg-brand text-white">
              <Icon name="layers" class="size-4" />
            </span>
          </BrandLogo>
          <span class="text-[0.9375rem] font-semibold tracking-tight">{productName()} Studio</span>
        </div>
        <section
          aria-labelledby="consent-title"
          class="flex flex-col gap-6 rounded-2xl border border-line bg-surface p-6 shadow-sm sm:p-8"
        >
          <Switch
            fallback={
              <div role="status" class="flex flex-col gap-3">
                <span class="sr-only">Loading the request…</span>
                <Skeleton class="h-6 w-56" />
                <Skeleton class="h-4 w-72" />
                <Skeleton class="h-24 w-full" />
              </div>
            }
          >
            <Match when={problem()}>
              {(message) => (
                <div class="flex flex-col items-center gap-3 text-center">
                  <span class="flex size-12 items-center justify-center rounded-xl border border-line bg-canvas text-muted">
                    <Icon name="shield" class="size-5" />
                  </span>
                  <h1 id="consent-title" class="text-lg font-semibold">
                    Can't connect this app
                  </h1>
                  <p class="text-sm text-muted">{message()}</p>
                </div>
              )}
            </Match>
            <Match when={client()}>
              {(described) => (
                <Loading fallback={<Skeleton class="h-48 w-full" />}>
                  <ConsentForm client={described()} />
                </Loading>
              )}
            </Match>
          </Switch>
        </section>
        <p class="text-center text-xs text-muted">
          You can disconnect it any time under Settings → API tokens, or on your account page.
        </p>
      </div>
    </main>
  );
}

function ConsentForm(props: {
  client: { clientName: string; clientUri: string | null; verifiedDomain: string | null };
}) {
  const search = Route.useSearch();
  const options = useQuery(() => convexQuery(api.oauth.consentOptions, {}));
  const approve = useConvexMutation(api.oauth.approve);
  const deny = useConvexMutation(api.oauth.deny);
  const [projectId, setProjectId] = createSignal<string | null>(null);
  const [environmentId, setEnvironmentId] = createSignal<string | null>(null);
  const [level, setLevel] = createSignal<Level | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  const project = createMemo(() => {
    const chosen = projectId() ?? options.data[0]?.projectId ?? null;
    return options.data.find((option) => option.projectId === chosen) ?? null;
  });
  const environment = () => {
    const environments = project()?.environments ?? [];
    return (
      environments.find((candidate) => candidate._id === environmentId()) ??
      environments.find((candidate) => candidate.apiId === "main") ??
      environments[0] ??
      null
    );
  };
  /** The level the app asked for, as far as the person can give it. */
  const asked = () => {
    const scopes = (search().scope ?? "").split(/\s+/);
    const allowed = project()?.levels ?? [];
    return (
      [...LEVELS]
        .reverse()
        .find((option) => scopes.includes(option.value) && allowed.includes(option.value))?.value ??
      allowed[0] ??
      null
    );
  };
  const chosenLevel = () =>
    level() && project()?.levels.includes(level() as Level) ? level() : asked();

  const leave = (url: string) => {
    window.location.assign(url);
  };
  const base = () => ({
    clientId: search().client_id ?? "",
    redirectUri: search().redirect_uri ?? "",
    ...(search().state !== undefined ? { state: search().state } : {}),
  });

  const onApprove = async () => {
    const target = environment();
    const scope = chosenLevel();
    if (!target || !scope) return;
    setBusy(true);
    setError(null);
    try {
      leave(
        await approve({
          ...base(),
          environmentId: target._id as Id<"environments">,
          scope,
          codeChallenge: search().code_challenge ?? "",
          codeChallengeMethod: search().code_challenge_method ?? "",
          ...(search().resource ? { resource: search().resource } : {}),
        }),
      );
    } catch (cause) {
      setError(toAppError(cause).message);
      setBusy(false);
    }
  };
  const onDeny = async () => {
    setBusy(true);
    try {
      leave(await deny(base()));
    } catch (cause) {
      setError(toAppError(cause).message);
      setBusy(false);
    }
  };

  return (
    <div class="flex flex-col gap-6">
      <div class="flex flex-col gap-2">
        <h1 id="consent-title" class="text-xl font-semibold tracking-tight text-balance">
          Connect {props.client.clientName} to Tessera
        </h1>
        <p class="flex flex-wrap items-center gap-1.5 text-sm text-muted">
          <Show
            when={props.client.verifiedDomain}
            fallback={
              <>
                <Badge tone="warning">Unverified</Badge>
                The app named itself; only continue if you started this.
              </>
            }
          >
            {(domain) => (
              <>
                <Badge tone="success">{domain()}</Badge>
                An AI app wants to work with your content.
              </>
            )}
          </Show>
        </p>
      </div>
      <Show
        when={options.data.length > 0}
        fallback={
          <p class="text-sm text-muted">
            You aren't in any project yet, so there's nothing to connect it to.
          </p>
        }
      >
        <div class="flex flex-col gap-4">
          <SelectField
            label="Project"
            options={options.data.map((option) => ({
              value: option.projectId,
              label: option.name,
            }))}
            value={project()?.projectId ?? null}
            onValueChange={(value) => {
              setProjectId(value);
              setEnvironmentId(null);
            }}
          />
          <Show when={(project()?.environments.length ?? 0) > 1}>
            <SelectField
              label="Environment"
              options={(project()?.environments ?? []).map((candidate) => ({
                value: candidate._id,
                label: candidate.displayName,
              }))}
              value={environment()?._id ?? null}
              onValueChange={setEnvironmentId}
            />
          </Show>
          <Field>
            <FieldLabel class="text-[0.8125rem] font-medium">Access</FieldLabel>
            <RadioGroup
              value={chosenLevel()}
              onValueChange={(value) => setLevel(value as Level)}
              class="mt-1.5 flex flex-col gap-2"
            >
              <For each={LEVELS.filter((option) => project()?.levels.includes(option.value))}>
                {(option) => (
                  // biome-ignore lint/a11y/noLabelWithoutControl: the ui-sdk Radio inside is the control
                  <label class="flex cursor-pointer items-start gap-3 rounded-lg border border-line px-3 py-2.5 transition-colors hover:bg-canvas has-[[data-checked]]:border-brand has-[[data-checked]]:bg-brand-soft">
                    <Radio
                      value={option.value}
                      class="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-line bg-surface data-[checked]:border-brand"
                    >
                      <RadioIndicator class="size-2 rounded-full bg-brand" />
                    </Radio>
                    <span class="flex flex-col">
                      <span class="text-sm font-medium">{option.label}</span>
                      <span class="text-xs text-muted">{option.description}</span>
                    </span>
                  </label>
                )}
              </For>
            </RadioGroup>
          </Field>
          <p class="text-xs text-muted">
            The app acts with your permissions, never more, and every change it makes is in the
            audit log. It can't apply schema changes: it proposes them for someone to review.
          </p>
        </div>
      </Show>
      <Show when={error()}>
        {(message) => (
          <p role="alert" class="text-sm text-red-600 dark:text-red-400">
            {message()}
          </p>
        )}
      </Show>
      <div class="flex justify-end gap-2">
        <Button variant="ghost" disabled={busy()} onClick={() => void onDeny()}>
          Cancel
        </Button>
        <Button
          variant="solid"
          disabled={busy() || !environment() || !chosenLevel()}
          onClick={() => void onApprove()}
        >
          {busy() ? "Connecting…" : "Allow access"}
        </Button>
      </div>
    </div>
  );
}
