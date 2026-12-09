import { useQuery } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { Button, Icon, SelectField, Skeleton } from "@tessera/ui";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, Loading, onCleanup, Show } from "solid-js";
import { AiLimitNotice } from "~/components/usage/AiLimitNotice";
import { api, type Id } from "~/lib/convex";
import { type AppError, toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { type AgentPresets, openRunAgent, runAgentRequest } from "./shared";

/** At most this many entries per run (convex/lib/agentRuns.ts). */
const MAX_RUN_ENTRIES = 500;

interface RunAgentProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The model to run on; absent: the person picks one. */
  modelApiId?: string;
  /** Selected entries; the dialog also offers the whole model and its saved views. */
  entryIds: Id<"entries">[];
}

/**
 * "Run agent…": picks an enabled agent and what to run it on (the selection, every entry of
 * the model, or a saved view; at most 500 entries), starts the run and opens it.
 */
export function RunAgentDialog(props: RunAgentProps) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent class="w-full max-w-md gap-0 p-0">
        <header class="flex flex-col gap-1 px-5 pt-5 pb-4">
          <DialogTitle class="text-base font-semibold">Run an AI agent</DialogTitle>
          <DialogDescription class="text-[0.8125rem] text-muted">
            The agent suggests changes; nothing is saved until you approve them in Suggestions.
          </DialogDescription>
        </header>
        <Show when={props.open}>
          <Loading fallback={<Skeleton class="mx-5 mb-5 h-40" />}>
            <RunForm {...props} />
          </Loading>
        </Show>
      </DialogContent>
    </Dialog>
  );
}

function RunForm(props: RunAgentProps) {
  const workspace = useWorkspace();
  const agents = useQuery(() =>
    convexQuery(api.contentAgents.list, { environmentId: workspace().environment._id }),
  );
  return (
    <Show when={agents.data}>{(data) => <RunFormBody {...props} presets={data().presets} />}</Show>
  );
}

function RunFormBody(props: RunAgentProps & { presets: AgentPresets }) {
  const workspace = useWorkspace();
  const navigate = useNavigate();
  const start = useConvexMutation(api.agentRuns.start);
  const models = () => workspace().snapshot.models.filter((model) => model.kind !== "component");
  const [modelApiId, setModelApiId] = createSignal(props.modelApiId ?? models()[0]?.apiId ?? "");
  const model = () => models().find((candidate) => candidate.apiId === modelApiId());
  /** Enabled agents with something to do in the model. */
  const usable = () =>
    props.presets.filter((preset) => {
      const agent = preset.agent;
      const current = model();
      if (!agent?.enabled || !current) return false;
      if (agent.modelIds.length > 0 && !agent.modelIds.includes(current.id)) return false;
      const chosen = agent.fields.some((ref) => ref.modelId === current.id);
      const fields = preset.models.find((candidate) => candidate.modelId === current.id);
      return chosen || (fields?.detected.length ?? 0) > 0;
    });
  const [preset, setPreset] = createSignal<string | null>(null);
  const chosen = () =>
    usable().find((candidate) => candidate.preset === preset()) ?? usable()[0] ?? null;
  const views = useQuery(() =>
    convexQuery(api.views.list, {
      environmentId: workspace().environment._id,
      modelApiId: modelApiId(),
    }),
  );
  const [scope, setScope] = createSignal(props.entryIds.length > 0 ? "selected" : "model");
  const [error, setError] = createSignal<AppError | null>(null);
  const [busy, setBusy] = createSignal(false);

  const submit = async () => {
    const agent = chosen();
    if (!agent) return;
    setBusy(true);
    setError(null);
    try {
      const view = views.data?.find((candidate) => candidate._id === scope());
      const target = view
        ? { kind: "view" as const, viewId: view._id }
        : scope() === "selected"
          ? { kind: "entries" as const, entryIds: props.entryIds }
          : { kind: "model" as const, modelApiId: modelApiId() };
      const runId = await start({
        environmentId: workspace().environment._id,
        preset: agent.preset,
        target,
      });
      toast(`${agent.name} is running`, { description: "Review its suggestions as they arrive." });
      props.onOpenChange(false);
      void navigate({
        to: "/projects/$slug/suggestions/$runId",
        params: { slug: workspace().project.slug, runId },
        search: { env: workspace().environment.apiId },
      });
    } catch (caught) {
      setError(toAppError(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      class="flex flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div class="flex flex-col gap-4 border-y border-line px-5 py-4">
        <Show when={!props.modelApiId}>
          <SelectField
            label="Model"
            options={models().map((candidate) => ({
              value: candidate.apiId,
              label: candidate.displayName,
            }))}
            value={modelApiId()}
            onValueChange={(value) => {
              if (!value) return;
              setModelApiId(value);
              setScope("model");
            }}
          />
        </Show>
        <Show
          when={usable().length > 0}
          fallback={
            <p class="m-0 text-[0.8125rem] text-muted">
              No agent works on {model()?.displayName ?? "this model"} yet. Turn agents on and
              choose their fields in Settings → AI agents.
            </p>
          }
        >
          <SelectField
            label="Agent"
            options={usable().map((candidate) => ({
              value: candidate.preset,
              label: candidate.name,
            }))}
            value={chosen()?.preset ?? null}
            onValueChange={setPreset}
          />
          <Show when={chosen()}>
            {(agent) => <p class="m-0 -mt-2 text-xs text-muted">{agent().description}</p>}
          </Show>
          <SelectField
            label="Run on"
            options={[
              ...(props.entryIds.length > 0
                ? [
                    {
                      value: "selected",
                      label:
                        props.entryIds.length === 1
                          ? "This entry"
                          : `${props.entryIds.length} selected entries`,
                    },
                  ]
                : []),
              { value: "model", label: `All ${model()?.displayName ?? ""} entries` },
              ...(views.data ?? []).map((view) => ({
                value: view._id,
                label: `View: ${view.name}`,
              })),
            ]}
            value={scope()}
            onValueChange={(value) => value && setScope(value)}
          />
          <p class="m-0 -mt-2 text-xs text-muted">
            At most {MAX_RUN_ENTRIES} entries per run.
            {chosen()?.usesAi ? " Uses AI tokens from the project's budget." : ""}
          </p>
        </Show>
        <Show when={error()}>{(current) => <AiLimitNotice error={current()} />}</Show>
      </div>
      <footer class="flex items-center justify-end gap-2 px-5 py-3.5">
        <DialogClose>Cancel</DialogClose>
        <Button type="submit" variant="solid" disabled={busy() || !chosen()}>
          <Icon name="sparkles" />
          Run agent
        </Button>
      </footer>
    </form>
  );
}

/** The bulk bar's "Run agent…" for the selected entries. */
export function RunAgentButton(props: {
  modelApiId: string;
  entryIds: Id<"entries">[];
  disabled: boolean;
}) {
  const [open, setOpen] = createSignal(false);
  return (
    <>
      <Button variant="ghost" size="sm" disabled={props.disabled} onClick={() => setOpen(true)}>
        <Icon name="sparkles" class="size-3.5" />
        Run agent…
      </Button>
      <RunAgentDialog
        open={open()}
        onOpenChange={setOpen}
        modelApiId={props.modelApiId}
        entryIds={props.entryIds}
      />
    </>
  );
}

/** The entry editor's dialog, opened from its ⋯ menu through `openRunAgent`. */
export function EntryRunAgentDialog(props: { entryId: Id<"entries"> }) {
  const request = () => {
    const current = runAgentRequest();
    return current?.entryIds.includes(props.entryId) ? current : null;
  };
  // A request for an editor that's gone mustn't open its dialog when the entry opens again.
  onCleanup(() => {
    if (request()) openRunAgent(null);
  });
  return (
    <RunAgentDialog
      open={request() !== null}
      onOpenChange={(open) => {
        if (!open) openRunAgent(null);
      }}
      modelApiId={request()?.modelApiId}
      entryIds={[props.entryId]}
    />
  );
}
