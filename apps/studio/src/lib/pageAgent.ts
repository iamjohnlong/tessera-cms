import { type AgentAction, agentTools, createAgent, registerTools } from "@ui-sdk/solid/agent";
import { t } from "~/i18n";

/**
 * The Studio's agent bridge (ui-sdk): what the Copilot uses to read and work the open page, and
 * what browsers with a built-in agent get through WebMCP (AI-10, docs/AI.md). Pressing a button,
 * or touching anything marked `data-agent-confirm`, waits for the person. Fields an agent
 * changes are saved as the agent's, so they can be undone (components/entries/agentEdits.ts).
 */

/** Asks the person; resolves with their answer. The Copilot panel provides it while open. */
type Ask = (question: string, signal: AbortSignal) => Promise<boolean>;
let ask: Ask | null = null;

export function setPageAgentAsk(next: Ask | null) {
  ask = next;
}

/** What to ask the person before `step` runs, or null when it may just run. */
function questionFor(step: AgentAction, who: string): string | null {
  if (step.confirm) return step.confirm;
  if (step.action === "press") {
    const name =
      step.label ?? (typeof step.args[0] === "string" ? step.args[0] : t("pageAgent.thisButton"));
    return t("pageAgent.wantsToPress", { who, name });
  }
  return null;
}

// ui-sdk doesn't name the bridge's type; `registerTools` takes the whole of it.
type Bridge = ReturnType<typeof createAgent>;
let bridge: Bridge | undefined;
/** Calls the Copilot is making through the bridge; others come from the browser's agent. */
let copilotCalls = 0;

/** The bridge, created on first use in the browser: it finds the components already on the page and hears new ones. */
function pageBridge(): Bridge {
  bridge ??= createAgent({
    // The browser agent's steps are decided by `registerWebMcp`'s own `allow`, which runs next.
    allow: (step, { signal }) => {
      if (copilotCalls === 0) return true;
      const question = questionFor(step, t("pageAgent.theCopilot"));
      if (!question) return true;
      return ask ? ask(question, signal) : false;
    },
  });
  return bridge;
}

/** The tools the Copilot may call on the page: their names, descriptions and input schemas. */
export const PAGE_TOOLS = agentTools.map(({ name, description, inputSchema }) => ({
  name,
  description,
  inputSchema,
}));

/** Runs one of the page tools for the Copilot. */
export async function runPageTool(name: string, input: unknown): Promise<unknown> {
  const page = pageBridge();
  copilotCalls += 1;
  try {
    switch (name) {
      case "snapshot":
        return page.snapshot();
      // The model's input is checked by the bridge, which reports a bad step in its result.
      case "act":
        return await page.act(input as never);
      case "query":
        return await page.query(input as never);
      default:
        return { error: t("pageAgent.noPageTool", { name }) };
    }
  } finally {
    copilotCalls -= 1;
  }
}

/**
 * Offers the bridge's tools to the browser's own agent through WebMCP
 * (`document.modelContext.registerTool`, https://webmachinelearning.github.io/webmcp/), where
 * the browser has it; elsewhere it does nothing. The browser's agent isn't ours, so presses and
 * marked controls ask the person, in the Copilot panel when it's open and else in a dialog.
 * Returns a function that unregisters the tools.
 */
export function registerWebMcp(): () => void {
  if (typeof document === "undefined" || !("modelContext" in document)) return () => {};
  return registerTools(pageBridge(), {
    allow: (step, { signal }) => {
      const question = questionFor(step, t("pageAgent.aBrowserAgent"));
      if (!question) return true;
      return ask ? ask(question, signal) : window.confirm(question);
    },
  });
}
