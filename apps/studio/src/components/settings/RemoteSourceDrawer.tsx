import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexAction, useConvexMutation } from "@tessera/convex-solid";
import type { RemoteRequest } from "@tessera/core";
import {
  Badge,
  Button,
  CheckboxControl,
  EmptyState,
  Icon,
  IconButton,
  NumberField,
  RelativeTime,
  SelectField,
  SwitchField,
  TextField,
} from "@tessera/ui";
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
} from "@ui-sdk/solid/drawer";
import { Input } from "@ui-sdk/solid/input";
import { PasswordInput, PasswordInputControl } from "@ui-sdk/solid/password-input";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/solid/tabs";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createSignal, For, Loading, Show, snapshot } from "solid-js";
import {
  CodeField,
  issuesOf,
  PlaceholderList,
  type RemoteKind,
  RequestEditor,
  sdlTypeNames,
  starterRequest,
} from "~/components/remote/remoteUi";
import { IssueList } from "~/components/schema/schemaEdit";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { CopyButton, FormGroup, Mono, RowsSkeleton } from "./parts";

type Details = FunctionReturnType<typeof api.remoteSources.get>;
type Settings = Details["settings"];
type ExternalType = Settings["externalTypes"][number];
type RootField = Settings["rootFields"][number];
type Patch = (patch: Partial<Settings>) => void;

const TAB_CLASS =
  "-mb-px inline-flex shrink-0 items-center gap-1.5 border-0 border-b-2 border-transparent bg-transparent px-0.5 pb-2.5 text-[0.8125rem] font-medium whitespace-nowrap text-muted transition-colors hover:text-ink aria-selected:border-brand aria-selected:text-ink";

const ARG_TYPES = ["String", "Int", "Float", "Boolean", "ID"] as const;

/** A source's settings in a wide sheet: connection, types, requests, a test bench and its log. */
export function RemoteSourceDrawer(props: { id: Id<"remoteSources"> | null; onClose: () => void }) {
  return (
    <Drawer side="right" open={props.id !== null} onOpenChange={(open) => !open && props.onClose()}>
      <DrawerBackdrop />
      <DrawerContent class="w-[min(52rem,95vw)] max-w-none gap-0 p-0">
        <Show when={props.id}>{(id) => <DrawerLoader id={id()} />}</Show>
      </DrawerContent>
    </Drawer>
  );
}

function DrawerLoader(props: { id: Id<"remoteSources"> }) {
  const details = useQuery(() => convexQuery(api.remoteSources.get, { id: props.id }));
  return (
    <Loading
      fallback={
        <div class="p-6">
          <RowsSkeleton rows={4} />
        </div>
      }
    >
      {/* The body copies the settings when it's created: resolve them first. */}
      <Show when={details.data}>{(loaded) => <DrawerBody details={loaded()} />}</Show>
    </Loading>
  );
}

function DrawerBody(props: { details: Details }) {
  const update = useConvexMutation(api.remoteSources.update);
  // The form edits a copy; the saved settings stay live for the test bench and the log.
  const [draft, setDraft] = createSignal<Settings>(
    structuredClone(snapshot(props.details.settings)),
  );
  const [tab, setTab] = createSignal("connection");
  const [issues, setIssues] = createSignal<string[]>([]);
  const [saving, setSaving] = createSignal(false);
  const set: Patch = (patch) => setDraft({ ...draft(), ...patch });
  // Saved settings come back with their keys in the server's order: compare them sorted.
  const sortedKeys = (_key: string, value: unknown) =>
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
      : value;
  const dirty = () =>
    JSON.stringify(draft(), sortedKeys) !== JSON.stringify(props.details.settings, sortedKeys);
  const kind = (): RemoteKind => draft().kind;

  const save = async () => {
    setSaving(true);
    setIssues([]);
    try {
      await update({ id: props.details._id, settings: snapshot(draft()) });
      toast("Remote source saved", { description: draft().name });
    } catch (error) {
      setIssues(issuesOf(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      class="flex h-full min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <header class="flex items-start gap-3 px-6 pt-5 pb-4">
        <span class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-brand-soft text-brand">
          <Icon name={kind() === "graphql" ? "braces" : "database"} class="size-[18px]" />
        </span>
        <div class="flex min-w-0 flex-1 flex-col gap-1">
          <div class="flex flex-wrap items-center gap-2">
            <DrawerTitle class="truncate text-[0.9375rem] font-semibold">
              {props.details.settings.name}
            </DrawerTitle>
            <Badge>{kind() === "graphql" ? "GraphQL" : "REST"}</Badge>
            <Show when={props.details.preset}>
              {(preset) => <Badge tone="info">{preset()} preset</Badge>}
            </Show>
            <Show when={props.details.allowPrivate}>
              <Badge tone="warning">Private addresses allowed</Badge>
            </Show>
          </div>
          <p class="m-0 flex min-w-0 items-center gap-1.5 text-xs text-muted">
            {/* The id schema-as-code fields name (`remoteSource`). */}
            <span class="font-mono" title="Source id">
              {props.details.sourceId}
            </span>
            <CopyButton
              value={props.details.sourceId}
              label="Copy the source id"
              copied="Source id copied"
            />
            <span aria-hidden="true">·</span>
            <span class="truncate">
              <Show
                when={props.details.usedBy.length > 0}
                fallback="No fields read this source yet."
              >
                Read by {props.details.usedBy.join(", ")}
              </Show>
            </span>
          </p>
        </div>
      </header>
      <Tabs<string>
        value={tab()}
        onValueChange={(value) => value && setTab(value)}
        class="flex min-h-0 flex-1 flex-col"
      >
        <TabsList
          aria-label="Source settings"
          class="flex shrink-0 gap-5 overflow-x-auto border-b border-line px-6"
        >
          <TabsTab value="connection" class={TAB_CLASS}>
            Connection
          </TabsTab>
          <TabsTab value="types" class={TAB_CLASS}>
            Types
          </TabsTab>
          <TabsTab value="requests" class={TAB_CLASS}>
            Picker & Query fields
          </TabsTab>
          <TabsTab value="test" class={TAB_CLASS}>
            Test request
          </TabsTab>
          <TabsTab value="debug" class={TAB_CLASS}>
            Debug log
            <Show when={props.details.settings.debug}>
              <span class="size-1.5 rounded-full bg-amber-500" aria-hidden="true" />
            </Show>
          </TabsTab>
        </TabsList>
        <div class="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          <TabsPanel value="connection" class="flex flex-col gap-6">
            <ConnectionTab details={props.details} draft={draft()} set={set} />
          </TabsPanel>
          <TabsPanel value="types" class="flex flex-col gap-6">
            <TypesTab details={props.details} draft={draft()} set={set} />
          </TabsPanel>
          <TabsPanel value="requests" class="flex flex-col gap-6">
            <RequestsTab draft={draft()} set={set} />
          </TabsPanel>
          <TabsPanel value="test" class="flex flex-col gap-5">
            <TestTab details={props.details} dirty={dirty()} />
          </TabsPanel>
          <TabsPanel value="debug" class="flex flex-col gap-5">
            <DebugTab details={props.details} onDebug={(debug) => set({ debug })} />
          </TabsPanel>
        </div>
      </Tabs>
      <Show when={issues().length > 0}>
        <div class="border-t border-line px-6 pt-3">
          <IssueList issues={issues()} />
        </div>
      </Show>
      <footer class="flex items-center justify-end gap-2 border-t border-line bg-canvas/50 px-6 py-3.5">
        <Show when={dirty()}>
          <span class="mr-auto flex items-center gap-1.5 text-xs text-muted">
            <span class="size-1.5 rounded-full bg-amber-500" aria-hidden="true" />
            Unsaved changes
          </span>
        </Show>
        <DrawerClose>Close</DrawerClose>
        <Button type="submit" variant="solid" disabled={saving() || !dirty()}>
          Save source
        </Button>
      </footer>
    </form>
  );
}

/** URL, prefix and timeout; headers and secrets; OAuth; caching and limits. */
function ConnectionTab(props: { details: Details; draft: Settings; set: Patch }) {
  const clearCache = useConvexMutation(api.remoteSources.clearCache);
  const headers = () => props.draft.headers;
  const setHeader = (index: number, patch: Partial<{ name: string; value: string }>) =>
    props.set({
      headers: headers().map((header, i) => (i === index ? { ...header, ...patch } : header)),
    });
  const secretOptions = () =>
    props.details.secrets.map((secret) => ({ value: secret.name, label: secret.name }));

  return (
    <>
      <FormGroup title="Source">
        <div class="grid grid-cols-2 gap-3">
          <TextField
            label="Name"
            value={props.draft.name}
            onValueChange={(name) => props.set({ name })}
          />
          <TextField
            label="Type prefix"
            description={`Its types are named ${props.draft.typePrefix}Product in the Content API.`}
            value={props.draft.typePrefix}
            onValueChange={(typePrefix) => props.set({ typePrefix })}
          />
        </div>
        <TextField
          label={props.draft.kind === "graphql" ? "Endpoint" : "Base URL"}
          type="url"
          description={
            props.draft.kind === "graphql"
              ? "Queries are POSTed here."
              : "Request paths are appended to it."
          }
          value={props.draft.url}
          onValueChange={(url) => props.set({ url })}
        />
        <div class="grid grid-cols-2 gap-3">
          <NumberField
            label="Timeout (ms)"
            description="500 ms to 30 s"
            value={props.draft.timeoutMs}
            onValueChange={(value) => props.set({ timeoutMs: value ?? 8000 })}
          />
        </div>
      </FormGroup>
      <FormGroup
        title="Headers"
        description="Sent with every request. A value can read a secret: Bearer {{secrets.apiKey}}."
      >
        <Show when={headers().length > 0}>
          <ul class="m-0 flex list-none flex-col gap-2 p-0" aria-label="Headers">
            <For each={headers()}>
              {(header, index) => (
                <li class="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-2">
                  <Input
                    aria-label={`Header ${index() + 1} name`}
                    placeholder="Authorization"
                    class="font-mono text-[0.8125rem]"
                    value={header.name}
                    onValueChange={(name) => setHeader(index(), { name })}
                  />
                  <Input
                    aria-label={`Header ${index() + 1} value`}
                    placeholder="Bearer {{secrets.apiKey}}"
                    class="font-mono text-[0.8125rem]"
                    value={header.value}
                    onValueChange={(value) => setHeader(index(), { value })}
                  />
                  <IconButton
                    icon="x"
                    variant="ghost"
                    size="sm"
                    label={`Remove header ${header.name || index() + 1}`}
                    onClick={() =>
                      props.set({ headers: headers().filter((_, i) => i !== index()) })
                    }
                  />
                </li>
              )}
            </For>
          </ul>
        </Show>
        <div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => props.set({ headers: [...headers(), { name: "", value: "" }] })}
          >
            <Icon name="plus" class="size-3.5" />
            Add header
          </Button>
        </div>
      </FormGroup>
      <SecretsGroup details={props.details} />
      <FormGroup
        title="OAuth client credentials"
        description="Fetch a bearer token before requests (commercetools and similar APIs)."
      >
        <SwitchField
          label="Use client credentials"
          checked={props.draft.auth !== undefined}
          onCheckedChange={(checked) => {
            const { auth: _auth, ...rest } = props.draft;
            props.set(
              checked
                ? {
                    auth: {
                      kind: "clientCredentials",
                      tokenUrl: "",
                      clientId: "",
                      clientSecret: props.details.secrets[0]?.name ?? "clientSecret",
                    },
                  }
                : rest,
            );
          }}
        />
        <Show when={props.draft.auth}>
          {(auth) => (
            <div class="grid grid-cols-2 gap-3">
              <TextField
                label="Token URL"
                type="url"
                value={auth().tokenUrl}
                onValueChange={(tokenUrl) => props.set({ auth: { ...auth(), tokenUrl } })}
              />
              <TextField
                label="Client ID"
                value={auth().clientId}
                onValueChange={(clientId) => props.set({ auth: { ...auth(), clientId } })}
              />
              <SelectField
                label="Client secret"
                description="A secret of this source."
                placeholder="Set a secret first"
                options={secretOptions()}
                value={auth().clientSecret}
                onValueChange={(clientSecret) =>
                  props.set({ auth: { ...auth(), clientSecret: clientSecret ?? "" } })
                }
              />
              <TextField
                label="Scope"
                value={auth().scope ?? ""}
                onValueChange={(scope) => {
                  const { scope: _scope, ...rest } = auth();
                  props.set({ auth: scope ? { ...rest, scope } : rest });
                }}
              />
            </div>
          )}
        </Show>
      </FormGroup>
      <FormGroup
        title="Caching and limits"
        description="Responses are reused while fresh, and served stale when the source fails."
      >
        <div class="grid grid-cols-3 gap-3">
          <NumberField
            label="Cache TTL (s)"
            description="0 turns caching off"
            value={props.draft.cacheTtlSeconds}
            onValueChange={(value) => props.set({ cacheTtlSeconds: value ?? 0 })}
          />
          <NumberField
            label="Stale-if-error (s)"
            description="At most 7 days"
            value={props.draft.staleIfErrorSeconds}
            onValueChange={(value) => props.set({ staleIfErrorSeconds: value ?? 0 })}
          />
          <NumberField
            label="Rate limit (per min)"
            description="0 turns it off"
            value={props.draft.rateLimitPerMinute}
            onValueChange={(value) => props.set({ rateLimitPerMinute: value ?? 0 })}
          />
        </div>
        <div>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              void clearCache({ id: props.details._id })
                .then((count) =>
                  toast("Cache cleared", {
                    description: `${count} cached ${count === 1 ? "response" : "responses"} removed.`,
                  }),
                )
                .catch((error) =>
                  toast("Couldn't clear the cache", { description: toAppError(error).message }),
                )
            }
          >
            <Icon name="history" class="size-3.5" />
            Clear cache
          </Button>
        </div>
      </FormGroup>
    </>
  );
}

/** Write-only secrets: names and hints, set and removed at once (not with Save). */
function SecretsGroup(props: { details: Details }) {
  const setSecret = useConvexMutation(api.remoteSources.setSecret);
  const removeSecret = useConvexMutation(api.remoteSources.removeSecret);
  const [name, setName] = createSignal("");
  const [value, setValue] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  let valueInput: HTMLInputElement | undefined;

  const store = async () => {
    setBusy(true);
    try {
      await setSecret({ id: props.details._id, name: name().trim(), value: value() });
      toast("Secret saved", { description: `Read it with {{secrets.${name().trim()}}}.` });
      setName("");
      setValue("");
    } catch (error) {
      toast("Couldn't save the secret", { description: toAppError(error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormGroup
      title="Secrets"
      description="Write-only values sealed on the deployment. Only their names and hints are shown."
    >
      <Show when={!props.details.canSealSecrets}>
        <p class="m-0 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          Set TESSERA_ENCRYPTION_KEY on the deployment to store secrets.
        </p>
      </Show>
      <Show when={props.details.secrets.length > 0}>
        <ul
          class="m-0 flex list-none flex-col divide-y divide-line overflow-hidden rounded-lg border border-line p-0"
          aria-label="Secrets"
        >
          <For each={props.details.secrets}>
            {(secret) => (
              <li class="flex items-center gap-3 px-3 py-2 text-sm">
                <Icon name="key" class="size-3.5 text-muted" />
                <Mono>{secret.name}</Mono>
                <span class="font-mono text-xs text-muted">{secret.hint}</span>
                <span class="ml-auto flex items-center gap-0.5">
                  <CopyButton
                    value={`{{secrets.${secret.name}}}`}
                    label={`Copy the placeholder of ${secret.name}`}
                    copied="Placeholder copied"
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Replace secret ${secret.name}`}
                    onClick={() => {
                      setName(secret.name);
                      valueInput?.focus();
                    }}
                  >
                    Replace
                  </Button>
                  <IconButton
                    icon="trash"
                    variant="ghost"
                    size="sm"
                    label={`Remove secret ${secret.name}`}
                    onClick={() =>
                      void removeSecret({ id: props.details._id, name: secret.name })
                        .then(() => toast("Secret removed", { description: secret.name }))
                        .catch((error) =>
                          toast("Couldn't remove the secret", {
                            description: toAppError(error).message,
                          }),
                        )
                    }
                  />
                </span>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <div class="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-2">
        <Input
          aria-label="Secret name"
          placeholder="apiKey"
          class="font-mono text-[0.8125rem]"
          value={name()}
          onValueChange={setName}
        />
        <PasswordInput value={value()} onValueChange={setValue} autoComplete="new-password">
          <PasswordInputControl
            aria-label="Secret value"
            placeholder="Value (write-only)"
            ref={(element: HTMLInputElement) => {
              valueInput = element;
            }}
          />
        </PasswordInput>
        <Button
          size="sm"
          variant="outline"
          disabled={busy() || !name().trim() || !value() || !props.details.canSealSecrets}
          onClick={() => void store()}
        >
          Set secret
        </Button>
      </div>
    </FormGroup>
  );
}

/** The SDL editor, and for GraphQL sources an import from introspection. */
function TypesTab(props: { details: Details; draft: Settings; set: Patch }) {
  const introspect = useConvexAction(api.remoteSources.introspect);
  const [roots, setRoots] = createSignal("");
  const [depth, setDepth] = createSignal<number | null>(2);
  const [busy, setBusy] = createSignal(false);
  const [notice, setNotice] = createSignal<string | null>(null);
  const types = () => sdlTypeNames(props.draft.sdl);

  const runImport = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const result = await introspect({
        id: props.details._id,
        roots: roots()
          .split(/[\s,]+/)
          .filter(Boolean),
        depth: depth() ?? 2,
      });
      if (result.error) {
        setNotice(result.error);
        return;
      }
      props.set({ sdl: result.sdl });
      setNotice(
        result.missing.length > 0
          ? `Imported. Not found: ${result.missing.join(", ")}. Review the SDL, then save.`
          : "Imported. Review the SDL, then save.",
      );
    } catch (error) {
      setNotice(toAppError(error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <CodeField
        label="SDL"
        language="graphql"
        size="lg"
        value={props.draft.sdl}
        onChange={(sdl) => props.set({ sdl })}
        description="Object types, enums and scalars describing the JSON the source returns. Fields take no arguments; every value can be null."
      />
      <div class="flex flex-wrap items-center gap-1.5 text-xs text-muted">
        <span>Object types:</span>
        <Show when={types().length > 0} fallback={<span>none yet</span>}>
          <For each={types()}>
            {(type) => (
              <code class="rounded bg-canvas px-1.5 py-px font-mono text-[11px] text-ink ring-1 ring-line ring-inset">
                {props.draft.typePrefix}
                {type}
              </code>
            )}
          </For>
        </Show>
      </div>
      <Show when={props.draft.kind === "graphql"}>
        <FormGroup
          title="Import from introspection"
          description="Asks the saved endpoint for its schema and turns the types you name, plus those they reach, into SDL. It replaces the editor's text."
        >
          <div class="grid grid-cols-[minmax(0,1fr)_8rem_auto] items-end gap-3">
            <TextField
              label="Root types"
              placeholder="Product, Collection"
              value={roots()}
              onValueChange={setRoots}
            />
            <NumberField label="Depth" value={depth()} onValueChange={setDepth} />
            <Button
              variant="outline"
              disabled={busy() || !roots().trim()}
              onClick={() => void runImport()}
            >
              {busy() ? "Importing…" : "Import types"}
            </Button>
          </div>
          <Show when={notice()}>
            <p role="status" class="m-0 text-xs text-muted">
              {notice()}
            </p>
          </Show>
        </FormGroup>
      </Show>
    </>
  );
}

/** External types (the reference picker's search and lookup) and top-level Query fields. */
function RequestsTab(props: { draft: Settings; set: Patch }) {
  const types = () => sdlTypeNames(props.draft.sdl);
  const typeOptions = () => types().map((type) => ({ value: type, label: type }));
  const setExternal = (index: number, next: ExternalType) =>
    props.set({
      externalTypes: props.draft.externalTypes.map((item, i) => (i === index ? next : item)),
    });
  const setRoot = (index: number, next: RootField) =>
    props.set({
      rootFields: props.draft.rootFields.map((item, i) => (i === index ? next : item)),
    });

  return (
    <>
      <FormGroup
        title="External types"
        description="Types editors can pick records of in external reference fields: how to search them, fetch one by id, and read its id, title and image."
      >
        <For each={props.draft.externalTypes}>
          {(external, index) => (
            <section
              class="flex flex-col gap-4 rounded-lg border border-line bg-surface p-4 shadow-xs"
              aria-label={`External type ${external.type || index() + 1}`}
            >
              <div class="flex items-end gap-3">
                <div class="flex-1">
                  <SelectField
                    label="Type"
                    options={typeOptions()}
                    value={external.type || null}
                    onValueChange={(type) =>
                      setExternal(index(), { ...external, type: type ?? "" })
                    }
                  />
                </div>
                <IconButton
                  icon="trash"
                  variant="ghost"
                  label={`Remove external type ${external.type}`}
                  onClick={() =>
                    props.set({
                      externalTypes: props.draft.externalTypes.filter((_, i) => i !== index()),
                    })
                  }
                />
              </div>
              <div class="grid grid-cols-3 gap-3">
                <TextField
                  label={`${external.type} id path`}
                  value={external.idPath}
                  onValueChange={(idPath) => setExternal(index(), { ...external, idPath })}
                />
                <TextField
                  label={`${external.type} title path`}
                  value={external.titlePath}
                  onValueChange={(titlePath) => setExternal(index(), { ...external, titlePath })}
                />
                <TextField
                  label={`${external.type} image path`}
                  placeholder="Optional"
                  value={external.imagePath ?? ""}
                  onValueChange={(imagePath) => {
                    const { imagePath: _old, ...rest } = external;
                    setExternal(index(), imagePath ? { ...rest, imagePath } : rest);
                  }}
                />
              </div>
              <div class="flex flex-col gap-5">
                <div class="flex flex-col gap-2">
                  <h4 class="m-0 text-xs font-medium text-muted uppercase">Search</h4>
                  <RequestEditor
                    kind={props.draft.kind}
                    label={`${external.type} search`}
                    value={external.search}
                    onChange={(search) => setExternal(index(), { ...external, search })}
                    hint={
                      <>
                        Returns a list. Placeholders:{" "}
                        <PlaceholderList placeholders={["{{query}}", "{{locale}}"]} />
                      </>
                    }
                  />
                </div>
                <div class="flex flex-col gap-2 border-t border-line pt-4">
                  <h4 class="m-0 text-xs font-medium text-muted uppercase">Lookup</h4>
                  <RequestEditor
                    kind={props.draft.kind}
                    label={`${external.type} lookup`}
                    value={external.lookup}
                    onChange={(lookup) => setExternal(index(), { ...external, lookup })}
                    hint={
                      <>
                        Returns one record. Placeholders:{" "}
                        <PlaceholderList placeholders={["{{id}}", "{{locale}}"]} />
                      </>
                    }
                  />
                </div>
              </div>
            </section>
          )}
        </For>
        <div>
          <Button
            size="sm"
            variant="outline"
            disabled={types().length === 0}
            onClick={() =>
              props.set({
                externalTypes: [
                  ...props.draft.externalTypes,
                  {
                    type: types()[0] ?? "",
                    search: starterRequest(props.draft.kind, "/search?q={{query}}", ""),
                    lookup: starterRequest(props.draft.kind, "/items/{{id}}", ""),
                    idPath: "id",
                    titlePath: "title",
                  },
                ],
              })
            }
          >
            <Icon name="plus" class="size-3.5" />
            Add external type
          </Button>
        </div>
      </FormGroup>
      <FormGroup
        title="Top-level Query fields"
        description="Query fields that pass a request straight through to the source, e.g. shopifyProducts(first: 10)."
      >
        <For each={props.draft.rootFields}>
          {(root, index) => (
            <section
              class="flex flex-col gap-4 rounded-lg border border-line bg-surface p-4 shadow-xs"
              aria-label={`Query field ${root.name || index() + 1}`}
            >
              <div class="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-3">
                <TextField
                  label="Field name"
                  placeholder="products"
                  value={root.name}
                  onValueChange={(name) => setRoot(index(), { ...root, name })}
                />
                <SelectField
                  label={`${root.name || "Field"} returns`}
                  options={typeOptions()}
                  value={root.returnType || null}
                  onValueChange={(returnType) =>
                    setRoot(index(), { ...root, returnType: returnType ?? "" })
                  }
                />
                <IconButton
                  icon="trash"
                  variant="ghost"
                  label={`Remove Query field ${root.name}`}
                  onClick={() =>
                    props.set({
                      rootFields: props.draft.rootFields.filter((_, i) => i !== index()),
                    })
                  }
                />
              </div>
              <div class="grid grid-cols-2 gap-3">
                <TextField
                  label={`${root.name || "Field"} description`}
                  placeholder="Optional"
                  value={root.description ?? ""}
                  onValueChange={(description) => {
                    const { description: _old, ...rest } = root;
                    setRoot(index(), description ? { ...rest, description } : rest);
                  }}
                />
                <div class="flex items-end pb-1.5">
                  <SwitchField
                    label="Returns a list"
                    checked={root.list}
                    onCheckedChange={(list) => setRoot(index(), { ...root, list })}
                  />
                </div>
              </div>
              <div class="flex flex-col gap-2">
                <h4 class="m-0 text-xs font-medium text-muted uppercase">Arguments</h4>
                <For each={root.args}>
                  {(arg, argIndex) => {
                    const setArg = (patch: Partial<RootField["args"][number]>) =>
                      setRoot(index(), {
                        ...root,
                        args: root.args.map((item, i) =>
                          i === argIndex() ? { ...item, ...patch } : item,
                        ),
                      });
                    return (
                      <div class="grid grid-cols-[minmax(0,1fr)_8rem_auto_auto] items-center gap-2">
                        <Input
                          aria-label={`${root.name} argument ${argIndex() + 1} name`}
                          placeholder="first"
                          class="font-mono text-[0.8125rem]"
                          value={arg.name}
                          onValueChange={(name) => setArg({ name })}
                        />
                        <select
                          aria-label={`${root.name} argument ${argIndex() + 1} type`}
                          class="h-8 rounded-md border border-line bg-surface px-2 text-[0.8125rem]"
                          value={arg.type}
                          onChange={(event) => {
                            const type = ARG_TYPES.find((t) => t === event.currentTarget.value);
                            if (type) setArg({ type });
                          }}
                        >
                          <For each={ARG_TYPES}>
                            {(type) => <option value={type}>{type}</option>}
                          </For>
                        </select>
                        <span class="flex items-center gap-1.5 text-xs text-muted">
                          <CheckboxControl
                            label={`${root.name} argument ${arg.name || argIndex() + 1} required`}
                            checked={arg.required}
                            onCheckedChange={(required) => setArg({ required })}
                          />
                          Required
                        </span>
                        <IconButton
                          icon="x"
                          variant="ghost"
                          size="sm"
                          label={`Remove argument ${arg.name || argIndex() + 1}`}
                          onClick={() =>
                            setRoot(index(), {
                              ...root,
                              args: root.args.filter((_, i) => i !== argIndex()),
                            })
                          }
                        />
                      </div>
                    );
                  }}
                </For>
                <div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setRoot(index(), {
                        ...root,
                        args: [...root.args, { name: "", type: "String", required: false }],
                      })
                    }
                  >
                    <Icon name="plus" class="size-3.5" />
                    Add argument
                  </Button>
                </div>
              </div>
              <RequestEditor
                kind={props.draft.kind}
                label={root.name || "Field"}
                value={root.request}
                onChange={(request) => setRoot(index(), { ...root, request })}
                hint={
                  <>
                    Placeholders:{" "}
                    <PlaceholderList
                      placeholders={[
                        ...root.args.map((arg) => `{{args.${arg.name}}}`),
                        "{{locale}}",
                      ]}
                    />
                  </>
                }
              />
            </section>
          )}
        </For>
        <div>
          <Button
            size="sm"
            variant="outline"
            disabled={types().length === 0}
            onClick={() =>
              props.set({
                rootFields: [
                  ...props.draft.rootFields,
                  {
                    name: "",
                    args: [],
                    returnType: types()[0] ?? "",
                    list: true,
                    request: starterRequest(props.draft.kind, "/", ""),
                  },
                ],
              })
            }
          >
            <Icon name="plus" class="size-3.5" />
            Add Query field
          </Button>
        </div>
      </FormGroup>
    </>
  );
}

/** "Test request": renders a request with sample variables against the saved settings. */
function TestTab(props: { details: Details; dirty: boolean }) {
  const test = useConvexAction(api.remoteSources.testRequest);
  const first = props.details.settings.externalTypes[0];
  const [request, setRequest] = createSignal<RemoteRequest>(
    first?.search ?? starterRequest(props.details.settings.kind, "/", "{ __typename }"),
  );
  const [vars, setVars] = createSignal(
    '{\n  "query": "",\n  "id": "",\n  "doc": {},\n  "args": {}\n}',
  );
  const [busy, setBusy] = createSignal(false);
  const [result, setResult] = createSignal<FunctionReturnType<
    typeof api.remoteSources.testRequest
  > | null>(null);

  const send = async () => {
    setBusy(true);
    try {
      setResult(await test({ id: props.details._id, request: request(), vars: vars() }));
    } catch (error) {
      setResult({
        outcome: { ok: false, code: toAppError(error).code, message: toAppError(error).message },
        durationMs: 0,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p class="m-0 text-[0.8125rem] text-muted">
        Sends one request with the <strong class="font-medium text-ink">saved</strong> settings,
        bypassing the cache.
        <Show when={props.dirty}> Save your changes first to test them.</Show>
      </p>
      <div class="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <RequestEditor
          kind={props.details.settings.kind}
          label="Test"
          value={request()}
          onChange={setRequest}
        />
        <CodeField
          label="Sample variables"
          language="json"
          value={vars()}
          onChange={setVars}
          description="Values for {{query}}, {{id}}, {{doc.*}} and {{args.*}}."
        />
      </div>
      <div class="flex items-center gap-3">
        <Button variant="outline" disabled={busy()} onClick={() => void send()}>
          <Icon name="send" class="size-3.5" />
          {busy() ? "Sending…" : "Send request"}
        </Button>
        <Show when={result()}>
          {(current) => (
            <span role="status" class="flex flex-wrap items-center gap-2 text-xs text-muted">
              <Badge tone={current().outcome.ok ? "success" : "danger"}>
                {current().outcome.ok ? "OK" : (current().outcome.code ?? "Error")}
              </Badge>
              <span>{current().durationMs} ms</span>
              <Show when={current().outcome.cache}>{(cache) => <span>· {cache()}</span>}</Show>
            </span>
          )}
        </Show>
      </div>
      <Show when={result()}>
        {(current) => (
          <Show
            when={current().outcome.ok}
            fallback={
              <p class="m-0 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                {current().outcome.message}
              </p>
            }
          >
            <CodeField
              label="Response"
              language="json"
              size="lg"
              readOnly
              value={current().outcome.data ?? "null"}
            />
          </Show>
        )}
      </Show>
    </>
  );
}

const OUTCOME_TONES: Record<string, "success" | "info" | "warning" | "danger"> = {
  ok: "success",
  cached: "info",
  stale: "warning",
  error: "danger",
  rateLimited: "warning",
};

/** Debug logging (saved at once) and the newest 50 calls, secrets redacted. */
function DebugTab(props: { details: Details; onDebug: (debug: boolean) => void }) {
  const update = useConvexMutation(api.remoteSources.update);
  const clearLogs = useConvexMutation(api.remoteSources.clearDebugLogs);
  const logs = useQuery(() => convexQuery(api.remoteSources.debugLogs, { id: props.details._id }));

  return (
    <>
      <div class="rounded-lg border border-line px-3.5 py-3">
        <SwitchField
          label="Debug logging"
          description="Log each request and response, with secrets redacted. Turn it off when you're done."
          checked={props.details.settings.debug}
          onCheckedChange={(debug) => {
            props.onDebug(debug);
            void update({
              id: props.details._id,
              settings: { ...snapshot(props.details.settings), debug },
            }).catch((error) =>
              toast("Couldn't change debug logging", { description: issuesOf(error)[0] }),
            );
          }}
        />
      </div>
      <Loading fallback={<RowsSkeleton />}>
        <Show
          when={logs.data.length > 0}
          fallback={
            <EmptyState
              icon="terminal"
              title="No calls logged"
              description={
                props.details.settings.debug
                  ? "Calls this source makes show up here as they happen."
                  : "Turn on debug logging, then make a request."
              }
            />
          }
        >
          <div class="flex items-center justify-between">
            <span class="text-xs text-muted">Newest first, at most 50.</span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void clearLogs({ id: props.details._id })}
            >
              Clear log
            </Button>
          </div>
          <ul class="m-0 flex list-none flex-col gap-2 p-0" aria-label="Debug log">
            <For each={logs.data}>
              {(log) => (
                <li class="overflow-clip rounded-lg border border-line bg-surface">
                  <details class="group/log">
                    <summary class="flex cursor-pointer list-none items-center gap-3 px-3 py-2.5 text-sm hover:bg-canvas/70">
                      <Icon
                        name="chevronRight"
                        class="size-3.5 shrink-0 text-muted transition-transform group-open/log:rotate-90"
                      />
                      <Badge tone={OUTCOME_TONES[log.outcome] ?? "neutral"}>{log.outcome}</Badge>
                      <span class="font-mono text-xs">{log.method}</span>
                      <span
                        class="min-w-0 flex-1 truncate font-mono text-xs text-muted"
                        title={log.url}
                      >
                        {log.url}
                      </span>
                      <span class="shrink-0 text-xs text-muted">
                        {log.origin}
                        {log.status !== undefined ? ` · ${log.status}` : ""} · {log.durationMs} ms
                      </span>
                      <RelativeTime time={log._creationTime} class="shrink-0 text-xs text-muted" />
                    </summary>
                    <div class="flex flex-col gap-3 border-t border-line px-3 py-3 text-xs">
                      <Show when={log.error}>
                        <p class="m-0 text-red-600 dark:text-red-400">{log.error}</p>
                      </Show>
                      <Show when={log.requestHeaders.length > 0}>
                        <div>
                          <p class="m-0 mb-1.5 font-medium">Request headers</p>
                          <pre class="m-0 overflow-auto rounded-md border border-line bg-canvas p-2.5 font-mono">
                            {log.requestHeaders.map((h) => `${h.name}: ${h.value}`).join("\n")}
                          </pre>
                        </div>
                      </Show>
                      <Show when={log.requestBody}>
                        <div>
                          <p class="m-0 mb-1.5 font-medium">Request body</p>
                          <pre class="m-0 max-h-48 overflow-auto rounded-md border border-line bg-canvas p-2.5 font-mono break-all whitespace-pre-wrap">
                            {log.requestBody}
                          </pre>
                        </div>
                      </Show>
                      <Show when={log.responseBody}>
                        <div>
                          <p class="m-0 mb-1.5 font-medium">Response (first 8 KB)</p>
                          <pre class="m-0 max-h-64 overflow-auto rounded-md border border-line bg-canvas p-2.5 font-mono break-all whitespace-pre-wrap">
                            {log.responseBody}
                          </pre>
                        </div>
                      </Show>
                    </div>
                  </details>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Loading>
    </>
  );
}
