import { json } from "@codemirror/lang-json";
import { EditorView, keymap } from "@codemirror/view";
import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { createFileRoute } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { Badge, Button, EmptyState, Icon, type IconName, Kbd, PageHeader } from "@tessera/ui";
import { Resizable, ResizableHandle, ResizablePanel } from "@ui-sdk/solid/resizable";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { graphql, graphqlLanguageSupport, updateSchema } from "cm6-graphql";
import {
  buildClientSchema,
  type ExecutionResult,
  GraphQLError,
  type GraphQLSchema,
  getIntrospectionQuery,
  getOperationAST,
  type IntrospectionQuery,
  parse,
  printSchema,
} from "graphql";
import { createEffect, createMemo, createSignal, For, Loading, onSettled, Show } from "solid-js";
import { AgentEndpointsMenu } from "~/components/AgentEndpointsMenu";
import { CodeEditor } from "~/components/CodeEditor";
import { SpinnerIcon } from "~/components/Spinner";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

export const Route = createFileRoute("/_authed/projects/$slug/playground")({
  ssr: false,
  component: PlaygroundPage,
});

const lowerFirst = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);

interface PlaygroundRequest {
  query: string;
  variables: string;
  /** `performance.now()` when Run was pressed, to time the first answer. */
  startedAt: number;
}

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);
const PANEL_CLASS =
  "flex h-[30rem] min-h-0 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-xs lg:h-auto";

function PlaygroundPage() {
  const workspace = useWorkspace();
  const environmentId = () => workspace().environment._id;
  const storageKey = () => `tessera:playground:${environmentId()}`;

  // The schema comes from introspection, through the same query the playground runs, so the
  // editor's completions update as soon as the schema changes.
  const introspection = useQuery(() =>
    convexQuery(api.graphql.studio, {
      environmentId: environmentId(),
      query: getIntrospectionQuery(),
    }),
  );
  const schema = createMemo((): GraphQLSchema | undefined => {
    const body: ExecutionResult<IntrospectionQuery> = JSON.parse(introspection.data);
    return body.data ? buildClientSchema(body.data) : undefined;
  });
  const sdl = createMemo(() => {
    const current = schema();
    return current ? printSchema(current) : "";
  });

  const example = () => {
    const model = workspace().snapshot.models.find((candidate) => candidate.kind === "model");
    if (!model) return "query {\n  __typename\n}\n";
    const title = model.fields.find((field) => field.id === model.titleFieldId);
    return `query Latest${model.pluralApiId} {\n  ${lowerFirst(model.pluralApiId)}(first: 5) {\n    id\n${title ? `    ${title.apiId}\n` : ""}    updatedAt\n  }\n}\n`;
  };
  const [query, setQuery] = createSignal(
    localStorage.getItem(`${storageKey()}:query`) ?? example(),
  );
  const [variables, setVariables] = createSignal(
    localStorage.getItem(`${storageKey()}:variables`) ?? "{}",
  );
  const [request, setRequest] = createSignal<PlaygroundRequest | null>(null);
  const [panel, setPanel] = createSignal<"result" | "schema">("result");
  const [queryView, setQueryView] = createSignal<EditorView>();

  const run = () => {
    setPanel("result");
    setRequest({ query: query(), variables: variables(), startedAt: performance.now() });
    return true;
  };

  // Completions and linting follow the schema once both the editor and the schema are ready.
  createEffect(
    () => ({ view: queryView(), current: schema() }),
    ({ view, current }) => {
      if (view && current) updateSchema(view, current);
    },
  );

  return (
    // On lg+ the page fills the raised panel exactly: the viewport less the panel's margins and
    // border (1rem + 2px) and the 3rem header, so only the editors scroll.
    <div class="flex flex-col gap-5 px-5 pt-7 pb-5 sm:px-8 lg:h-[calc(100svh-4rem-2px)]">
      <PageHeader
        title="API playground"
        description="Run GraphQL against this environment as you, so every stage is readable. Query results stay live as content changes."
        actions={
          <>
            <SegmentedControl<"result" | "schema">
              aria-label="Right panel"
              value={panel()}
              onValueChange={(next) => next && setPanel(next)}
            >
              <SegmentedControlIndicator />
              <SegmentedControlItem value="result">Result</SegmentedControlItem>
              <SegmentedControlItem value="schema">Schema</SegmentedControlItem>
            </SegmentedControl>
            <Button
              variant="solid"
              onClick={run}
              aria-keyshortcuts={IS_MAC ? "Meta+Enter" : "Control+Enter"}
              aria-label="Run"
            >
              Run
              <kbd class="ml-0.5 inline-flex h-5 items-center rounded bg-white/20 px-1 font-sans text-[11px] font-medium">
                {IS_MAC ? "⌘↵" : "Ctrl ↵"}
              </kbd>
            </Button>
          </>
        }
      />
      <div class="grid min-h-0 flex-1 gap-4 lg:grid-cols-2 lg:grid-rows-[minmax(0,1fr)]">
        <section aria-label="Request" class={PANEL_CLASS}>
          <Resizable
            orientation="vertical"
            autoSaveId="tessera-playground-request"
            class="min-h-0 flex-1 rounded-none border-0"
          >
            <ResizablePanel id="playground-query" minSize="96px" class="flex min-h-0 flex-col p-0">
              <PanelHeader icon="braces" title="Query">
                <span class="text-xs text-muted">GraphQL</span>
              </PanelHeader>
              <CodeEditor
                label="Query"
                class="min-h-0 flex-1"
                value={query()}
                onChange={(next) => {
                  setQuery(next);
                  localStorage.setItem(`${storageKey()}:query`, next);
                }}
                extensions={[keymap.of([{ key: "Mod-Enter", run }]), graphql()]}
                onView={setQueryView}
              />
            </ResizablePanel>
            <ResizableHandle
              aria-label="Resize the variables pane"
              tabindex="0"
              class="bg-line hover:bg-brand focus-visible:bg-brand data-[dragging]:bg-brand"
            />
            <ResizablePanel
              id="playground-variables"
              defaultSize="200px"
              minSize="96px"
              collapsible
              collapsedSize="36px"
              class="flex min-h-0 flex-col p-0"
            >
              <PanelHeader icon="braces" title="Variables">
                <span class="text-xs text-muted">JSON</span>
              </PanelHeader>
              <CodeEditor
                label="Variables"
                class="min-h-0 flex-1"
                value={variables()}
                onChange={(next) => {
                  setVariables(next);
                  localStorage.setItem(`${storageKey()}:variables`, next);
                }}
                extensions={[keymap.of([{ key: "Mod-Enter", run }]), json()]}
              />
            </ResizablePanel>
          </Resizable>
        </section>
        <section aria-label={panel() === "schema" ? "Schema" : "Result"} class={PANEL_CLASS}>
          {/* Both stay mounted, so switching panels neither reruns a mutation nor loses timing. */}
          <div class={panel() === "result" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
            <ResultPanel request={request()} />
          </div>
          <div class={panel() === "schema" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
            <PanelHeader icon="fileText" title="Schema">
              <span class="text-xs text-muted">
                SDL ·{" "}
                {
                  Object.keys(schema()?.getTypeMap() ?? {}).filter((name) => !name.startsWith("__"))
                    .length
                }{" "}
                types
              </span>
              {/* API-12: copyable SDL, OpenAPI, llms.txt and change feed URLs. */}
              <AgentEndpointsMenu />
            </PanelHeader>
            <CodeEditor
              label="Schema"
              class="min-h-0 flex-1"
              readOnly
              value={sdl()}
              extensions={[graphqlLanguageSupport(), EditorView.lineWrapping]}
            />
          </div>
        </section>
      </div>
    </div>
  );
}

/** The strip at the top of a panel: what it holds, and its status on the right. */
function PanelHeader(props: { icon: IconName; title: string; children?: JSX.Element }) {
  return (
    <div class="flex h-9 shrink-0 items-center gap-2 border-b border-line bg-canvas/50 px-3">
      <Icon name={props.icon} class="size-3.5 text-muted" />
      <span class="text-xs font-medium">{props.title}</span>
      <div class="ml-auto flex min-w-0 items-center gap-2">{props.children}</div>
    </div>
  );
}

function ResultPanel(props: { request: PlaygroundRequest | null }) {
  return (
    <Show
      when={props.request}
      fallback={
        <>
          <PanelHeader icon="terminal" title="Result" />
          <div class="flex flex-1 items-center justify-center">
            <EmptyState
              icon="terminal"
              title="Run a query to see its result"
              description="The JSON response shows up here. Query results stay live; mutations run once."
              action={
                <span class="flex items-center gap-1 text-xs text-muted">
                  Press <Kbd>{IS_MAC ? "⌘" : "Ctrl"}</Kbd>
                  <Kbd>↵</Kbd> in the editor
                </span>
              }
            />
          </div>
        </>
      }
    >
      {(request) => (
        <Loading fallback={<RunningResult />}>
          <Show when={isMutation(request().query)} fallback={<LiveResult request={request()} />}>
            {/* Keyed by the request, so each run of a mutation writes once. */}
            <For each={[request()]}>{(current) => <MutationResult request={current} />}</For>
          </Show>
        </Loading>
      )}
    </Show>
  );
}

function RunningResult() {
  return (
    <>
      <PanelHeader icon="terminal" title="Result">
        <span class="flex items-center gap-1.5 text-xs text-muted" role="status">
          <SpinnerIcon class="size-3.5 text-brand" />
          Running…
        </span>
      </PanelHeader>
      <div class="flex-1" />
    </>
  );
}

/** Whether the request's operation is a mutation; one that doesn't parse runs as a query. */
function isMutation(query: string): boolean {
  try {
    return getOperationAST(parse(query))?.operation === "mutation";
  } catch {
    return false;
  }
}

/** Runs a mutation once, as the signed-in member, and shows its result. */
function MutationResult(props: { request: PlaygroundRequest }) {
  const workspace = useWorkspace();
  const mutate = useConvexMutation(api.graphql.studioMutate);
  const [answer, setAnswer] = createSignal<{ body: ExecutionResult; ms: number } | null>(null);
  onSettled(() => {
    const { query, variables, startedAt } = props.request;
    const settle = (body: ExecutionResult) =>
      setAnswer({ body, ms: Math.round(performance.now() - startedAt) });
    void mutate({
      environmentId: workspace().environment._id,
      query,
      ...(variables.trim() ? { variables } : {}),
    })
      .then((text) => settle(JSON.parse(text)))
      .catch((error) => settle({ errors: [new GraphQLError(toAppError(error).message)] }));
  });
  return (
    <Show when={answer()} fallback={<RunningResult />}>
      {(result) => (
        <ResultView
          body={result().body}
          ms={result().ms}
          note="Mutations run once, as you, with your permissions."
        />
      )}
    </Show>
  );
}

function LiveResult(props: { request: PlaygroundRequest }) {
  const workspace = useWorkspace();
  const result = useQuery(() =>
    convexQuery(api.graphql.studio, {
      environmentId: workspace().environment._id,
      query: props.request.query,
      ...(props.request.variables.trim() ? { variables: props.request.variables } : {}),
    }),
  );
  const body = createMemo((): ExecutionResult => JSON.parse(result.data));
  // The time to the first answer of each run; live updates after it don't change it.
  const [timing, setTiming] = createSignal<{ startedAt: number; ms: number } | null>(null);
  createEffect(
    () => ({ answered: body(), startedAt: props.request.startedAt }),
    ({ startedAt }) => {
      if (timing()?.startedAt !== startedAt) {
        setTiming({ startedAt, ms: Math.round(performance.now() - startedAt) });
      }
    },
  );
  return (
    <ResultView
      body={body()}
      ms={timing()?.ms}
      note="Updates when the content it reads changes."
      live
    />
  );
}

function ResultView(props: {
  body: ExecutionResult;
  note: string;
  ms: number | undefined;
  live?: boolean;
}) {
  const pretty = () => JSON.stringify(props.body, null, 2);
  const errorCount = () => props.body.errors?.length ?? 0;
  return (
    <>
      <PanelHeader icon="terminal" title="Result">
        <span class="hidden truncate text-xs text-muted xl:inline">
          {errorCount() > 0 ? "" : props.note}
        </span>
        <Show when={props.ms !== undefined}>
          <span class="text-xs whitespace-nowrap text-muted tabular-nums">{props.ms} ms</span>
        </Show>
        <Show
          when={errorCount() === 0}
          fallback={
            <Badge tone="danger">
              {errorCount()} {errorCount() === 1 ? "error" : "errors"}
            </Badge>
          }
        >
          <Badge tone="success">
            <Show when={props.live} fallback="OK">
              <span class="relative flex size-1.5">
                <span class="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500 opacity-60" />
                <span class="relative inline-flex size-1.5 rounded-full bg-emerald-500" />
              </span>
              Live
            </Show>
          </Badge>
        </Show>
      </PanelHeader>
      <CodeEditor
        label="Result"
        class="min-h-0 flex-1"
        readOnly
        value={pretty()}
        extensions={[json(), EditorView.lineWrapping]}
      />
    </>
  );
}
