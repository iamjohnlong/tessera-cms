import { json } from "@codemirror/lang-json";
import { Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { useQuery } from "@tanstack/solid-query";
import { createFileRoute } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { Badge, Button, Icon, IconButton, PageHeader, Skeleton } from "@tessera-cms/ui";
import { Menu, MenuContent, MenuItem, MenuItemIcon, MenuTrigger } from "@ui-sdk/solid/menu";
import { Resizable, ResizableHandle, ResizablePanel } from "@ui-sdk/solid/resizable";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { toast } from "@ui-sdk/solid/toast";
import { graphql, graphqlLanguageSupport, updateSchema } from "cm6-graphql";
import {
  buildClientSchema,
  buildSchema,
  type ExecutionResult,
  type GraphQLSchema,
  getIntrospectionQuery,
  type IntrospectionQuery,
  printSchema,
} from "graphql";
import { createEffect, createMemo, createSignal, For, Loading, Show, untrack } from "solid-js";
import { z } from "zod";
import { AgentEndpointsMenu } from "~/components/AgentEndpointsMenu";
import { CODE_PALETTE, CodeEditor } from "~/components/CodeEditor";
import { ContextBar } from "~/components/playground/ContextBar";
import { DocsExplorer, type DocsTarget } from "~/components/playground/DocsExplorer";
import {
  graphqlHover,
  headersExtensions,
  variablesExtensions,
} from "~/components/playground/editors";
import { IdentityPicker } from "~/components/playground/IdentityPicker";
import { Library, SaveQueryDialog } from "~/components/playground/Library";
import {
  applyContext,
  buildRequest,
  clearHistory,
  clientCodeOf,
  contextOf,
  curlOf,
  type Draft,
  draftOf,
  EMPTY_CONTEXT,
  type Endpoint,
  fetchCodeOf,
  type HistoryItem,
  type Identity,
  isGraphql,
  MANAGEMENT_REST_ENDPOINTS,
  operationsOf,
  pickOperation,
  prettify,
  prettifyJson,
  REST_METHODS,
  type ReadContext,
  type RequestInput,
  readHistory,
  recordHistory,
  type SavedQuery,
  type SavedRequest,
  sameRequest,
  savedRequestOf,
  titleOf,
} from "~/components/playground/model";
import { IS_MAC, PanelHeader, ResponsePanel, type Run } from "~/components/playground/Response";
import { RestConsole, type RestSuggestion } from "~/components/playground/RestConsole";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

const ENDPOINTS = ["content", "management", "rest", "managementRest"] as const;

/** `endpoint` picks the API; `saved` opens a saved query (a shareable link). */
const searchSchema = z.object({
  endpoint: z.enum(ENDPOINTS).optional().catch(undefined),
  saved: z.string().optional().catch(undefined),
});

export const Route = createFileRoute("/_authed/projects/$slug/playground")({
  ssr: false,
  validateSearch: searchSchema,
  component: () => (
    <Loading fallback={<PlaygroundSkeleton />}>
      <PlaygroundPage />
    </Loading>
  ),
});

/** Where the deployment serves HTTP actions (the APIs), and its WebSocket URL for the client. */
const SITE_URL = import.meta.env.VITE_CONVEX_SITE_URL as string | undefined;
const CONVEX_URL = import.meta.env.VITE_CONVEX_URL as string | undefined;

const lowerFirst = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);

const PANEL_CLASS =
  "flex h-[30rem] min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-xs lg:h-auto";
const EDITOR_TAB_CLASS =
  "rounded-md px-1.5 py-0.5 text-xs font-medium text-muted outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-brand aria-pressed:bg-zinc-200/70 aria-pressed:text-ink dark:aria-pressed:bg-white/10";

const MANAGEMENT_EXAMPLE = `query Viewer {
  viewer {
    project
    environment
    schemaVersion
    token {
      name
      permissions
      stages
    }
  }
}
`;

interface OpenApiOperation {
  summary?: string;
  parameters?: { name: string; in: string }[];
}

/** A path of an OpenAPI document: its operations by method, and the parameters they share. */
interface OpenApiPath {
  parameters?: { name: string; in: string }[];
  get?: OpenApiOperation;
  post?: OpenApiOperation;
  put?: OpenApiOperation;
  patch?: OpenApiOperation;
  delete?: OpenApiOperation;
}

const OPENAPI_KEYS = {
  GET: "get",
  POST: "post",
  PUT: "put",
  PATCH: "patch",
  DELETE: "delete",
} as const;

/** A value fetched over HTTP for `key`, refetched when the key changes; null without a key. */
function createFetched<T>(key: () => string | null, load: () => Promise<T>) {
  const [state, setState] = createSignal<{ key: string; value?: T; failed?: boolean } | null>(null);
  createEffect(key, (current) => {
    if (current === null) {
      setState(null);
      return;
    }
    setState({ key: current });
    const settle = (result: { value?: T; failed?: boolean }) => {
      if (untrack(state)?.key === current) setState({ key: current, ...result });
    };
    load().then(
      (value) => settle({ value }),
      () => settle({ failed: true }),
    );
  });
  return state;
}

/** The playground while its context and saved queries load: header, toolbar and the panels. */
function PlaygroundSkeleton() {
  const libraryOpen =
    (localStorage.getItem("tessera:playground:library") ?? String(window.innerWidth >= 1280)) ===
    "true";
  const panel = (extra: string) => (
    <div class={`${PANEL_CLASS} ${extra}`}>
      <div class="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3">
        <Skeleton class="h-3.5 w-24" />
      </div>
    </div>
  );
  return (
    <div
      role="status"
      class="flex flex-col gap-4 px-5 pt-7 pb-5 sm:px-8 lg:h-[calc(100svh-4rem-2px)]"
    >
      <span class="sr-only">{t("common.loading")}</span>
      <PageHeader
        title={t("common.apiPlayground")}
        description={t("playground.runTheContentAndManagementApis")}
        actions={
          <div class="flex items-center gap-2">
            <Skeleton class="h-8 w-8 sm:w-24" />
            <Skeleton class="h-8 w-24" />
            <Skeleton class="h-8 w-20" />
          </div>
        }
      />
      <div class="flex min-w-0 flex-wrap items-center gap-2">
        <For each={["hidden w-8 lg:block", "w-44", "w-32", "w-28", "w-20", "w-32", "w-32"]}>
          {(width) => <Skeleton class={`h-8 ${width}`} />}
        </For>
      </div>
      <div
        class={`grid min-h-0 flex-1 gap-4 ${
          libraryOpen
            ? "lg:grid-cols-[16rem_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[17rem_minmax(0,1fr)_minmax(0,1fr)] xl:grid-rows-[minmax(0,1fr)]"
            : "lg:grid-cols-2 lg:grid-rows-[minmax(0,1fr)]"
        }`}
      >
        {panel(
          `order-last h-[26rem] lg:order-none lg:row-span-2 xl:row-span-1 ${libraryOpen ? "" : "lg:hidden"}`,
        )}
        {panel("")}
        {panel("")}
      </div>
    </div>
  );
}

function PlaygroundPage() {
  const workspace = useWorkspace();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const projectId = () => workspace().project._id;
  const storageKey = (part: string) => `tessera:playground:${projectId()}:${part}`;

  const endpoint = (): Endpoint => search().endpoint ?? "content";

  // The environment requests read: the workspace's, until another is chosen here.
  const [environmentId, setEnvironmentId] = createSignal(workspace().environment._id);
  const [environment, setEnvironment] = createSignal(workspace().environment.apiId);
  const playground = useQuery(() =>
    convexQuery(api.playground.context, { environmentId: environmentId() }),
  );
  const saved = useQuery(() => convexQuery(api.savedQueries.list, { projectId: projectId() }));
  const alias = () =>
    playground.data.aliases.find((candidate) => candidate.name === environment())?.name ?? null;
  const chooseEnvironment = (name: string) => {
    const target =
      playground.data.environments.find((candidate) => candidate.apiId === name)?._id ??
      playground.data.aliases.find((candidate) => candidate.name === name)?.environmentId;
    if (!target) return false;
    setEnvironment(name);
    setEnvironmentId(target);
    return true;
  };

  const example = () => {
    const model = workspace().snapshot.models.find((candidate) => candidate.kind === "model");
    if (!model) return "query {\n  __typename\n}\n";
    const title = model.fields.find((field) => field.id === model.titleFieldId);
    return `query Latest${model.pluralApiId} {\n  ${lowerFirst(model.pluralApiId)}(first: 5) {\n    id\n${title ? `    ${title.apiId}\n` : ""}    updatedAt\n  }\n}\n`;
  };
  const initialDrafts = (): Record<Endpoint, Draft> => {
    const rest = (path: string) => ({ method: "GET", path, params: [], body: "" });
    const model = workspace().snapshot.models.find((candidate) => candidate.kind === "model");
    const defaults: Record<Endpoint, Draft> = {
      content: {
        // The query the playground kept per environment before it kept drafts per project.
        query:
          localStorage.getItem(`tessera:playground:${workspace().environment._id}:query`) ??
          example(),
        variables: "",
        headers: "",
        rest: rest("/"),
      },
      management: { query: MANAGEMENT_EXAMPLE, variables: "", headers: "", rest: rest("/") },
      rest: {
        query: "",
        variables: "",
        headers: "",
        rest: rest(`/${lowerFirst(model?.pluralApiId ?? "")}`),
      },
      managementRest: { query: "", variables: "", headers: "", rest: rest("/viewer") },
    };
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(storageKey("drafts")) ?? "null");
      return typeof stored === "object" && stored !== null ? { ...defaults, ...stored } : defaults;
    } catch {
      return defaults;
    }
  };
  const [drafts, setDrafts] = createSignal(initialDrafts());
  const draft = () => drafts()[endpoint()];
  const patchDraft = (patch: Partial<Draft>) => {
    const next = { ...drafts(), [endpoint()]: { ...draft(), ...patch } };
    setDrafts(next);
    localStorage.setItem(storageKey("drafts"), JSON.stringify(next));
  };

  const [identity, setIdentity] = createSignal<Identity>({ kind: "session" });
  const [context, setContext] = createSignal<ReadContext>(EMPTY_CONTEXT);
  const [activeId, setActiveId] = createSignal<string | null>(null);
  const [operationName, setOperationName] = createSignal<string | null>(null);
  const [run, setRun] = createSignal<Run | null>(null);
  const [panel, setPanel] = createSignal<"response" | "docs" | "schema">("response");
  const [docsTarget, setDocsTarget] = createSignal<DocsTarget | null>(null);
  const [editorTab, setEditorTab] = createSignal<"variables" | "headers">("variables");
  const [queryView, setQueryView] = createSignal<EditorView>();
  const [libraryOpen, setLibraryOpen] = createSignal(
    (localStorage.getItem("tessera:playground:library") ?? String(window.innerWidth >= 1280)) ===
      "true",
  );
  // The link names the open saved query only while its own endpoint is shown.
  const setEndpoint = (next: Endpoint) => {
    const opened = saved.data.find((query) => query._id === activeId());
    void navigate({
      search: (previous) => ({
        ...previous,
        endpoint: next,
        saved: opened?.request.endpoint === next ? opened._id : undefined,
      }),
      replace: true,
    });
  };
  const [history, setHistory] = createSignal<HistoryItem[]>(readHistory(projectId()));
  const [saving, setSaving] = createSignal(false);
  // The open saved query, while the endpoint it's for is the one shown.
  const active = () =>
    saved.data.find((query) => query._id === activeId() && query.request.endpoint === endpoint()) ??
    null;

  // The schema as the signed-in member sees it: the same live query the playground runs, so
  // completions follow schema changes at once.
  const introspection = useQuery(() =>
    convexQuery(api.graphql.studio, {
      environmentId: environmentId(),
      query: getIntrospectionQuery(),
    }),
  );
  const sessionSchema = createMemo((): GraphQLSchema | undefined => {
    const body: ExecutionResult<IntrospectionQuery> = JSON.parse(introspection.data);
    return body.data ? buildClientSchema(body.data) : undefined;
  });

  const requestInput = (as: Identity = identity()): RequestInput => ({
    site: SITE_URL ?? "",
    endpoint: endpoint(),
    draft: draft(),
    identity: as,
    context: context(),
    project: workspace().project.slug,
    environment: environment(),
    schema: schema(),
    operationName: operationName(),
  });

  // A token and the public see their own schema: fewer stages, or only the public models.
  const remoteSchema = createFetched(
    () => {
      const who = identity();
      if (!SITE_URL || endpoint() !== "content" || who.kind === "session") return null;
      return who.kind === "token" ? `token:${who.secret}` : `public:${environment()}`;
    },
    async () => {
      const built = buildRequest({
        ...requestInput(),
        draft: { ...draft(), query: getIntrospectionQuery(), variables: "", headers: "" },
        context: EMPTY_CONTEXT,
        schema: undefined,
        operationName: null,
      });
      if ("error" in built) throw new Error(built.error);
      const response = await fetch(built.request.url, {
        method: "POST",
        headers: { ...built.request.headers, "Content-Type": "application/json" },
        body: JSON.stringify({ query: getIntrospectionQuery() }),
      });
      const body: ExecutionResult<IntrospectionQuery> = await response.json();
      if (!body.data) throw new Error("No schema");
      return buildClientSchema(body.data);
    },
  );
  const managementSchema = createFetched(
    () => (SITE_URL && endpoint() === "management" ? "management" : null),
    async () =>
      buildSchema(await (await fetch(`${SITE_URL}/management/graphql/schema.graphql`)).text()),
  );
  const schema = createMemo((): GraphQLSchema | undefined => {
    if (endpoint() === "management") return managementSchema()?.value;
    if (endpoint() !== "content") return undefined;
    if (identity().kind === "session") return sessionSchema();
    // Under lockdown a token can't introspect: write against the member's schema instead.
    return remoteSchema()?.value ?? (playground.data.lockdown ? sessionSchema() : undefined);
  });
  const sdl = createMemo(() => {
    const current = schema();
    return current ? printSchema(current) : "";
  });
  createEffect(
    () => ({ view: queryView(), current: schema() }),
    ({ view, current }) => {
      if (view) updateSchema(view, current);
    },
  );

  // The Content REST API's paths, from the environment's OpenAPI document as the identity sees it.
  const openapi = createFetched(
    () => {
      const who = identity();
      if (!SITE_URL || endpoint() !== "rest" || who.kind === "session") return null;
      return who.kind === "token" ? `token:${who.secret}` : `public:${environment()}`;
    },
    async (): Promise<RestSuggestion[]> => {
      const built = buildRequest({
        ...requestInput(),
        draft: {
          ...draft(),
          headers: "",
          rest: { method: "GET", path: "/openapi.json", params: [], body: "" },
        },
        context: EMPTY_CONTEXT,
      });
      if ("error" in built) throw new Error(built.error);
      const response = await fetch(built.request.url, { headers: built.request.headers });
      if (!response.ok) throw new Error("No OpenAPI document");
      const document: { paths?: Record<string, OpenApiPath> } = await response.json();
      return Object.entries(document.paths ?? {}).flatMap(([path, item]) =>
        REST_METHODS.flatMap((method) => {
          const operation = item[OPENAPI_KEYS[method]];
          return operation
            ? [
                {
                  method,
                  path,
                  summary: operation.summary ?? "",
                  // Parameters of the path apply to each of its operations.
                  params: [...(item.parameters ?? []), ...(operation.parameters ?? [])]
                    .filter((parameter) => parameter.in === "query")
                    .map((parameter) => parameter.name),
                },
              ]
            : [];
        }),
      );
    },
  );
  const restSuggestions = (): RestSuggestion[] =>
    endpoint() === "managementRest" ? MANAGEMENT_REST_ENDPOINTS : (openapi()?.value ?? []);
  const restNote = () =>
    endpoint() !== "rest"
      ? undefined
      : identity().kind === "session"
        ? t("playground.chooseAnApiTokenOrPublic")
        : openapi()?.failed
          ? t("playground.theOpenapiDocumentDidntLoadFor")
          : undefined;

  const operations = createMemo(() => (isGraphql(endpoint()) ? operationsOf(draft().query) : []));
  const sessionAllowed = () => endpoint() === "content";

  const send = () => {
    const target = endpoint();
    const who = identity();
    const startedAt = performance.now();
    const id = (run()?.id ?? 0) + 1;
    setPanel("response");
    setHistory(
      recordHistory(projectId(), {
        id: `${Date.now()}`,
        at: Date.now(),
        endpoint: target,
        title: titleOf(target, draft()),
        ranAs: who.kind,
        draft: draft(),
        context: context(),
      }),
    );
    if (who.kind === "session") {
      if (target !== "content") {
        setRun({
          id,
          startedAt,
          transport: "refused",
          title: t("playground.thisApiTakesApiTokens"),
          message: t("playground.theManagementAndRestApisDont"),
        });
        return true;
      }
      const query = applyContext(draft().query, schema(), context());
      const operation = pickOperation(query, operationName());
      setRun({
        id,
        startedAt,
        transport: "session",
        mutation: operation?.kind === "mutation",
        environmentId: environmentId(),
        query,
        variables: draft().variables,
        operationName: operations().length > 1 ? (operation?.name ?? null) : null,
        locales: context().locales,
        stega: context().stega,
      });
      return true;
    }
    if (!SITE_URL) {
      setRun({
        id,
        startedAt,
        transport: "refused",
        title: t("playground.theApisAddressIsntConfigured"),
        message: t("playground.setViteConvexSiteUrlSo"),
      });
      return true;
    }
    const built = buildRequest(requestInput());
    setRun(
      "error" in built
        ? {
            id,
            startedAt,
            transport: "refused",
            title: t("playground.theRequestIsntValid"),
            message: built.error,
          }
        : { id, startedAt, transport: "http", request: built.request, graphql: isGraphql(target) },
    );
    return true;
  };

  const tidy = () => {
    if (isGraphql(endpoint())) {
      patchDraft({
        query: prettify(draft().query),
        variables: prettifyJson(draft().variables),
        headers: prettifyJson(draft().headers),
      });
    } else {
      patchDraft({
        headers: prettifyJson(draft().headers),
        rest: { ...draft().rest, body: prettifyJson(draft().rest.body) },
      });
    }
    return true;
  };

  const open = (request: SavedRequest, savedId: string | null) => {
    const target = request.endpoint;
    const next = { ...drafts(), [target]: draftOf(request, drafts()[target]) };
    setDrafts(next);
    localStorage.setItem(storageKey("drafts"), JSON.stringify(next));
    setContext(contextOf(request));
    if (request.context?.environment && identity().kind !== "token") {
      chooseEnvironment(request.context.environment);
    }
    setActiveId(savedId);
    setOperationName(null);
    void navigate({
      search: (previous) => ({ ...previous, endpoint: target, saved: savedId ?? undefined }),
      replace: true,
    });
  };

  // A link to a saved query opens it once the list has it.
  let linked: string | undefined;
  createEffect(
    () => ({ id: search().saved, queries: saved.data }),
    ({ id, queries }) => {
      if (!id || id === linked) return;
      linked = id;
      if (id === activeId()) return;
      const query = queries.find((candidate) => candidate._id === id);
      if (query) open(query.request, query._id);
      else {
        toast(t("playground.thatSavedQueryIsntAvailable"), {
          description: t("playground.itWasDeletedOrItsPersonal"),
        });
      }
    },
  );

  const update = useConvexMutation(api.savedQueries.update);
  const persist = useConvexMutation(api.persistedQueries.register);
  const currentRequest = () => savedRequestOf(endpoint(), draft(), context(), environment());
  const dirty = () => {
    const current = active();
    return current !== null && !sameRequest(current.request, currentRequest());
  };
  const save = () => {
    const current = active();
    if (!current?.editable) {
      setSaving(true);
      return true;
    }
    void update({ savedQueryId: current._id, request: currentRequest() }).then(
      () => toast(t("common.saved"), { description: current.name }),
      (cause) => toast(t("playground.couldntSaveIt"), { description: toAppError(cause).message }),
    );
    return true;
  };
  const linkOf = (query: SavedQuery) =>
    `${location.origin}/projects/${workspace().project.slug}/playground?saved=${query._id}`;

  const copy = (text: string, what: string) => {
    void navigator.clipboard.writeText(text);
    toast(what, { description: t("playground.theTokenIsTesseraTokenNever") });
  };
  /** The request as HTTP for copies: a member's session becomes a token placeholder. */
  const copyable = () => {
    const who = identity();
    const built = buildRequest(
      requestInput(who.kind === "session" ? { kind: "token", secret: "", label: "" } : who),
      "$TESSERA_TOKEN",
    );
    if ("error" in built) {
      toast(t("playground.theRequestIsntValid"), { description: built.error });
      return null;
    }
    return built.request;
  };

  // Ahead of the editors' own bindings: ⌘↵ is "insert a blank line" in CodeMirror's defaults.
  const shortcuts = Prec.highest(
    keymap.of([
      { key: "Mod-Enter", run: send },
      { key: "Shift-Mod-p", run: tidy },
      { key: "Mod-s", run: save },
    ]),
  );

  return (
    // On lg+ the page fills the raised panel exactly: the viewport less the panel's margins and
    // border (1rem + 2px) and the 3rem header, so only the panels scroll.
    // biome-ignore lint/a11y/noStaticElementInteractions: page-wide shortcuts, also outside the editors
    <div
      class={`flex flex-col gap-4 px-5 pt-7 pb-5 sm:px-8 lg:h-[calc(100svh-4rem-2px)] ${CODE_PALETTE}`}
      onKeyDown={(event) => {
        // The editors' own keymaps handle these first.
        if (event.defaultPrevented || !(IS_MAC ? event.metaKey : event.ctrlKey)) return;
        const handled =
          event.key === "Enter" ? send() : event.key.toLowerCase() === "s" ? save() : false;
        if (handled) event.preventDefault();
      }}
    >
      <PageHeader
        title={t("common.apiPlayground")}
        description={t("playground.runTheContentAndManagementApis")}
        actions={
          <>
            <Menu>
              <MenuTrigger data-size="sm" aria-label={t("playground.copyAs")} class="shrink-0">
                <Icon name="copy" class="size-3.5" />
                <span class="hidden sm:inline">{t("playground.copyAs")}</span>
              </MenuTrigger>
              <MenuContent align="end" class="min-w-52">
                <MenuItem
                  onSelect={() => {
                    const request = copyable();
                    if (request) copy(curlOf(request), t("playground.curlCommandCopied"));
                  }}
                >
                  <MenuItemIcon>
                    <Icon name="terminal" class="size-4" />
                  </MenuItemIcon>
                  cURL
                </MenuItem>
                <MenuItem
                  onSelect={() => {
                    const request = copyable();
                    if (request) copy(fetchCodeOf(request), t("playground.fetchCodeCopied"));
                  }}
                >
                  <MenuItemIcon>
                    <Icon name="braces" class="size-4" />
                  </MenuItemIcon>
                  {t("playground.javascriptFetch")}
                </MenuItem>
                <Show when={endpoint() === "content"}>
                  <MenuItem
                    onSelect={() =>
                      copy(
                        clientCodeOf(requestInput(), CONVEX_URL ?? ""),
                        "@tessera-cms/client code copied",
                      )
                    }
                  >
                    <MenuItemIcon>
                      <Icon name="box" class="size-4" />
                    </MenuItemIcon>
                    @tessera-cms/client
                  </MenuItem>
                </Show>
              </MenuContent>
            </Menu>
            <div class="flex shrink-0 items-center">
              <Button
                size="sm"
                class="rounded-e-none"
                onClick={save}
                aria-keyshortcuts={IS_MAC ? "Meta+S" : "Control+S"}
              >
                <Icon name="star" class="size-3.5" />
                {t("common.save")}
              </Button>
              <Menu>
                <MenuTrigger
                  data-size="sm"
                  aria-label={t("playground.moreWaysToSave")}
                  class="-ms-px w-7 shrink-0 rounded-s-none px-0"
                >
                  <Icon name="chevronDown" class="size-3.5" />
                </MenuTrigger>
                <MenuContent align="end" class="min-w-56">
                  <MenuItem onSelect={() => setSaving(true)}>
                    <MenuItemIcon>
                      <Icon name="plus" class="size-4" />
                    </MenuItemIcon>
                    {t("playground.saveAsANewQuery")}
                  </MenuItem>
                  <Show when={active()}>
                    {(current) => (
                      <MenuItem
                        onSelect={() => {
                          void navigator.clipboard.writeText(linkOf(current()));
                          toast(t("common.linkCopied"), {
                            description: current().shared
                              ? t("playground.anyoneInTheProjectCanOpen")
                              : t("playground.onlyYouCanOpenItShare"),
                          });
                        }}
                      >
                        <MenuItemIcon>
                          <Icon name="link" class="size-4" />
                        </MenuItemIcon>
                        {t("common.copyLink")}
                      </MenuItem>
                    )}
                  </Show>
                  <Show when={endpoint() === "content"}>
                    <MenuItem
                      disabled={!playground.data.canPersist}
                      title={
                        playground.data.canPersist
                          ? t("playground.registerTheQueryByItsSha")
                          : t("playground.registeringPersistedQueriesTakesTheChange")
                      }
                      onSelect={() =>
                        void persist({
                          environmentId: environmentId(),
                          query: draft().query,
                          name: active()?.name ?? titleOf("content", draft()),
                        }).then(
                          (hash) => {
                            void navigator.clipboard.writeText(hash);
                            toast(t("playground.savedAsAPersistedQuery"), {
                              description: t("playground.itsIdIsCopiedManageIt"),
                            });
                          },
                          (cause) =>
                            toast(t("playground.couldntPersistIt"), {
                              description: toAppError(cause).message,
                            }),
                        )
                      }
                    >
                      <MenuItemIcon>
                        <Icon name="hash" class="size-4" />
                      </MenuItemIcon>
                      {t("playground.saveAsPersistedQuery")}
                    </MenuItem>
                  </Show>
                </MenuContent>
              </Menu>
            </div>
            <Button
              variant="solid"
              onClick={send}
              aria-keyshortcuts={IS_MAC ? "Meta+Enter" : "Control+Enter"}
              aria-label={t("playground.run")}
            >
              <Trans
                message="playground.run2"
                values={{ value: IS_MAC ? "⌘↵" : t("playground.ctrl") }}
                tags={{
                  kbd: (children) => (
                    <kbd class="ms-0.5 inline-flex h-5 items-center rounded bg-white/20 px-1 font-sans text-[11px] font-medium">
                      {children}
                    </kbd>
                  ),
                }}
              />
            </Button>
          </>
        }
      />
      <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-2">
        <IconButton
          icon="panelLeft"
          label={
            libraryOpen()
              ? t("playground.hideSavedQueriesAndHistory")
              : t("playground.showSavedQueriesAndHistory")
          }
          size="sm"
          class="hidden lg:inline-flex"
          aria-pressed={libraryOpen() ? "true" : "false"}
          onClick={() => {
            const next = !libraryOpen();
            setLibraryOpen(next);
            localStorage.setItem("tessera:playground:library", String(next));
          }}
        />
        <SegmentedControl<"content" | "management">
          aria-label="API"
          value={endpoint() === "content" || endpoint() === "rest" ? "content" : "management"}
          onValueChange={(next) =>
            next &&
            setEndpoint(
              next === "content"
                ? isGraphql(endpoint())
                  ? "content"
                  : "rest"
                : isGraphql(endpoint())
                  ? "management"
                  : "managementRest",
            )
          }
        >
          <SegmentedControlIndicator />
          <SegmentedControlItem value="content">{t("common.content")}</SegmentedControlItem>
          <SegmentedControlItem value="management">
            {t("playground.management")}
          </SegmentedControlItem>
        </SegmentedControl>
        <SegmentedControl<"graphql" | "rest">
          aria-label={t("playground.protocol")}
          value={isGraphql(endpoint()) ? "graphql" : "rest"}
          onValueChange={(next) =>
            next &&
            setEndpoint(
              next === "graphql"
                ? endpoint() === "rest" || endpoint() === "content"
                  ? "content"
                  : "management"
                : endpoint() === "content" || endpoint() === "rest"
                  ? "rest"
                  : "managementRest",
            )
          }
        >
          <SegmentedControlIndicator />
          <SegmentedControlItem value="graphql">GraphQL</SegmentedControlItem>
          <SegmentedControlItem value="rest">REST</SegmentedControlItem>
        </SegmentedControl>
        <IdentityPicker
          identity={identity()}
          onChange={setIdentity}
          context={playground.data}
          projectId={projectId()}
          projectSlug={workspace().project.slug}
          environmentId={environmentId()}
          environment={environment()}
          alias={alias()}
          permissions={workspace().permissions}
          sessionAllowed={sessionAllowed()}
          site={SITE_URL}
        />
        <Show when={endpoint() === "content" || endpoint() === "rest"}>
          <ContextBar
            endpoint={endpoint()}
            identity={identity()}
            playground={playground.data}
            environment={environment()}
            onEnvironment={chooseEnvironment}
            context={context()}
            onContext={setContext}
          />
        </Show>
      </div>
      <div
        class={`grid min-h-0 flex-1 gap-4 ${
          libraryOpen()
            ? "lg:grid-cols-[16rem_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[17rem_minmax(0,1fr)_minmax(0,1fr)] xl:grid-rows-[minmax(0,1fr)]"
            : "lg:grid-cols-2 lg:grid-rows-[minmax(0,1fr)]"
        }`}
      >
        <section
          aria-label={t("playground.savedQueriesAndHistory")}
          class={`${PANEL_CLASS} order-last h-[26rem] lg:order-none lg:row-span-2 xl:row-span-1 ${libraryOpen() ? "" : "lg:hidden"}`}
        >
          <Library
            saved={saved.data}
            activeId={active()?._id ?? null}
            history={history()}
            canShare={playground.data.canShare}
            onOpenSaved={(query) => open(query.request, query._id)}
            onOpenHistory={(item) => {
              open(savedRequestOf(item.endpoint, item.draft, item.context, environment()), null);
            }}
            onClearHistory={() => {
              clearHistory(projectId());
              setHistory([]);
            }}
            onRestore={(request) => open(request, activeId())}
            linkOf={linkOf}
          />
        </section>
        <section aria-label={t("playground.request")} class={PANEL_CLASS}>
          {/* Keyed by the endpoint: each API has its own editors and undo history. */}
          <For each={[endpoint()]}>
            {(target) => (
              <Show
                when={isGraphql(target)}
                fallback={
                  <>
                    <PanelHeader icon="send" title={t("playground.request")}>
                      <SavedName query={active()} dirty={dirty()} />
                      <IconButton
                        icon="alignLeft"
                        label={t("playground.prettify")}
                        variant="ghost"
                        size="sm"
                        onClick={tidy}
                      />
                    </PanelHeader>
                    <RestConsole
                      base={target === "rest" ? "/rest/v1" : "/management/v1"}
                      rest={draft().rest}
                      onChange={(rest) => patchDraft({ rest })}
                      headers={draft().headers}
                      onHeaders={(headers) => patchDraft({ headers })}
                      suggestions={restSuggestions()}
                      suggestionsNote={restNote()}
                      onRun={send}
                      shortcuts={shortcuts}
                    />
                  </>
                }
              >
                <Resizable
                  orientation="vertical"
                  autoSaveId="tessera-playground-request"
                  class="min-h-0 flex-1 rounded-none border-0"
                >
                  <ResizablePanel
                    id="playground-query"
                    minSize="96px"
                    class="flex min-h-0 flex-col p-0"
                  >
                    <PanelHeader icon="braces" title={t("common.query")}>
                      <SavedName query={active()} dirty={dirty()} />
                      <Show when={operations().length > 1}>
                        <Select<string>
                          value={pickOperation(draft().query, operationName())?.name ?? ""}
                          onValueChange={(next) =>
                            typeof next === "string" && setOperationName(next || null)
                          }
                          itemToLabel={(value) => value || t("playground.unnamedOperation")}
                        >
                          <SelectTrigger
                            aria-label={t("playground.operationToRun")}
                            title={t("playground.operationToRun")}
                            class="h-6 max-w-40 min-w-0 gap-1 px-1.5 text-xs"
                          >
                            <SelectValue class="min-w-0 truncate" />
                            <Icon name="chevronDown" class="size-3 shrink-0 text-muted" />
                          </SelectTrigger>
                          <SelectContent>
                            <For each={operations()}>
                              {(operation) => (
                                <SelectItem value={operation.name ?? ""}>
                                  {operation.name ?? t("playground.unnamedOperation")}
                                </SelectItem>
                              )}
                            </For>
                          </SelectContent>
                        </Select>
                      </Show>
                      <IconButton
                        icon="alignLeft"
                        label={t("playground.prettify")}
                        variant="ghost"
                        size="sm"
                        aria-keyshortcuts={IS_MAC ? "Shift+Meta+P" : "Shift+Control+P"}
                        onClick={tidy}
                      />
                    </PanelHeader>
                    <CodeEditor
                      label={t("common.query")}
                      class="min-h-0 flex-1"
                      value={draft().query}
                      onChange={(query) => patchDraft({ query })}
                      extensions={[
                        shortcuts,
                        graphql(undefined, {
                          onShowInDocs: (field, type, parentType) => {
                            const owner = field ? (parentType ?? type) : type;
                            if (!owner) return;
                            setDocsTarget(field ? { type: owner, field } : { type: owner });
                            setPanel("docs");
                          },
                        }),
                        graphqlHover,
                      ]}
                      onView={setQueryView}
                    />
                  </ResizablePanel>
                  <ResizableHandle
                    aria-label={t("playground.resizeTheVariablesAndHeadersPane")}
                    tabindex="0"
                    class="bg-line hover:bg-brand focus-visible:bg-brand data-[dragging]:bg-brand"
                  />
                  <ResizablePanel
                    id="playground-variables"
                    defaultSize="180px"
                    minSize="96px"
                    collapsible
                    collapsedSize="36px"
                    class="flex min-h-0 flex-col p-0"
                  >
                    <div class="flex h-9 shrink-0 items-center gap-1 border-b border-line bg-canvas/50 px-2">
                      <button
                        type="button"
                        class={EDITOR_TAB_CLASS}
                        aria-pressed={editorTab() === "variables" ? "true" : "false"}
                        onClick={() => setEditorTab("variables")}
                      >
                        {t("playground.variables")}
                      </button>
                      <button
                        type="button"
                        class={EDITOR_TAB_CLASS}
                        aria-pressed={editorTab() === "headers" ? "true" : "false"}
                        onClick={() => setEditorTab("headers")}
                      >
                        {t("common.headers")}
                      </button>
                      <span class="ms-auto text-xs text-muted">JSON</span>
                    </div>
                    <div
                      class={
                        editorTab() === "variables" ? "flex min-h-0 flex-1 flex-col" : "hidden"
                      }
                    >
                      <CodeEditor
                        label={t("playground.variables")}
                        class="min-h-0 flex-1"
                        value={draft().variables}
                        onChange={(variables) => patchDraft({ variables })}
                        extensions={[
                          shortcuts,
                          json(),
                          ...variablesExtensions(() => untrack(() => draft().query)),
                        ]}
                      />
                    </div>
                    <div
                      class={editorTab() === "headers" ? "flex min-h-0 flex-1 flex-col" : "hidden"}
                    >
                      <CodeEditor
                        label={t("common.headers")}
                        class="min-h-0 flex-1"
                        value={draft().headers}
                        onChange={(headers) => patchDraft({ headers })}
                        extensions={[shortcuts, json(), ...headersExtensions]}
                      />
                    </div>
                  </ResizablePanel>
                </Resizable>
              </Show>
            )}
          </For>
        </section>
        <section aria-label={t("playground.responseAndDocs")} class={PANEL_CLASS}>
          <div class="flex h-9 shrink-0 items-center gap-2 border-b border-line px-2">
            <SegmentedControl<"response" | "docs" | "schema">
              aria-label={t("playground.rightPanel")}
              value={panel()}
              onValueChange={(next) => next && setPanel(next)}
              data-size="sm"
              class="shrink-0"
            >
              <SegmentedControlIndicator />
              <SegmentedControlItem value="response">{t("common.response")}</SegmentedControlItem>
              <SegmentedControlItem value="docs">{t("playground.docs")}</SegmentedControlItem>
              <SegmentedControlItem value="schema">{t("common.schema")}</SegmentedControlItem>
            </SegmentedControl>
            <div class="ms-auto flex min-w-0 items-center gap-2">
              <Show when={panel() !== "response" && schema()}>
                {(current) => (
                  <span class="hidden truncate text-xs text-muted 2xl:inline">
                    {
                      Object.keys(current().getTypeMap()).filter((name) => !name.startsWith("__"))
                        .length
                    }{" "}
                    {t("playground.types")}
                  </span>
                )}
              </Show>
              {/* API-12: copyable SDL, OpenAPI, llms.txt and change feed URLs. */}
              <AgentEndpointsMenu />
            </div>
          </div>
          {/* All stay mounted, so switching panels neither reruns a mutation nor loses timing. */}
          <div class={panel() === "response" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
            <ResponsePanel run={run()} />
          </div>
          <div class={panel() === "docs" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
            <DocsExplorer schema={schema()} target={docsTarget()} />
          </div>
          <div class={panel() === "schema" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
            <CodeEditor
              label={t("common.schema")}
              class="min-h-0 flex-1"
              readOnly
              value={sdl()}
              extensions={[graphqlLanguageSupport(), EditorView.lineWrapping]}
            />
          </div>
        </section>
      </div>
      <SaveQueryDialog
        open={saving()}
        onOpenChange={setSaving}
        existing={null}
        canShare={playground.data.canShare}
        projectId={projectId()}
        request={currentRequest}
        suggestedName={
          isGraphql(endpoint()) ? (operations()[0]?.name ?? "") : titleOf(endpoint(), draft())
        }
        onSaved={(savedQueryId) => {
          setActiveId(savedQueryId);
          linked = savedQueryId;
          void navigate({
            search: (previous) => ({ ...previous, saved: savedQueryId }),
            replace: true,
          });
        }}
      />
    </div>
  );
}

/** The open saved query's name in a panel header, marked when the editors differ from it. */
function SavedName(props: { query: SavedQuery | null; dirty: boolean }) {
  return (
    <Show when={props.query}>
      {(query) => (
        <span class="flex min-w-0 items-center gap-1.5 text-xs text-muted" title={query().name}>
          <Icon name="star" class="size-3 shrink-0" />
          <span class="min-w-0 truncate">{query().name}</span>
          <Show when={props.dirty}>
            <Badge tone="warning">{t("playground.edited")}</Badge>
          </Show>
        </span>
      )}
    </Show>
  );
}
