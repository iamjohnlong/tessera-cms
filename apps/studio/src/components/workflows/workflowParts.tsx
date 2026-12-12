import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera-cms/convex-solid";
import { Icon, type IconName } from "@tessera-cms/ui";
import type { FunctionReturnType } from "convex/server";
import { type Accessor, Show } from "solid-js";
import { api } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";

/**
 * Review workflows in the Studio (WF-01): the environment's workflows and how a step looks. The
 * backend enforces workflows (lib/workflows.ts); the Studio shows them.
 */

export type Workflow = FunctionReturnType<typeof api.workflows.list>[number];
export type WorkflowStep = Workflow["steps"][number];

/** The environment's workflows; undefined until they've loaded. */
export function useWorkflows(): Accessor<Workflow[] | undefined> {
  const workspace = useWorkspace();
  const workflows = useQuery(() =>
    convexQuery(api.workflows.list, { environmentId: workspace().environment._id }),
  );
  return () => (workflows.isSuccess ? workflows.data : undefined);
}

/** The workflow `modelId` follows, if any (undefined while loading, too). */
export function useModelWorkflow(modelId: Accessor<string>): Accessor<Workflow | undefined> {
  const workflows = useWorkflows();
  return () => workflows()?.find((workflow) => workflow.modelIds.includes(modelId()));
}

/** A step's name on a pill tinted with its color; `icon` (in the step's color) replaces the dot. */
export function StepPill(props: { name: string; color: string; icon?: IconName; class?: string }) {
  return (
    <span
      class={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap text-ink ${props.class ?? ""}`}
      style={{
        "background-color": `color-mix(in srgb, ${props.color} 13%, transparent)`,
        "border-color": `color-mix(in srgb, ${props.color} 38%, transparent)`,
      }}
    >
      <Show
        when={props.icon}
        fallback={
          <span
            aria-hidden="true"
            class="size-1.5 shrink-0 rounded-full"
            style={{ "background-color": props.color }}
          />
        }
      >
        {(icon) => (
          <span class="flex" style={{ color: props.color }}>
            <Icon name={icon()} class="size-3" />
          </span>
        )}
      </Show>
      {props.name}
    </span>
  );
}

/** The content table's Step cell: the pill of the step `stepId` names, in any workflow. */
export function StepCell(props: { stepId: string | null | undefined }) {
  const workflows = useWorkflows();
  const step = () =>
    workflows()
      ?.flatMap((workflow) => workflow.steps)
      .find((candidate) => candidate.id === props.stepId);
  return (
    <Show when={step()} fallback={<span class="text-muted/50">—</span>}>
      {(current) => <StepPill name={current().name} color={current().color} />}
    </Show>
  );
}
