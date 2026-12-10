import { Portal } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { Button, Icon, IconButton, type IconName, Kbd } from "@tessera/ui";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm,
} from "@ui-sdk/solid/alert-dialog";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Loading,
  Match,
  onCleanup,
  onSettled,
  Show,
  Switch,
} from "solid-js";
import { Spinner, SpinnerIcon } from "~/components/Spinner";
import { AiLimitNotice } from "~/components/usage/AiLimitNotice";
import { api } from "~/lib/convex";
import { type AppError, toAppError } from "~/lib/errors";
import { PAGE_TOOLS, runPageTool, setPageAgentAsk } from "~/lib/pageAgent";
import { useWorkspace } from "~/lib/workspace";
import { SampleEntries } from "./SampleEntries";

type CopilotState = NonNullable<FunctionReturnType<typeof api.copilot.state>>;
type Part = CopilotState["messages"][number]["parts"][number];
type ToolPart = Extract<Part, { kind: "tool" }>;

const PAGE_TOOL_NAMES: Partial<Record<string, true>> = Object.fromEntries(
  PAGE_TOOLS.map((tool) => [tool.name, true]),
);

/** The Copilot: a side panel, kept from the page agent's view, next to whatever page is open. */
export function CopilotButton() {
  const [open, setOpen] = createSignal(false);
  return (
    <>
      <Button
        variant="ghost"
        class="h-8 w-8 gap-1.5 px-0 text-[0.8125rem] aria-pressed:bg-brand-soft aria-pressed:text-brand @2xl/header:w-auto @2xl/header:px-2.5"
        aria-pressed={open() ? "true" : "false"}
        onClick={() => setOpen(!open())}
      >
        <Icon name="sparkles" class="size-4 text-brand" />
        <span class="sr-only @2xl/header:not-sr-only">Copilot</span>
      </Button>
      {/* The header is a containing block for fixed elements (backdrop blur), so this leaves it. */}
      <Show when={open()}>
        <Portal>
          <aside
            data-agent-hidden
            class="fixed top-16 right-2 bottom-2 z-30 flex w-[26rem] max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl ring-1 ring-black/[0.03] dark:border-zinc-800 dark:ring-white/[0.03]"
            aria-label="Copilot"
          >
            <Loading fallback={<Spinner label="Opening the Copilot…" />}>
              <CopilotChat onClose={() => setOpen(false)} />
            </Loading>
          </aside>
        </Portal>
      </Show>
    </>
  );
}

const EXAMPLES: { icon: IconName; prompt: string }[] = [
  { icon: "database", prompt: "Add an Event model with a title, a date and a venue." },
  { icon: "braces", prompt: "Here's a JSON sample of our products; model it." },
  { icon: "pencil", prompt: "Fill in this entry's excerpt from its body." },
];

/** The Copilot's mark: a sparkle on the brand gradient. */
function CopilotMark(props: { size: "sm" | "md" | "lg" }) {
  return (
    <span
      aria-hidden="true"
      class={`flex shrink-0 items-center justify-center bg-linear-to-br from-indigo-500 to-violet-600 text-white shadow-sm ring-1 ring-white/20 ring-inset ${
        props.size === "lg"
          ? "size-11 rounded-xl"
          : props.size === "md"
            ? "size-7 rounded-lg"
            : "size-6 rounded-md"
      }`}
    >
      <Icon name="sparkles" class={props.size === "lg" ? "size-5" : "size-3.5"} />
    </span>
  );
}

function CopilotChat(props: { onClose: () => void }) {
  const workspace = useWorkspace();
  const environmentId = () => workspace().environment._id;
  const state = useQuery(() => convexQuery(api.copilot.state, { environmentId: environmentId() }));
  const send = useConvexMutation(api.copilot.send);
  const reset = useConvexMutation(api.copilot.reset);
  const pageResults = useConvexMutation(api.copilot.pageResults);
  const confirm = createConfirm<{ question: string }>();
  const [text, setText] = createSignal("");
  // AI budgets (components/usage): a refused message says why above the composer.
  const [limited, setLimited] = createSignal<AppError | null>(null);
  let list: HTMLDivElement | undefined;

  // The page agent asks here before it presses a button or touches something marked for people.
  onSettled(() => setPageAgentAsk((question) => confirm({ question })));
  onCleanup(() => setPageAgentAsk(null));

  // When the Copilot calls page tools, run them here and send the results back, once each.
  const handled = new Set<string>();
  createEffect(
    () => {
      const current = state.data;
      if (current?.status !== "waitingForPage") return [];
      const last = current.messages.at(-1);
      return (last?.parts ?? []).filter(
        (part): part is ToolPart =>
          part.kind === "tool" &&
          part.state === "input-available" &&
          PAGE_TOOL_NAMES[part.name] === true &&
          !handled.has(part.toolCallId),
      );
    },
    (calls) => {
      if (calls.length === 0) return;
      for (const call of calls) handled.add(call.toolCallId);
      void (async () => {
        const results = [];
        for (const call of calls) {
          let output: unknown;
          try {
            output = await runPageTool(call.name, call.input);
          } catch (error) {
            output = { error: toAppError(error).message };
          }
          // Page state is plain data; anything else doesn't travel.
          results.push({
            toolCallId: call.toolCallId,
            tool: call.name,
            output: JSON.parse(JSON.stringify(output ?? null)),
          });
        }
        await pageResults({ environmentId: environmentId(), results });
      })().catch((error) =>
        toast("The Copilot couldn't use the page", { description: toAppError(error).message }),
      );
    },
  );

  // Follow the conversation to its newest message.
  createEffect(
    () => state.data?.messages.length,
    () => {
      list?.scrollTo({ top: list.scrollHeight });
    },
  );

  const busy = () => state.data !== null && state.data?.status !== "idle";
  const submit = async () => {
    const prompt = text().trim();
    if (!prompt || busy()) return;
    try {
      await send({ environmentId: environmentId(), prompt, pageTools: PAGE_TOOLS });
      setText("");
      setLimited(null);
    } catch (error) {
      const failure = toAppError(error);
      if (failure.code === "BUDGET_EXCEEDED" || failure.code === "RATE_LIMITED") {
        setLimited(failure);
      } else toast("Couldn't send it", { description: failure.message });
    }
  };

  // Consecutive messages from one side read as one turn, under one avatar.
  const turns = createMemo(() => {
    const result: { id: string; user: boolean; parts: Part[] }[] = [];
    for (const message of state.data?.messages ?? []) {
      const user = message.role === "user";
      const last = result.at(-1);
      if (last && last.user === user) last.parts.push(...message.parts);
      else result.push({ id: message.id, user, parts: [...message.parts] });
    }
    return result;
  });

  let input: HTMLTextAreaElement | undefined;
  // The composer grows with its text, up to a few lines, and shrinks back once sent.
  createEffect(text, () => {
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
  });

  return (
    <>
      <header class="flex h-14 shrink-0 items-center gap-2.5 border-b border-line pr-2 pl-4">
        <CopilotMark size="md" />
        <div class="flex min-w-0 flex-1 flex-col leading-tight">
          <h2 class="text-sm font-semibold">Copilot</h2>
          <p class="truncate text-xs text-muted">Schema and page assistant</p>
        </div>
        <IconButton
          icon="pencil"
          label="New chat"
          variant="ghost"
          size="sm"
          disabled={busy() || !state.data}
          onClick={() => void reset({ environmentId: environmentId() })}
        />
        <IconButton
          icon="x"
          label="Close the Copilot"
          variant="ghost"
          size="sm"
          onClick={props.onClose}
        />
      </header>
      <div
        ref={(el) => {
          list = el;
        }}
        class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-5"
      >
        <Show
          when={state.data}
          fallback={
            <div class="my-auto flex flex-col items-center gap-5 px-2 text-center">
              <CopilotMark size="lg" />
              <div class="flex flex-col gap-1">
                <p class="text-[15px] font-semibold">How can I help?</p>
                <p class="text-[0.8125rem] text-pretty text-muted">
                  Ask me to design or change the schema, or to work on the page you have open.
                </p>
              </div>
              <ul class="flex w-full flex-col gap-2" aria-label="Example prompts">
                <For each={EXAMPLES}>
                  {(example) => (
                    <li>
                      <button
                        type="button"
                        class="flex w-full items-center gap-2.5 rounded-lg border border-line bg-surface px-3 py-2.5 text-left text-[0.8125rem] shadow-xs transition-colors hover:border-zinc-300 hover:bg-canvas dark:hover:border-zinc-700"
                        onClick={() => {
                          setText(example.prompt);
                          input?.focus();
                        }}
                      >
                        <Icon name={example.icon} class="size-4 shrink-0 text-brand" />
                        <span class="flex-1">{example.prompt}</span>
                        <Icon name="arrowRight" class="size-3.5 shrink-0 text-muted" />
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </div>
          }
        >
          {(current) => (
            <>
              <For each={turns()} keyed={(turn) => turn.id}>
                {(turn) => (
                  <Show
                    when={!turn().user}
                    fallback={
                      <div class="flex flex-col items-end gap-1.5 pl-10">
                        <For each={turn().parts}>{(part) => <PartView part={part} user />}</For>
                      </div>
                    }
                  >
                    <div class="flex gap-2.5">
                      <CopilotMark size="sm" />
                      <div class="flex min-w-0 flex-1 flex-col items-start gap-2 pt-0.5">
                        <For each={turn().parts}>
                          {(part) => <PartView part={part} user={false} />}
                        </For>
                      </div>
                    </div>
                  </Show>
                )}
              </For>
              <Switch>
                <Match when={current().status === "thinking"}>
                  <p class="flex items-center gap-2.5 pl-0.5 text-xs text-muted" role="status">
                    <span class="flex items-center gap-1" aria-hidden="true">
                      <span class="size-1.5 animate-bounce rounded-full bg-brand [animation-delay:-0.3s]" />
                      <span class="size-1.5 animate-bounce rounded-full bg-brand [animation-delay:-0.15s]" />
                      <span class="size-1.5 animate-bounce rounded-full bg-brand" />
                    </span>
                    Thinking…
                  </p>
                </Match>
                <Match when={current().status === "waitingForPage"}>
                  <p class="flex items-center gap-2 pl-0.5 text-xs text-muted" role="status">
                    <SpinnerIcon class="size-3.5 text-brand" />
                    Working on the page…
                  </p>
                </Match>
              </Switch>
              <Show when={current().error}>
                {(error) => (
                  <p
                    role="alert"
                    class="flex gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200"
                  >
                    <Icon name="zap" class="mt-px size-3.5 shrink-0" />
                    {error()}
                  </p>
                )}
              </Show>
            </>
          )}
        </Show>
      </div>
      <div class="shrink-0 border-t border-line p-3">
        <Show when={limited()}>
          {(failure) => <AiLimitNotice error={failure()} class="mb-2.5" />}
        </Show>
        <div class="flex items-end gap-2 rounded-xl border border-line bg-surface p-1.5 pl-3 shadow-xs transition-[border-color,box-shadow] focus-within:border-brand focus-within:ring-3 focus-within:ring-brand/15">
          <textarea
            ref={(el) => {
              input = el;
            }}
            rows={1}
            class="max-h-40 min-h-7 flex-1 resize-none bg-transparent py-1 text-sm leading-5 outline-none placeholder:text-muted"
            placeholder="Ask the Copilot…"
            aria-label="Message to the Copilot"
            value={text()}
            onInput={(event) => setText(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void submit();
            }}
          />
          <IconButton
            icon="arrowUp"
            label="Send"
            variant="solid"
            size="sm"
            class="rounded-lg"
            disabled={busy() || !text().trim()}
            onClick={() => void submit()}
          />
        </div>
        <p class="mt-2 flex items-center justify-between px-1 text-[11px] text-muted">
          <span>Schema changes wait for your review</span>
          <span class="flex items-center gap-1">
            <Kbd>⌘</Kbd>
            <Kbd>↵</Kbd>
            to send
          </span>
        </p>
      </div>
      <AlertDialog controller={confirm.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<{ question: string }>
          data-agent-hidden
          class="w-[min(26rem,calc(100%-2rem))]"
        >
          {(dialog) => (
            <div class="flex flex-col gap-5">
              <div class="flex gap-3.5">
                <CopilotMark size="md" />
                <div class="flex flex-col gap-1">
                  <AlertDialogTitle class="text-[15px] font-semibold">Allow this?</AlertDialogTitle>
                  <AlertDialogDescription class="text-[0.8125rem] text-muted">
                    {dialog.payload?.question}
                  </AlertDialogDescription>
                </div>
              </div>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>Don't allow</AlertDialogClose>
                <AlertDialogClose data-variant="solid" value="confirm">
                  Allow
                </AlertDialogClose>
              </div>
            </div>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

const TOOLS: Record<string, { label: string; icon: IconName }> = {
  getSchema: { label: "Read the schema", icon: "database" },
  snapshot: { label: "Looked at the page", icon: "eye" },
  query: { label: "Searched the page", icon: "search" },
  act: { label: "Worked on the page", icon: "zap" },
  // AI-01 (convex/copilot.ts).
  inferSchemaFromSample: { label: "Read the sample", icon: "braces" },
  explainChangeset: { label: "Read the proposed changes", icon: "gitBranch" },
};

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value)) : {};

const textOf = (part: Part) => (part.kind === "text" && part.text ? part.text : null);
const toolOf = (part: Part, name?: string): ToolPart | null =>
  part.kind === "tool" && (name === undefined || part.name === name) ? part : null;

function PartView(props: { part: Part; user: boolean }) {
  return (
    <Switch>
      <Match when={textOf(props.part)}>
        {(text) => (
          <p
            class={`text-sm leading-relaxed break-words whitespace-pre-wrap ${
              props.user
                ? "max-w-full rounded-2xl rounded-br-md bg-brand-soft px-3.5 py-2 text-ink"
                : "max-w-full text-ink"
            }`}
          >
            {text()}
          </p>
        )}
      </Match>
      <Match when={toolOf(props.part, "proposeChangeset")}>
        {(part) => <Proposal part={part()} />}
      </Match>
      <Match
        when={(() => {
          const part = toolOf(props.part, "generateSampleEntries");
          return part?.state === "output-available" && Array.isArray(record(part.output).created)
            ? part
            : null;
        })()}
      >
        {(part) => (
          <SampleEntries
            model={String(record(part().input).model ?? "")}
            output={record(part().output)}
          />
        )}
      </Match>
      <Match when={toolOf(props.part)}>
        {(part) => (
          <span class="flex items-center gap-2 text-xs text-muted">
            <span class="flex size-5 items-center justify-center rounded-full border border-line bg-canvas">
              <Show
                when={part().state.startsWith("output")}
                fallback={<SpinnerIcon class="size-3 text-brand" />}
              >
                <Icon name={TOOLS[part().name]?.icon ?? "zap"} class="size-3" />
              </Show>
            </span>
            {TOOLS[part().name]?.label ?? part().name}
            <Show when={part().state === "output-available"}>
              <Icon name="check" class="size-3 text-emerald-600 dark:text-emerald-400" />
            </Show>
          </span>
        )}
      </Match>
    </Switch>
  );
}

/** A schema change the Copilot proposed: what it changes, and where to review it. */
function Proposal(props: { part: ToolPart }) {
  const workspace = useWorkspace();
  const output = () => record(props.part.output);
  const title = () => String(record(props.part.input).title ?? "");
  const changes = () => {
    const value = output().changes;
    return Array.isArray(value) ? value.filter((change) => typeof change === "string") : null;
  };
  return (
    <Show
      when={changes()}
      fallback={
        <Show
          when={output().error}
          fallback={
            <span class="flex items-center gap-2 text-xs text-muted">
              <span class="flex size-5 items-center justify-center rounded-full border border-line bg-canvas">
                <SpinnerIcon class="size-3 text-brand" />
              </span>
              Proposing a change…
            </span>
          }
        >
          {(error) => (
            <p class="flex w-full gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
              <Icon name="zap" class="mt-px size-3.5 shrink-0" />
              Couldn't propose: {String(error())}
            </p>
          )}
        </Show>
      }
    >
      {(list) => (
        <div class="flex w-full flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-xs">
          <div class="flex items-start gap-2.5 border-b border-line bg-canvas/60 px-3 py-2.5">
            <span class="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
              <Icon name="gitBranch" class="size-3.5" />
            </span>
            <div class="flex min-w-0 flex-1 flex-col">
              <p class="text-[0.8125rem] font-medium">Proposed “{title()}”</p>
              <p class="text-xs text-muted">
                Draft changeset · {list().length} {list().length === 1 ? "change" : "changes"}
              </p>
            </div>
          </div>
          <ul class="flex flex-col gap-1 px-3 py-2.5 font-mono text-[11px] leading-relaxed">
            <For each={list()}>
              {(change) => (
                <li class={`break-words ${CHANGE_TONES[change.charAt(0)] ?? "text-ink"}`}>
                  {change}
                </li>
              )}
            </For>
          </ul>
          <Link
            to="/projects/$slug/schema"
            params={{ slug: workspace().project.slug }}
            search={{ env: workspace().environment.apiId }}
            class="flex items-center justify-between border-t border-line px-3 py-2 text-xs font-medium text-brand transition-colors hover:bg-canvas"
          >
            Review it under Schema
            <Icon name="arrowRight" class="size-3.5" />
          </Link>
        </div>
      )}
    </Show>
  );
}

/** Proposal lines start with + (added), - (removed) or ~ (changed). */
const CHANGE_TONES: Record<string, string> = {
  "+": "text-emerald-700 dark:text-emerald-300",
  "-": "text-red-700 dark:text-red-300",
  "~": "text-amber-700 dark:text-amber-300",
};
