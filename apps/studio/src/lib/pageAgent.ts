import { type AgentAction, agentTools, createAgent } from "@ui-sdk/solid/agent";

/**
 * The Studio's agent bridge (ui-sdk): what the Copilot uses to read and work the open page.
 * Pressing a button, or touching anything marked `data-agent-confirm`, waits for the person.
 */

/** Asks the person; resolves with their answer. The Copilot panel provides it while open. */
type Ask = (question: string, signal: AbortSignal) => Promise<boolean>;
let ask: Ask | null = null;

export function setPageAgentAsk(next: Ask | null) {
  ask = next;
}

/** What to ask the person before `step` runs, or null when it may just run. */
function questionFor(step: AgentAction): string | null {
  if (step.confirm) return step.confirm;
  if (step.action === "press") {
    const name = step.label ?? (typeof step.args[0] === "string" ? step.args[0] : "this button");
    return `The Copilot wants to press “${name}”.`;
  }
  return null;
}

/** The bridge's three tools, as the Copilot calls them; inputs come from the model as-is. */
interface PageBridge {
  snapshot(): unknown;
  act(input: never): Promise<unknown>;
  query(input: never): Promise<unknown>;
}

let bridge: PageBridge | undefined;

function createBridge(): PageBridge {
  return createAgent({
    allow: (step, { signal }) => {
      const question = questionFor(step);
      if (!question) return true;
      return ask ? ask(question, signal) : false;
    },
  });
}

/** The tools the Copilot may call on the page: their names, descriptions and input schemas. */
export const PAGE_TOOLS = agentTools.map(({ name, description, inputSchema }) => ({
  name,
  description,
  inputSchema,
}));

/**
 * Runs one of the page tools. Created on first use, in the browser: the bridge finds the
 * components already on the page and hears new ones.
 */
export async function runPageTool(name: string, input: unknown): Promise<unknown> {
  bridge ??= createBridge();
  switch (name) {
    case "snapshot":
      return bridge.snapshot();
    // The model's input is checked by the bridge, which reports a bad step in its result.
    case "act":
      return await bridge.act(input as never);
    case "query":
      return await bridge.query(input as never);
    default:
      return { error: `No page tool "${name}"` };
  }
}
