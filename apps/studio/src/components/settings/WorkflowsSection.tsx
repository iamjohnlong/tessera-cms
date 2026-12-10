import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { newId, STAGE_API_ID_PATTERN } from "@tessera/core";
import {
  Badge,
  Card,
  EmptyState,
  FormDrawer,
  Icon,
  MultiSelectField,
  SelectField,
  SwitchField,
  TextField,
} from "@tessera/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { MenuItem, MenuItemIcon, MenuSeparator } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { StageDot } from "~/components/stages/stageParts";
import { StepPill, type Workflow, type WorkflowStep } from "~/components/workflows/workflowParts";
import { api } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import {
  type Confirmation,
  ConfirmDialog,
  FormError,
  FormGroup,
  REVEAL_ON_HOVER,
  RowMenu,
  RowsSkeleton,
  SettingsSection,
  ViewOnlyBadge,
} from "./parts";

const PALETTE: { color: string; name: string }[] = [
  { color: "#64748b", name: "Slate" },
  { color: "#2563eb", name: "Blue" },
  { color: "#7c3aed", name: "Violet" },
  { color: "#db2777", name: "Pink" },
  { color: "#dc2626", name: "Red" },
  { color: "#d97706", name: "Amber" },
  { color: "#16a34a", name: "Green" },
  { color: "#0d9488", name: "Teal" },
];

/** The environment's review workflows: create them, edit their steps in order, delete them. */
export function WorkflowsSection() {
  const workspace = useWorkspace();
  const workflows = useQuery(() =>
    convexQuery(api.workflows.list, { environmentId: workspace().environment._id }),
  );
  const canWrite = () => workspace().permissions.includes("settings:write");
  return (
    <SettingsSection
      id="workflows"
      title="Workflows"
      description="Review steps that entries of some models move through before they go live. Each step says who may move entries into it and whether they can still be edited there; moving into a step can publish. Under a workflow, entries are published through its steps."
      actions={
        <Show when={canWrite()} fallback={<ViewOnlyBadge permission="settings:write" />}>
          <WorkflowDrawer />
        </Show>
      }
    >
      <Loading
        fallback={
          <Card flush>
            <RowsSkeleton />
          </Card>
        }
      >
        <Show
          when={workflows.data.length > 0}
          fallback={
            <Card flush>
              <EmptyState
                icon="gitBranch"
                title="No workflows"
                description="Add one to have entries reviewed and approved before they're published."
              />
            </Card>
          }
        >
          <For each={workflows.data} keyed={(workflow) => workflow._id}>
            {(workflow) => <WorkflowCard workflow={workflow()} canWrite={canWrite()} />}
          </For>
        </Show>
      </Loading>
    </SettingsSection>
  );
}

/** The fields `api.workflows.update` takes, from a workflow with new steps. */
const updateArgs = (workflow: Workflow, steps: WorkflowStep[]) => ({
  workflowId: workflow._id,
  name: workflow.name,
  modelIds: workflow.modelIds,
  overrideRoleKeys: workflow.overrideRoleKeys,
  steps,
  // Per-locale workflows (L10N-07): absent clears them, so they're always sent.
  ...(workflow.locales ? { locales: workflow.locales } : {}),
  ...(workflow.perLocale ? { perLocale: true } : {}),
});

/** One workflow: its models and override roles, then its steps in order. */
function WorkflowCard(props: { workflow: Workflow; canWrite: boolean }) {
  const workspace = useWorkspace();
  const roles = useQuery(() => convexQuery(api.roles.list, { projectId: workspace().project._id }));
  const update = useConvexMutation(api.workflows.update);
  const remove = useConvexMutation(api.workflows.remove);
  const confirm = createConfirm<Confirmation>();
  const roleNames = (keys: string[]) =>
    keys.map((key) => (roles.isSuccess ? roles.data : []).find((r) => r.key === key)?.name ?? key);
  const stageName = (apiId: string) =>
    workspace().environment.stages.find((stage) => stage.apiId === apiId)?.displayName ?? apiId;
  const languageOf = (code: string) =>
    workspace().environment.locales.find((locale) => locale.code === code)?.displayName ?? code;
  const models = () =>
    props.workflow.modelIds
      .map((id) => workspace().snapshot.models.find((model) => model.id === id)?.displayName ?? id)
      .join(", ");
  const stepName = (id: string | undefined) =>
    props.workflow.steps.find((step) => step.id === id)?.name;

  const saveSteps = async (steps: WorkflowStep[], done: string) => {
    try {
      await update(updateArgs(props.workflow, steps));
      toast(done, { description: props.workflow.name });
    } catch (error) {
      toast("Couldn't change the workflow", { description: toAppError(error).message });
    }
  };
  const move = (index: number, by: -1 | 1) => {
    const steps = [...props.workflow.steps];
    const [step] = steps.splice(index, 1);
    if (!step) return;
    steps.splice(index + by, 0, step);
    void saveSteps(steps, "Steps reordered");
  };
  const onDeleteStep = async (step: WorkflowStep) => {
    const confirmed = await confirm({
      title: `Delete the step ${step.name}?`,
      description:
        "Entries in it go back to the first step. Steps that send entries back to it no longer do.",
      action: "Delete step",
    });
    if (!confirmed) return;
    await saveSteps(
      props.workflow.steps
        .filter((candidate) => candidate.id !== step.id)
        .map(({ returnToStepId, ...rest }) =>
          returnToStepId === step.id ? rest : { ...rest, returnToStepId },
        ),
      "Step deleted",
    );
  };
  const onDelete = async () => {
    const confirmed = await confirm({
      title: `Delete ${props.workflow.name}?`,
      description:
        "Its models publish directly again, and entries no longer have a step. Their workflow history stays.",
      action: "Delete workflow",
    });
    if (!confirmed) return;
    try {
      await remove({ workflowId: props.workflow._id });
      toast("Workflow deleted", { description: props.workflow.name });
    } catch (error) {
      toast("Couldn't delete the workflow", { description: toAppError(error).message });
    }
  };

  return (
    <Card
      title={props.workflow.name}
      description={
        <>
          {models() || "No models"}
          <Show when={props.workflow.locales}>
            {(locales) => ` · ${locales().map(languageOf).join(", ")} only`}
          </Show>
          <Show when={props.workflow.perLocale}>{" · Each locale moves on its own"}</Show>
          <Show when={props.workflow.overrideRoleKeys.length > 0}>
            {` · ${roleNames(props.workflow.overrideRoleKeys).join(", ")} can override`}
          </Show>
        </>
      }
      actions={
        <Show when={props.canWrite}>
          <WorkflowDrawer workflow={props.workflow} />
          <RowMenu label={`Actions for workflow ${props.workflow.name}`}>
            <MenuItem
              destructive
              aria-label={`Delete workflow ${props.workflow.name}`}
              data-agent-confirm="Deletes the workflow; its models publish directly again"
              onSelect={() => void onDelete()}
            >
              <MenuItemIcon>
                <Icon name="trash" class="size-4" />
              </MenuItemIcon>
              Delete workflow
            </MenuItem>
          </RowMenu>
        </Show>
      }
      flush
    >
      <ol class="m-0 flex list-none flex-col p-0" aria-label={`Steps of ${props.workflow.name}`}>
        <For each={props.workflow.steps}>
          {(step, index) => (
            <li class="group/row flex items-center gap-3 border-b border-line px-5 py-3 last:border-b-0">
              <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-canvas text-xs font-medium text-muted tabular-nums ring-1 ring-line">
                {index() + 1}
              </span>
              <div class="flex min-w-0 flex-1 flex-col gap-1">
                <span class="flex flex-wrap items-center gap-2">
                  <StepPill name={step.name} color={step.color} />
                  <span class="font-mono text-[11px] text-muted">{step.apiId}</span>
                  <Show
                    when={step.editable}
                    fallback={
                      <Badge tone="warning">
                        <Icon name="shield" class="size-3" />
                        Locked
                      </Badge>
                    }
                  >
                    <Badge>Editable</Badge>
                  </Show>
                  <Show when={step.locales}>
                    {(locales) => (
                      <Badge tone="info">
                        <Icon name="globe" class="size-3" />
                        {locales().map(languageOf).join(", ")} only
                      </Badge>
                    )}
                  </Show>
                  <For each={step.publishStages}>
                    {(stage) => (
                      <Badge tone="success">
                        <Icon name="send" class="size-3" />
                        Publishes to {stageName(stage)}
                      </Badge>
                    )}
                  </For>
                </span>
                <span class="truncate text-xs text-muted">
                  {step.roleKeys.length === 0 && step.tokenIds.length === 0
                    ? "Anyone who can edit content moves entries here"
                    : `${[
                        ...roleNames(step.roleKeys),
                        ...(step.tokenIds.length > 0
                          ? [
                              `${step.tokenIds.length} API token${step.tokenIds.length === 1 ? "" : "s"}`,
                            ]
                          : []),
                      ].join(", ")} move entries here`}
                  <Show when={stepName(step.returnToStepId)}>
                    {(name) => ` · Sends back to ${name()}`}
                  </Show>
                </span>
              </div>
              <Show when={props.canWrite}>
                <div class={`flex items-center gap-1 ${REVEAL_ON_HOVER}`}>
                  <StepDrawer workflow={props.workflow} step={step} index={index()} />
                </div>
                <RowMenu label={`Actions for step ${step.name}`}>
                  <MenuItem disabled={index() === 0} onSelect={() => move(index(), -1)}>
                    <MenuItemIcon>
                      <Icon name="arrowUp" class="size-4" />
                    </MenuItemIcon>
                    Move up
                  </MenuItem>
                  <MenuItem
                    disabled={index() === props.workflow.steps.length - 1}
                    onSelect={() => move(index(), 1)}
                  >
                    <MenuItemIcon>
                      <Icon name="arrowDown" class="size-4" />
                    </MenuItemIcon>
                    Move down
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem
                    destructive
                    disabled={props.workflow.steps.length <= 2}
                    aria-label={`Delete step ${step.name}`}
                    onSelect={() => void onDeleteStep(step)}
                  >
                    <MenuItemIcon>
                      <Icon name="trash" class="size-4" />
                    </MenuItemIcon>
                    Delete step
                  </MenuItem>
                </RowMenu>
              </Show>
            </li>
          )}
        </For>
      </ol>
      <Show when={props.canWrite}>
        <div class="border-t border-line bg-canvas/40 px-5 py-2.5">
          <StepDrawer workflow={props.workflow} />
        </div>
      </Show>
      <ConfirmDialog controller={confirm.controller} />
    </Card>
  );
}

interface WorkflowValues extends Record<string, unknown> {
  name: string;
  modelIds: string[];
  overrideRoleKeys: string[];
  /** Empty: every locale. */
  locales: string[];
  perLocale: boolean;
}

/** Adds a workflow (with three starter steps), or renames `workflow` and changes its models. */
function WorkflowDrawer(props: { workflow?: Workflow }) {
  const workspace = useWorkspace();
  const create = useConvexMutation(api.workflows.create);
  const update = useConvexMutation(api.workflows.update);
  const roles = useQuery(() => convexQuery(api.roles.list, { projectId: workspace().project._id }));
  const [open, setOpen] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const initial = (): WorkflowValues => ({
    name: props.workflow?.name ?? "",
    modelIds: props.workflow?.modelIds ?? [],
    overrideRoleKeys: props.workflow?.overrideRoleKeys ?? ["owner", "admin"],
    locales: props.workflow?.locales ?? [],
    perLocale: props.workflow?.perLocale ?? false,
  });
  const form = createForm<WorkflowValues>({
    defaultValues: initial(),
    onSubmit: async ({ locales, perLocale, ...rest }) => {
      const values = {
        ...rest,
        ...(locales.length > 0 ? { locales } : {}),
        ...(perLocale ? { perLocale } : {}),
      };
      try {
        if (props.workflow) {
          const {
            locales: _locales,
            perLocale: _perLocale,
            ...kept
          } = updateArgs(
            props.workflow,
            // Locale steps belong to per-locale workflows: turning that off makes them apply to all.
            perLocale
              ? props.workflow.steps
              : props.workflow.steps.map(({ locales: _stepLocales, ...step }) => step),
          );
          await update({ ...kept, ...values });
        } else {
          await create({ environmentId: workspace().environment._id, ...values });
        }
        toast(props.workflow ? "Workflow saved" : "Workflow added", { description: values.name });
        setOpen(false);
      } catch (cause) {
        const appError = toAppError(cause);
        const fieldErrors = fieldErrorsOf(appError);
        form.setErrors(fieldErrors);
        setError(
          Object.keys(fieldErrors).some((path) => path in initial()) ? null : appError.message,
        );
      }
    },
  });

  return (
    <FormDrawer
      trigger={props.workflow ? "Edit" : "Add workflow"}
      triggerLabel={props.workflow ? `Edit workflow ${props.workflow.name}` : undefined}
      triggerVariant={props.workflow ? "ghost" : "solid"}
      triggerSize={props.workflow ? "sm" : "md"}
      title={props.workflow ? `Edit ${props.workflow.name}` : "Add workflow"}
      description={
        props.workflow
          ? "Its steps are edited in the list."
          : "It starts with three steps, Draft → In review → Approved (which publishes); change them afterwards."
      }
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          form.reset(initial());
          setError(null);
        }
        setOpen(next);
      }}
      onSubmit={() => void form.submit()}
      submitLabel={props.workflow ? "Save workflow" : "Add workflow"}
      submitting={form.isSubmitting()}
    >
      <FormGroup title="Workflow">
        <TextField
          label="Name"
          placeholder="Editorial review"
          value={form.values().name}
          error={form.errors().name}
          onValueChange={(value) => form.setValue("name", value)}
        />
        <MultiSelectField
          label="Models"
          description="Each model follows at most one workflow."
          placeholder="Choose models"
          options={workspace()
            .snapshot.models.filter((model) => model.kind !== "component")
            .map((model) => ({ value: model.id, label: model.displayName }))}
          value={form.values().modelIds}
          error={form.errors().modelIds}
          onValueChange={(value) => form.setValue("modelIds", value)}
        />
      </FormGroup>
      <Show when={workspace().environment.locales.length > 1}>
        <FormGroup
          title="Locales"
          description="Which locales the workflow governs; the others are edited and published freely."
        >
          <MultiSelectField
            label="Locales"
            placeholder="Every locale"
            options={workspace().environment.locales.map((locale) => ({
              value: locale.code,
              label: locale.displayName,
            }))}
            value={form.values().locales}
            error={form.errors().locales}
            onValueChange={(value) => form.setValue("locales", value)}
          />
          <SwitchField
            label="Each locale moves on its own"
            description="An entry's locales are in their own steps, so German can be in review while English is published. Steps can then apply to some locales only."
            checked={form.values().perLocale}
            onCheckedChange={(checked) => form.setValue("perLocale", checked)}
          />
        </FormGroup>
      </Show>
      <FormGroup
        title="Override"
        description="Members with these roles may move entries to any step, and publish outside the workflow."
      >
        <Loading fallback={null}>
          <MultiSelectField
            label="Override roles"
            placeholder="Nobody"
            options={roles.data.map((role) => ({ value: role.key, label: role.name }))}
            value={form.values().overrideRoleKeys}
            error={form.errors().overrideRoleKeys}
            onValueChange={(value) => form.setValue("overrideRoleKeys", value)}
          />
        </Loading>
      </FormGroup>
      <FormError message={error()} />
    </FormDrawer>
  );
}

interface StepValues extends Record<string, unknown> {
  name: string;
  apiId: string;
  color: string;
  roleKeys: string[];
  tokenIds: string[];
  editable: boolean;
  returnToStepId: string | null;
  publishStages: string[];
  agentIds: string[];
  /** Per-locale workflows: the locales the step applies to; empty: every locale. */
  locales: string[];
}

/** No return step, as a select value. */
const NO_RETURN = "none";

/** Adds a step at the end of `workflow`, or edits `step` (at `index`). */
function StepDrawer(props: { workflow: Workflow; step?: WorkflowStep; index?: number }) {
  const workspace = useWorkspace();
  const update = useConvexMutation(api.workflows.update);
  const roles = useQuery(() => convexQuery(api.roles.list, { projectId: workspace().project._id }));
  const tokens = useQuery(() =>
    convexQuery(api.apiTokens.list, { projectId: workspace().project._id }),
  );
  const agents = useQuery(() =>
    convexQuery(api.contentAgents.list, { environmentId: workspace().environment._id }),
  );
  /** The environment's configured agents, for "Run AI agents". */
  const configuredAgents = () =>
    (agents.isSuccess ? agents.data.presets : []).flatMap((preset) =>
      preset.agent
        ? [{ agentId: preset.agent._id, name: preset.name, enabled: preset.agent.enabled }]
        : [],
    );
  const [open, setOpen] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  // The API ID follows the name until it's edited by hand.
  const [apiIdEdited, setApiIdEdited] = createSignal(false);
  const index = () => props.index ?? props.workflow.steps.length;
  const initial = (): StepValues => ({
    name: props.step?.name ?? "",
    apiId: props.step?.apiId ?? "",
    color: props.step?.color ?? "#2563eb",
    roleKeys: props.step?.roleKeys ?? [],
    tokenIds: props.step?.tokenIds ?? [],
    editable: props.step?.editable ?? false,
    returnToStepId: props.step?.returnToStepId ?? null,
    publishStages: props.step?.publishStages ?? [],
    agentIds: props.step?.agentIds ?? [],
    locales: props.step?.locales ?? [],
  });

  const form = createForm<StepValues>({
    defaultValues: initial(),
    onSubmit: async (values) => {
      const token = (id: string) =>
        (tokens.isSuccess ? tokens.data : []).find((candidate) => candidate._id === id)?._id;
      const step: WorkflowStep = {
        id: props.step?.id ?? newId("wfs"),
        name: values.name,
        apiId: values.apiId.trim(),
        color: values.color.trim(),
        roleKeys: values.roleKeys,
        tokenIds: values.tokenIds.flatMap((id) => token(id) ?? []),
        editable: values.editable,
        ...(values.returnToStepId && values.returnToStepId !== NO_RETURN
          ? { returnToStepId: values.returnToStepId }
          : {}),
        publishStages: values.publishStages,
        ...(values.locales.length > 0 ? { locales: values.locales } : {}),
        ...(values.agentIds.length > 0
          ? {
              agentIds: values.agentIds.flatMap(
                (id) => configuredAgents().find((preset) => preset.agentId === id)?.agentId ?? [],
              ),
            }
          : {}),
      };
      const steps = props.step
        ? props.workflow.steps.map((candidate) => (candidate.id === step.id ? step : candidate))
        : [...props.workflow.steps, step];
      try {
        await update(updateArgs(props.workflow, steps));
        toast(props.step ? "Step saved" : "Step added", { description: step.name });
        setOpen(false);
      } catch (cause) {
        const appError = toAppError(cause);
        // The server names fields by their place in the workflow: `steps.2.name`.
        const prefix = `steps.${index()}.`;
        const fieldErrors = Object.fromEntries(
          Object.entries(fieldErrorsOf(appError)).flatMap(([path, message]) =>
            path.startsWith(prefix) ? [[path.slice(prefix.length), message]] : [],
          ),
        );
        form.setErrors(fieldErrors);
        setError(Object.keys(fieldErrors).length > 0 ? null : appError.message);
      }
    },
  });
  const apiIdError = () => {
    const apiId = form.values().apiId.trim();
    return apiId && !STAGE_API_ID_PATTERN.test(apiId)
      ? "Upper case: a letter, then letters, digits or underscores."
      : form.errors().apiId;
  };

  return (
    <FormDrawer
      trigger={props.step ? "Edit" : "Add step"}
      triggerLabel={
        props.step ? `Edit step ${props.step.name}` : `Add a step to ${props.workflow.name}`
      }
      triggerVariant="ghost"
      triggerSize="sm"
      title={props.step ? `Edit ${props.step.name}` : "Add a step"}
      description={
        props.step
          ? `Step ${index() + 1} of ${props.workflow.name}.`
          : `Adds a step at the end of ${props.workflow.name}.`
      }
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          form.reset(initial());
          setApiIdEdited(false);
          setError(null);
        }
        setOpen(next);
      }}
      onSubmit={() => void form.submit()}
      submitLabel={props.step ? "Save step" : "Add step"}
      submitting={form.isSubmitting()}
    >
      <FormGroup title="Step">
        <TextField
          label="Name"
          placeholder="Legal review"
          value={form.values().name}
          error={form.errors().name}
          onValueChange={(value) => {
            form.setValue("name", value);
            if (!props.step && !apiIdEdited()) {
              form.setValue(
                "apiId",
                value
                  .trim()
                  .toUpperCase()
                  .replace(/[^A-Z0-9]+/g, "_")
                  .replace(/^[^A-Z]+|_+$/g, "")
                  .slice(0, 32),
              );
            }
          }}
        />
        <TextField
          label="API ID"
          description="How the APIs name the step, e.g. step: LEGAL_REVIEW."
          placeholder="LEGAL_REVIEW"
          value={form.values().apiId}
          error={apiIdError()}
          onValueChange={(value) => {
            setApiIdEdited(true);
            form.setValue("apiId", value);
          }}
        />
        <fieldset class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend class="mb-2 p-0 text-[0.8125rem] font-medium">Color</legend>
          <div class="flex flex-wrap items-center gap-2">
            <For each={PALETTE}>
              {(swatch) => (
                <button
                  type="button"
                  aria-label={swatch.name}
                  title={swatch.name}
                  aria-pressed={
                    form.values().color.toLowerCase() === swatch.color ? "true" : "false"
                  }
                  class="flex size-7 items-center justify-center rounded-full border border-line bg-surface transition-shadow hover:shadow-sm aria-pressed:border-transparent aria-pressed:ring-2 aria-pressed:ring-brand aria-pressed:ring-offset-2 aria-pressed:ring-offset-surface"
                  onClick={() => form.setValue("color", swatch.color)}
                >
                  <StageDot color={swatch.color} class="size-4" />
                </button>
              )}
            </For>
          </div>
          <Show when={form.errors().color}>
            {(message) => <p class="m-0 text-xs text-red-600 dark:text-red-400">{message()}</p>}
          </Show>
        </fieldset>
      </FormGroup>
      <FormGroup
        title="Who"
        description="Who may move entries into this step. Leave both empty to let anyone who can edit content."
      >
        <Loading fallback={null}>
          <MultiSelectField
            label="Roles"
            placeholder="Anyone who can edit"
            options={roles.data.map((role) => ({ value: role.key, label: role.name }))}
            value={form.values().roleKeys}
            error={form.errors().roleKeys}
            onValueChange={(value) => form.setValue("roleKeys", value)}
          />
          <MultiSelectField
            label="API tokens"
            placeholder="No tokens"
            options={tokens.data
              .filter((token) => token.environmentId === workspace().environment._id)
              .map((token) => ({ value: token._id, label: token.name }))}
            value={form.values().tokenIds}
            error={form.errors().tokenIds}
            onValueChange={(value) => form.setValue("tokenIds", value)}
          />
        </Loading>
      </FormGroup>
      <FormGroup title="In this step">
        <SwitchField
          label="Allow editing"
          description="When off, drafts are locked while entries are in this step."
          checked={form.values().editable}
          onCheckedChange={(checked) => form.setValue("editable", checked)}
        />
        <Show when={form.errors().editable}>
          {(message) => <p class="m-0 -mt-2 text-xs text-red-600 dark:text-red-400">{message()}</p>}
        </Show>
        <SelectField
          label="Send back to"
          description="Where “Send back” moves an entry from this step, e.g. when a reviewer rejects it."
          options={[
            { value: NO_RETURN, label: "Nowhere" },
            ...props.workflow.steps
              .filter((candidate) => candidate.id !== props.step?.id)
              .map((candidate) => ({ value: candidate.id, label: candidate.name })),
          ]}
          value={form.values().returnToStepId ?? NO_RETURN}
          error={form.errors().returnToStepId}
          onValueChange={(value) => form.setValue("returnToStepId", value)}
        />
        <MultiSelectField
          label="Publish to"
          description="Moving an entry into this step publishes its draft to these stages. If publishing fails, the entry stays where it was."
          placeholder="Doesn't publish"
          options={workspace()
            .environment.stages.filter((stage) => stage.apiId !== "DRAFT")
            .map((stage) => ({ value: stage.apiId, label: stage.displayName }))}
          value={form.values().publishStages}
          error={form.errors().publishStages}
          onValueChange={(value) => form.setValue("publishStages", value)}
        />
        {/* Content agents (components/agents): run on entries entering this step. */}
        <MultiSelectField
          label="Run AI agents"
          description="Entering this step runs these agents on the entry; their suggestions wait in its sidebar for review. Set agents up in AI agents."
          placeholder="No agents"
          options={configuredAgents().map((preset) => ({
            value: preset.agentId,
            label: preset.enabled ? preset.name : `${preset.name} (off)`,
          }))}
          value={form.values().agentIds}
          error={form.errors().agentIds}
          onValueChange={(value) => form.setValue("agentIds", value)}
        />
        {/* Per-locale workflows (L10N-07): a step for some locales only, e.g. legal review. */}
        <Show when={props.workflow.perLocale && index() > 0}>
          <MultiSelectField
            label="Locales"
            description="Only these locales go through this step; the others skip it."
            placeholder="Every locale"
            options={workspace()
              .environment.locales.filter(
                (locale) => !props.workflow.locales || props.workflow.locales.includes(locale.code),
              )
              .map((locale) => ({ value: locale.code, label: locale.displayName }))}
            value={form.values().locales}
            error={form.errors().locales}
            onValueChange={(value) => form.setValue("locales", value)}
          />
        </Show>
      </FormGroup>
      <FormError message={error()} />
    </FormDrawer>
  );
}
