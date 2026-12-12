import { json } from "@codemirror/lang-json";
import { foldAll, unfoldAll } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { Badge, EmptyState, Icon, IconButton, type IconName, Kbd } from "@tessera-cms/ui";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { toast } from "@ui-sdk/solid/toast";
import { createEffect, createMemo, createSignal, For, Loading, onSettled, Show } from "solid-js";
import { CodeEditor } from "~/components/CodeEditor";
import { SpinnerIcon } from "~/components/Spinner";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { cacheSummary, type HttpAnswer, type HttpRequest, type Pair, send } from "./model";

/** One press of Run: what it sends and how. */
export type Run = { id: number; startedAt: number } & (
  | {
      /** The signed-in member's Content GraphQL request, over the WebSocket. */
      transport: "session";
      mutation: boolean;
      environmentId: Id<"environments">;
      query: string;
      variables: string;
      operationName: string | null;
      locales: string[];
      stega: boolean;
    }
  | { transport: "http"; request: HttpRequest; graphql: boolean }
  /** A run that can't be sent, with why. */
  | { transport: "refused"; title: string; message: string }
);

export const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);

/** The strip at the top of a panel: what it holds, and its controls on the right. */
export function PanelHeader(props: { icon: IconName; title: string; children?: JSX.Element }) {
  return (
    <div class="flex h-9 shrink-0 items-center gap-2 border-b border-line bg-canvas/50 px-3">
      <Icon name={props.icon} class="size-3.5 shrink-0 text-muted" />
      <span class="shrink-0 text-xs font-medium">{props.title}</span>
      <div class="ms-auto flex min-w-0 items-center gap-2">{props.children}</div>
    </div>
  );
}

/** The response of the latest run: its body with JSON folding, status, timing and headers. */
export function ResponsePanel(props: { run: Run | null }) {
  return (
    <Show
      when={props.run}
      fallback={
        <div class="flex flex-1 items-center justify-center">
          <EmptyState
            icon="terminal"
            title={t("response.runARequestToSeeIts")}
            description={t("response.theBodyStatusTimingAndCaching")}
            action={
              <span class="flex items-center gap-1 text-xs text-muted">
                <Trans
                  message="response.press"
                  values={{ value: IS_MAC ? "⌘" : t("response.ctrl") }}
                  tags={{
                    kbd: (children) => <Kbd>{children}</Kbd>,
                    kbd2: (children) => <Kbd>{children}</Kbd>,
                  }}
                />
              </span>
            }
          />
        </div>
      }
    >
      {(run) => (
        // Keyed by the run, so each press sends once and times itself.
        <For each={[run()]}>
          {(current) => (
            <Loading fallback={<Running />}>
              {current.transport === "session" ? (
                current.mutation ? (
                  <SessionMutation run={current} />
                ) : (
                  <SessionQuery run={current} />
                )
              ) : current.transport === "http" ? (
                <HttpResult run={current} />
              ) : (
                <div class="flex flex-1 items-center justify-center">
                  <EmptyState icon="key" title={current.title} description={current.message} />
                </div>
              )}
            </Loading>
          )}
        </For>
      )}
    </Show>
  );
}

function Running() {
  return (
    <div class="flex flex-1 items-center justify-center">
      <span class="flex items-center gap-1.5 text-xs text-muted" role="status">
        <SpinnerIcon class="size-3.5 text-brand" />
        {t("response.running")}
      </span>
    </div>
  );
}

type SessionRun = Extract<Run, { transport: "session" }>;

const sessionArgs = (run: SessionRun) => ({
  environmentId: run.environmentId,
  query: run.query,
  ...(run.variables.trim() ? { variables: run.variables } : {}),
  ...(run.operationName ? { operationName: run.operationName } : {}),
});

/** How many errors a GraphQL response body reports. */
function errorCount(body: string): number {
  try {
    const parsed: unknown = JSON.parse(body);
    return typeof parsed === "object" &&
      parsed !== null &&
      "errors" in parsed &&
      Array.isArray(parsed.errors)
      ? parsed.errors.length
      : 0;
  } catch {
    return 0;
  }
}

/** A query as the signed-in member: a live Convex subscription. */
function SessionQuery(props: { run: SessionRun }) {
  const result = useQuery(() =>
    convexQuery(api.graphql.studio, {
      ...sessionArgs(props.run),
      ...(props.run.locales.length > 0 ? { locales: props.run.locales.join(",") } : {}),
      ...(props.run.stega ? { stega: true } : {}),
    }),
  );
  // The time to the first answer; live updates after it don't change it.
  const [ms, setMs] = createSignal<number>();
  createEffect(
    () => result.data,
    () => {
      if (ms() === undefined) setMs(Math.round(performance.now() - props.run.startedAt));
    },
  );
  return (
    <ResponseView
      body={result.data}
      ms={ms()}
      errors={errorCount(result.data)}
      note={t("response.liveUpdatesWhenTheContentIt")}
      live
    />
  );
}

/** A mutation as the signed-in member, with their permissions; it runs once. */
function SessionMutation(props: { run: SessionRun }) {
  const mutate = useConvexMutation(api.graphql.studioMutate);
  const [answer, setAnswer] = createSignal<{ body: string; ms: number } | null>(null);
  onSettled(() => {
    const settle = (body: string) =>
      setAnswer({ body, ms: Math.round(performance.now() - props.run.startedAt) });
    void mutate(sessionArgs(props.run)).then(settle, (error) =>
      settle(JSON.stringify({ errors: [{ message: toAppError(error).message }] })),
    );
  });
  return (
    <Show when={answer()} fallback={<Running />}>
      {(result) => (
        <ResponseView
          body={result().body}
          ms={result().ms}
          errors={errorCount(result().body)}
          note={t("response.mutationsRunOnceAsYouWith")}
        />
      )}
    </Show>
  );
}

/** A request over HTTP, as a token or without one. */
function HttpResult(props: { run: Extract<Run, { transport: "http" }> }) {
  const [outcome, setOutcome] = createSignal<{ answer?: HttpAnswer; failure?: string } | null>(
    null,
  );
  onSettled(() => {
    send(props.run.request).then(
      (answer) => setOutcome({ answer }),
      () =>
        setOutcome({
          failure: t("response.theRequestDidntReachTheApi"),
        }),
    );
  });
  return (
    <Show when={outcome()} fallback={<Running />}>
      {(result) => (
        <Show
          when={result().answer}
          fallback={
            <div class="flex flex-1 items-center justify-center">
              <EmptyState
                icon="zap"
                title={t("response.noResponse")}
                description={result().failure}
              />
            </div>
          }
        >
          {(response) => (
            <ResponseView
              body={response().body}
              ms={response().ms}
              bytes={response().bytes}
              status={response().status}
              method={props.run.request.method}
              headers={response().headers}
              errors={
                props.run.graphql ? errorCount(response().body) : response().status >= 400 ? 1 : 0
              }
              note={cacheSummary(response().headers)}
            />
          )}
        </Show>
      )}
    </Show>
  );
}

/** Response headers worth a second look: caching and rate limits (docs/CACHING.md). */
const NOTABLE_HEADERS = [
  "cache-control",
  "etag",
  "surrogate-key",
  "cache-tag",
  "tessera-edge-cache",
  "x-tessera-cache",
  "age",
  "vary",
  "retry-after",
];

function ResponseView(props: {
  body: string;
  note: string;
  errors: number;
  ms: number | undefined;
  bytes?: number;
  status?: number;
  method?: string;
  headers?: Pair[];
  live?: boolean;
}) {
  const [tab, setTab] = createSignal<"body" | "headers">("body");
  const [view, setView] = createSignal<EditorView>();
  const pretty = createMemo(() => {
    try {
      return JSON.stringify(JSON.parse(props.body), null, 2);
    } catch {
      return props.body;
    }
  });
  const headers = createMemo(() =>
    [...(props.headers ?? [])].sort(
      (a, b) =>
        Number(NOTABLE_HEADERS.includes(b.name.toLowerCase())) -
          Number(NOTABLE_HEADERS.includes(a.name.toLowerCase())) || a.name.localeCompare(b.name),
    ),
  );
  return (
    <>
      <div class="flex h-9 shrink-0 items-center gap-2 border-b border-line bg-canvas/50 px-2">
        <Show when={props.headers}>
          <SegmentedControl<"body" | "headers">
            aria-label={t("response.responsePart")}
            value={tab()}
            onValueChange={(next) => next && setTab(next)}
            data-size="sm"
            class="shrink-0"
          >
            <SegmentedControlIndicator />
            <SegmentedControlItem value="body">{t("common.body")}</SegmentedControlItem>
            <SegmentedControlItem value="headers">{t("common.headers")}</SegmentedControlItem>
          </SegmentedControl>
        </Show>
        <span
          class="hidden min-w-0 flex-1 truncate px-1 text-xs text-muted 2xl:inline"
          title={props.note}
        >
          {props.note}
        </span>
        <div class="ms-auto flex shrink-0 items-center gap-2">
          <Show when={props.ms !== undefined}>
            <span class="hidden text-xs whitespace-nowrap text-muted tabular-nums 2xl:inline">
              {t("response.ms", { ms: props.ms })}
            </span>
          </Show>
          <Show when={props.bytes !== undefined}>
            <span class="hidden text-xs whitespace-nowrap text-muted tabular-nums 2xl:inline">
              {props.bytes} B
            </span>
          </Show>
          <Show when={props.status !== undefined}>
            <Badge tone={(props.status ?? 0) >= 400 ? "danger" : "success"}>
              {props.method} {props.status}
            </Badge>
          </Show>
          <Show
            when={props.errors === 0}
            fallback={<Badge tone="danger">{t("response.errors", { count: props.errors })}</Badge>}
          >
            <Show when={props.live || props.status === undefined}>
              <Badge tone="success">
                <Show when={props.live} fallback="OK">
                  <span class="relative flex size-1.5">
                    <span class="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500 opacity-60" />
                    <span class="relative inline-flex size-1.5 rounded-full bg-emerald-500" />
                  </span>
                  {t("response.live")}
                </Show>
              </Badge>
            </Show>
          </Show>
          <div class={tab() === "body" ? "flex items-center" : "hidden"}>
            <IconButton
              icon="chevronsUpDown"
              label={t("response.collapseAll")}
              variant="ghost"
              size="sm"
              onClick={() => {
                const editor = view();
                if (editor) foldAll(editor);
              }}
            />
            <IconButton
              icon="list"
              label={t("response.expandAll")}
              variant="ghost"
              size="sm"
              onClick={() => {
                const editor = view();
                if (editor) unfoldAll(editor);
              }}
            />
            <IconButton
              icon="copy"
              label={t("response.copyTheResponse")}
              variant="ghost"
              size="sm"
              onClick={() => {
                void navigator.clipboard.writeText(pretty());
                toast(t("response.responseCopied"));
              }}
            />
          </div>
        </div>
      </div>
      <div class={tab() === "body" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
        <CodeEditor
          label={t("common.response")}
          class="min-h-0 flex-1"
          readOnly
          value={pretty()}
          extensions={[json(), EditorView.lineWrapping]}
          onView={setView}
        />
      </div>
      <Show when={tab() === "headers"}>
        <div class="min-h-0 flex-1 overflow-y-auto p-3">
          <p class="m-0 mb-3 flex items-center gap-1.5 text-xs font-medium">
            <Icon name="database" class="size-3.5 shrink-0 text-muted" />
            {props.note}
          </p>
          <dl
            aria-label={t("response.responseHeaders")}
            class="m-0 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-2 text-xs"
          >
            <For each={headers()}>
              {(header) => (
                <>
                  <dt
                    class={`font-mono break-all ${NOTABLE_HEADERS.includes(header.name.toLowerCase()) ? "font-semibold text-ink" : "text-muted"}`}
                  >
                    {header.name}
                  </dt>
                  <dd class="m-0 min-w-0">
                    <Show
                      when={header.name.toLowerCase() === "surrogate-key" && header.value}
                      fallback={<span class="font-mono break-all">{header.value}</span>}
                    >
                      <ul
                        aria-label={t("response.surrogateKeys")}
                        class="m-0 flex list-none flex-wrap gap-1 p-0"
                      >
                        <For each={header.value.split(" ")}>
                          {(key) => (
                            <li class="rounded-md bg-canvas px-1.5 py-0.5 font-mono break-all ring-1 ring-line ring-inset">
                              {key}
                            </li>
                          )}
                        </For>
                      </ul>
                    </Show>
                  </dd>
                </>
              )}
            </For>
          </dl>
          <p class="m-0 mt-4 text-xs text-muted">
            {t("response.browsersShowScriptsOnlyTheHeaders")}
          </p>
        </div>
      </Show>
    </>
  );
}
