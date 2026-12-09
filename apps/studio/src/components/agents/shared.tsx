import { Badge } from "@tessera/ui";
import type { FunctionReturnType } from "convex/server";
import { createSignal } from "solid-js";
import type { api, Id } from "~/lib/convex";

/** Content agents in the Studio (docs/AGENTS.md): what several components share. */

export type AgentRun = FunctionReturnType<typeof api.agentRuns.list>[number];
export type AgentPresets = FunctionReturnType<typeof api.contentAgents.list>["presets"];
export type AgentPresetKey = AgentPresets[number]["preset"];

/** A request to open the "Run agent" dialog, from the entry editor's ⋯ menu. */
export interface RunAgentRequest {
  modelApiId: string;
  entryIds: Id<"entries">[];
}
export const [runAgentRequest, openRunAgent] = createSignal<RunAgentRequest | null>(null);

const RUN_STATUS = {
  queued: { label: "Queued", tone: "neutral" },
  running: { label: "Running", tone: "info" },
  done: { label: "Done", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
} as const;

export function RunStatusBadge(props: { status: AgentRun["status"] }) {
  return <Badge tone={RUN_STATUS[props.status].tone}>{RUN_STATUS[props.status].label}</Badge>;
}

export const TRIGGER_LABELS: Record<AgentRun["trigger"], string> = {
  manual: "Manual",
  schedule: "Schedule",
  workflow: "Workflow",
};

/** Token counts, compact: 1.2k, 34k. */
export function formatTokens(tokens: number): string {
  if (tokens < 1000) return String(tokens);
  return `${(tokens / 1000).toFixed(tokens < 10_000 ? 1 : 0)}k`;
}
