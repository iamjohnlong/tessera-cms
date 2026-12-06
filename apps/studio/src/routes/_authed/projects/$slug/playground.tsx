import { json } from "@codemirror/lang-json";
import type { EditorView } from "@codemirror/view";
import { keymap } from "@codemirror/view";
import { useQuery } from "@tanstack/solid-query";
import { createFileRoute } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { Badge, Button } from "@tessera/ui";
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
import { CodeEditor } from "~/components/CodeEditor";
import { Spinner } from "~/components/Spinner";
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
}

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
    setRequest({ query: query(), variables: variables() });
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
    <div class="flex h-[calc(100svh-3.5rem)] flex-col gap-3 p-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-xl font-semibold">API playground</h1>
          <p class="text-sm text-muted">
            Runs as you, so every stage is readable. Results update live as content changes. Press
            ⌘⏎ (Ctrl+Enter) to run.
          </p>
        </div>
        <div class="flex items-center gap-2">
          <SegmentedControl<"result" | "schema">
            aria-label="Right panel"
            value={panel()}
            onValueChange={(next) => next && setPanel(next)}
          >
            <SegmentedControlIndicator />
            <SegmentedControlItem value="result">Result</SegmentedControlItem>
            <SegmentedControlItem value="schema">Schema</SegmentedControlItem>
          </SegmentedControl>
          <Button variant="solid" onClick={run}>
            Run
          </Button>
        </div>
      </div>
      <div class="grid min-h-0 flex-1 grid-cols-2 gap-3">
        <div class="flex min-h-0 flex-col gap-3">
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
          <div class="flex h-40 flex-col gap-1">
            <span class="text-xs font-medium text-muted">Variables (JSON)</span>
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
          </div>
        </div>
        <div class="min-h-0">
          <Show when={panel() === "schema"} fallback={<ResultPanel request={request()} />}>
            <CodeEditor
              label="Schema"
              class="h-full"
              readOnly
              value={sdl()}
              extensions={[graphqlLanguageSupport()]}
            />
          </Show>
        </div>
      </div>
    </div>
  );
}

function ResultPanel(props: { request: PlaygroundRequest | null }) {
  return (
    <Show
      when={props.request}
      fallback={
        <div class="flex h-full items-center justify-center rounded-md border border-dashed border-line text-sm text-muted">
          Run a query to see its result.
        </div>
      }
    >
      {(request) => (
        <Loading fallback={<Spinner />}>
          <Show when={isMutation(request().query)} fallback={<LiveResult request={request()} />}>
            {/* Keyed by the request, so each run of a mutation writes once. */}
            <For each={[request()]}>{(current) => <MutationResult request={current} />}</For>
          </Show>
        </Loading>
      )}
    </Show>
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
  const [body, setBody] = createSignal<ExecutionResult | null>(null);
  onSettled(() => {
    const { query, variables } = props.request;
    void mutate({
      environmentId: workspace().environment._id,
      query,
      ...(variables.trim() ? { variables } : {}),
    })
      .then((text) => setBody(JSON.parse(text)))
      .catch((error) => setBody({ errors: [new GraphQLError(toAppError(error).message)] }));
  });
  return (
    <Show when={body()} fallback={<Spinner />}>
      {(result) => (
        <ResultView body={result()} note="Mutations run once, as you, with your permissions." />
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
  return <ResultView body={body()} note="Updates when the content it reads changes." live />;
}

function ResultView(props: { body: ExecutionResult; note: string; live?: boolean }) {
  const pretty = () => JSON.stringify(props.body, null, 2);
  const failed = () => (props.body.errors?.length ?? 0) > 0;
  return (
    <div class="flex h-full flex-col gap-1">
      <div class="flex items-center gap-2 text-xs text-muted">
        <Badge tone={failed() ? "warning" : "success"}>
          {failed() ? "errors" : props.live ? "live" : "done"}
        </Badge>
        <span>{failed() ? "The request failed." : props.note}</span>
      </div>
      <CodeEditor
        label="Result"
        class="min-h-0 flex-1"
        readOnly
        value={pretty()}
        extensions={[json()]}
      />
    </div>
  );
}
