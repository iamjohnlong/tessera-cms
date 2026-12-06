import { Portal } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { Button } from "@tessera/ui";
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
  createSignal,
  For,
  Loading,
  Match,
  onCleanup,
  onSettled,
  Show,
  Switch,
} from "solid-js";
import { Spinner } from "~/components/Spinner";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { PAGE_TOOLS, runPageTool, setPageAgentAsk } from "~/lib/pageAgent";
import { useWorkspace } from "~/lib/workspace";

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
        variant="outline"
        aria-pressed={open() ? "true" : "false"}
        onClick={() => setOpen(!open())}
      >
        ✦ Copilot
      </Button>
      {/* The header is a containing block for fixed elements (backdrop blur), so this leaves it. */}
      <Show when={open()}>
        <Portal>
          <aside
            data-agent-hidden
            class="fixed top-14 right-0 bottom-0 z-30 flex w-[26rem] max-w-full flex-col border-l border-line bg-white shadow-xl dark:bg-slate-950"
            aria-label="Copilot"
          >
            <Loading fallback={<Spinner />}>
              <CopilotChat onClose={() => setOpen(false)} />
            </Loading>
          </aside>
        </Portal>
      </Show>
    </>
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
    } catch (error) {
      toast("Couldn't send it", { description: toAppError(error).message });
    }
  };

  return (
    <>
      <header class="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 class="text-sm font-semibold">Copilot</h2>
        <div class="flex gap-2">
          <Button
            variant="outline"
            disabled={busy()}
            onClick={() => void reset({ environmentId: environmentId() })}
          >
            New chat
          </Button>
          <Button variant="outline" aria-label="Close the Copilot" onClick={props.onClose}>
            ✕
          </Button>
        </div>
      </header>
      <div
        ref={(el) => {
          list = el;
        }}
        class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4"
      >
        <Show
          when={state.data}
          fallback={
            <div class="flex flex-col gap-2 text-sm text-muted">
              <p>Ask me to design or change the schema, or to work on the page you have open.</p>
              <p>“Add an Event model with a title, a date and a venue.”</p>
              <p>“Here's a JSON sample of our products; model it.”</p>
              <p>“Fill in this entry's excerpt from its body.”</p>
            </div>
          }
        >
          {(current) => (
            <>
              <For each={current().messages} keyed={(message) => message.id}>
                {(message) => (
                  <div
                    class={`flex flex-col gap-1.5 ${message().role === "user" ? "items-end" : "items-start"}`}
                  >
                    <For each={message().parts}>
                      {(part) => <PartView part={part} user={message().role === "user"} />}
                    </For>
                  </div>
                )}
              </For>
              <Switch>
                <Match when={current().status === "thinking"}>
                  <p class="text-xs text-muted" role="status">
                    Thinking…
                  </p>
                </Match>
                <Match when={current().status === "waitingForPage"}>
                  <p class="text-xs text-muted" role="status">
                    Working on the page…
                  </p>
                </Match>
              </Switch>
              <Show when={current().error}>
                {(error) => (
                  <p
                    role="alert"
                    class="rounded-md bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-200"
                  >
                    {error()}
                  </p>
                )}
              </Show>
            </>
          )}
        </Show>
      </div>
      <div class="flex flex-col gap-2 border-t border-line p-3">
        <textarea
          class="min-h-20 w-full rounded-md border border-line bg-transparent p-2 text-sm"
          placeholder="Ask the Copilot…"
          aria-label="Message to the Copilot"
          value={text()}
          onInput={(event) => setText(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void submit();
          }}
        />
        <div class="flex items-center justify-between">
          <span class="text-xs text-muted">Schema changes wait for your review · ⌘↵ sends</span>
          <Button variant="solid" disabled={busy() || !text().trim()} onClick={() => void submit()}>
            Send
          </Button>
        </div>
      </div>
      <AlertDialog controller={confirm.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<{ question: string }> data-agent-hidden>
          {(dialog) => (
            <div class="flex flex-col gap-4">
              <AlertDialogTitle class="text-lg font-semibold">Allow this?</AlertDialogTitle>
              <AlertDialogDescription class="text-sm text-muted">
                {dialog.payload?.question}
              </AlertDialogDescription>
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

const TOOL_LABELS: Record<string, string> = {
  getSchema: "Read the schema",
  snapshot: "Looked at the page",
  query: "Searched the page",
  act: "Worked on the page",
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
            class={`max-w-[90%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${
              props.user ? "bg-brand text-white" : "bg-slate-100 dark:bg-slate-800"
            }`}
          >
            {text()}
          </p>
        )}
      </Match>
      <Match when={toolOf(props.part, "proposeChangeset")}>
        {(part) => <Proposal part={part()} />}
      </Match>
      <Match when={toolOf(props.part)}>
        {(part) => (
          <span class="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-muted dark:bg-slate-800">
            {TOOL_LABELS[part().name] ?? part().name}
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
    <div class="max-w-[90%] rounded-lg border border-amber-300 bg-amber-50/60 px-3 py-2 text-xs dark:border-amber-800 dark:bg-amber-950/30">
      <Show
        when={changes()}
        fallback={
          <span>
            {output().error ? `Couldn't propose: ${String(output().error)}` : "Proposing a change…"}
          </span>
        }
      >
        {(list) => (
          <>
            <p class="font-medium">Proposed “{title()}”</p>
            <ul class="font-mono">
              <For each={list()}>{(change) => <li>{change}</li>}</For>
            </ul>
            <Link
              to="/projects/$slug/schema"
              params={{ slug: workspace().project.slug }}
              search={{ env: workspace().environment.apiId }}
              class="text-brand underline"
            >
              Review it under Schema
            </Link>
          </>
        )}
      </Show>
    </div>
  );
}
