import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { newId, STAGE_API_ID_PATTERN } from "@tessera-cms/core";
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
} from "@tessera-cms/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { MenuItem, MenuItemIcon, MenuSeparator } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { StageDot } from "~/components/stages/stageParts";
import { StepPill, type Workflow, type WorkflowStep } from "~/components/workflows/workflowParts";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { roleText } from "~/lib/permissionText";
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
  {
    color: "#64748b",
    get name() {
      return t("workflowsSection.slate");
    },
  },
  {
    color: "#2563eb",
    get name() {
      return t("workflowsSection.blue");
    },
  },
  {
    color: "#7c3aed",
    get name() {
      return t("workflowsSection.violet");
    },
  },
  {
    color: "#db2777",
    get name() {
      return t("workflowsSection.pink");
    },
  },
  {
    color: "#dc2626",
    get name() {
      return t("workflowsSection.red");
    },
  },
  {
    color: "#d97706",
    get name() {
      return t("workflowsSection.amber");
    },
  },
  {
    color: "#16a34a",
    get name() {
      return t("workflowsSection.green");
    },
  },
  {
    color: "#0d9488",
    get name() {
      return t("workflowsSection.teal");
    },
  },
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
      title={t("workflowsSection.workflows")}
      description={t("workflowsSection.reviewStepsThatEntriesOfSome")}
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
                title={t("workflowsSection.noWorkflows")}
                description={t("workflowsSection.addOneToHaveEntriesReviewed")}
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
      toast(t("workflowsSection.couldntChangeTheWorkflow"), {
        description: toAppError(error).message,
      });
    }
  };
  const move = (index: number, by: -1 | 1) => {
    const steps = [...props.workflow.steps];
    const [step] = steps.splice(index, 1);
    if (!step) return;
    steps.splice(index + by, 0, step);
    void saveSteps(steps, t("workflowsSection.stepsReordered"));
  };
  const onDeleteStep = async (step: WorkflowStep) => {
    const confirmed = await confirm({
      title: t("workflowsSection.deleteTheStep", { name: step.name }),
      description: t("workflowsSection.entriesInItGoBackTo"),
      action: t("workflowsSection.deleteStep"),
    });
    if (!confirmed) return;
    await saveSteps(
      props.workflow.steps
        .filter((candidate) => candidate.id !== step.id)
        .map(({ returnToStepId, ...rest }) =>
          returnToStepId === step.id ? rest : { ...rest, returnToStepId },
        ),
      t("workflowsSection.stepDeleted"),
    );
  };
  const onDelete = async () => {
    const confirmed = await confirm({
      title: t("workflowsSection.delete", { name: props.workflow.name }),
      description: t("workflowsSection.itsModelsPublishDirectlyAgainAnd"),
      action: t("workflowsSection.deleteWorkflow"),
    });
    if (!confirmed) return;
    try {
      await remove({ workflowId: props.workflow._id });
      toast(t("workflowsSection.workflowDeleted"), { description: props.workflow.name });
    } catch (error) {
      toast(t("workflowsSection.couldntDeleteTheWorkflow"), {
        description: toAppError(error).message,
      });
    }
  };

  return (
    <Card
      title={props.workflow.name}
      description={
        <>
          {models() || t("workflowsSection.noModels")}
          <Show when={props.workflow.locales}>
            {(locales) => ` · ${locales().map(languageOf).join(", ")} only`}
          </Show>
          <Show when={props.workflow.perLocale}>
            {t("workflowsSection.eachLocaleMovesOnItsOwn")}
          </Show>
          <Show when={props.workflow.overrideRoleKeys.length > 0}>
            {t("workflowsSection.canOverride", {
              roleNames: roleNames(props.workflow.overrideRoleKeys).join(", "),
            })}
          </Show>
        </>
      }
      actions={
        <Show when={props.canWrite}>
          <WorkflowDrawer workflow={props.workflow} />
          <RowMenu label={t("workflowsSection.actionsForWorkflow", { name: props.workflow.name })}>
            <MenuItem
              destructive
              aria-label={t("workflowsSection.deleteWorkflow2", { name: props.workflow.name })}
              data-agent-confirm={t("workflowsSection.deletesTheWorkflowItsModelsPublish")}
              onSelect={() => void onDelete()}
            >
              <MenuItemIcon>
                <Icon name="trash" class="size-4" />
              </MenuItemIcon>
              {t("workflowsSection.deleteWorkflow")}
            </MenuItem>
          </RowMenu>
        </Show>
      }
      flush
    >
      <ol
        class="m-0 flex list-none flex-col p-0"
        aria-label={t("workflowsSection.stepsOf", { name: props.workflow.name })}
      >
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
                        {t("workflowsSection.locked")}
                      </Badge>
                    }
                  >
                    <Badge>{t("workflowsSection.editable")}</Badge>
                  </Show>
                  <Show when={step.locales}>
                    {(locales) => (
                      <Badge tone="info">
                        <Icon name="globe" class="size-3" />
                        {t("workflowsSection.only", {
                          locales: locales().map(languageOf).join(", "),
                        })}
                      </Badge>
                    )}
                  </Show>
                  <For each={step.publishStages}>
                    {(stage) => (
                      <Badge tone="success">
                        <Icon name="send" class="size-3" />
                        {t("workflowsSection.publishesTo", { stage: stageName(stage) })}
                      </Badge>
                    )}
                  </For>
                </span>
                <span class="truncate text-xs text-muted">
                  {step.roleKeys.length === 0 && step.tokenIds.length === 0
                    ? t("workflowsSection.anyoneWhoCanEditContentMoves")
                    : t("workflowsSection.moveEntriesHere", {
                        value: [
                          ...roleNames(step.roleKeys),
                          ...(step.tokenIds.length > 0
                            ? [t("workflowsSection.api", { count: step.tokenIds.length })]
                            : []),
                        ].join(", "),
                      })}
                  <Show when={stepName(step.returnToStepId)}>
                    {(name) => t("workflowsSection.sendsBackTo", { name: name() })}
                  </Show>
                </span>
              </div>
              <Show when={props.canWrite}>
                <div class={`flex items-center gap-1 ${REVEAL_ON_HOVER}`}>
                  <StepDrawer workflow={props.workflow} step={step} index={index()} />
                </div>
                <RowMenu label={t("workflowsSection.actionsForStep", { name: step.name })}>
                  <MenuItem disabled={index() === 0} onSelect={() => move(index(), -1)}>
                    <MenuItemIcon>
                      <Icon name="arrowUp" class="size-4" />
                    </MenuItemIcon>
                    {t("common.moveUp")}
                  </MenuItem>
                  <MenuItem
                    disabled={index() === props.workflow.steps.length - 1}
                    onSelect={() => move(index(), 1)}
                  >
                    <MenuItemIcon>
                      <Icon name="arrowDown" class="size-4" />
                    </MenuItemIcon>
                    {t("common.moveDown")}
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem
                    destructive
                    disabled={props.workflow.steps.length <= 2}
                    aria-label={t("workflowsSection.deleteStep2", { name: step.name })}
                    onSelect={() => void onDeleteStep(step)}
                  >
                    <MenuItemIcon>
                      <Icon name="trash" class="size-4" />
                    </MenuItemIcon>
                    {t("workflowsSection.deleteStep")}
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
        toast(
          props.workflow
            ? t("workflowsSection.workflowSaved")
            : t("workflowsSection.workflowAdded"),
          { description: values.name },
        );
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
      trigger={props.workflow ? t("common.edit") : t("workflowsSection.addWorkflow")}
      triggerLabel={
        props.workflow
          ? t("workflowsSection.editWorkflow", { name: props.workflow.name })
          : undefined
      }
      triggerVariant={props.workflow ? "ghost" : "solid"}
      triggerSize={props.workflow ? "sm" : "md"}
      title={
        props.workflow
          ? t("workflowsSection.edit", { name: props.workflow.name })
          : t("workflowsSection.addWorkflow")
      }
      description={
        props.workflow
          ? t("workflowsSection.itsStepsAreEditedInThe")
          : t("workflowsSection.itStartsWithThreeStepsDraft")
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
      submitLabel={
        props.workflow ? t("workflowsSection.saveWorkflow") : t("workflowsSection.addWorkflow")
      }
      submitting={form.isSubmitting()}
    >
      <FormGroup title={t("common.workflow")}>
        <TextField
          label={t("common.name")}
          placeholder={t("workflowsSection.editorialReview")}
          value={form.values().name}
          error={form.errors().name}
          onValueChange={(value) => form.setValue("name", value)}
        />
        <MultiSelectField
          label={t("common.models")}
          description={t("workflowsSection.eachModelFollowsAtMostOne")}
          placeholder={t("workflowsSection.chooseModels")}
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
          title={t("common.locales")}
          description={t("workflowsSection.whichLocalesTheWorkflowGovernsThe")}
        >
          <MultiSelectField
            label={t("common.locales")}
            placeholder={t("common.everyLocale")}
            options={workspace().environment.locales.map((locale) => ({
              value: locale.code,
              label: locale.displayName,
            }))}
            value={form.values().locales}
            error={form.errors().locales}
            onValueChange={(value) => form.setValue("locales", value)}
          />
          <SwitchField
            label={t("workflowsSection.eachLocaleMovesOnItsOwn2")}
            description={t("workflowsSection.anEntrysLocalesAreInTheir")}
            checked={form.values().perLocale}
            onCheckedChange={(checked) => form.setValue("perLocale", checked)}
          />
        </FormGroup>
      </Show>
      <FormGroup
        title={t("workflowsSection.override")}
        description={t("workflowsSection.membersWithTheseRolesMayMove")}
      >
        <Loading fallback={null}>
          <MultiSelectField
            label={t("workflowsSection.overrideRoles")}
            placeholder={t("workflowsSection.nobody")}
            options={roles.data.map((role) => ({ value: role.key, label: roleText(role.name) }))}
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
        toast(props.step ? t("workflowsSection.stepSaved") : t("workflowsSection.stepAdded"), {
          description: step.name,
        });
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
      ? t("workflowsSection.upperCaseALetterThenLetters")
      : form.errors().apiId;
  };

  return (
    <FormDrawer
      trigger={props.step ? t("common.edit") : t("workflowsSection.addStep")}
      triggerLabel={
        props.step
          ? t("workflowsSection.editStep", { name: props.step.name })
          : t("workflowsSection.addAStepTo", { name: props.workflow.name })
      }
      triggerVariant="ghost"
      triggerSize="sm"
      title={
        props.step
          ? t("workflowsSection.edit", { name: props.step.name })
          : t("workflowsSection.addAStep")
      }
      description={
        props.step
          ? t("workflowsSection.stepOf", { value: index() + 1, name: props.workflow.name })
          : t("workflowsSection.addsAStepAtTheEnd", { name: props.workflow.name })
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
      submitLabel={props.step ? t("workflowsSection.saveStep") : t("workflowsSection.addStep")}
      submitting={form.isSubmitting()}
    >
      <FormGroup title={t("workflowsSection.step")}>
        <TextField
          label={t("common.name")}
          placeholder={t("workflowsSection.legalReview")}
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
          label={t("common.apiId")}
          description={t("workflowsSection.howTheApisNameTheStep")}
          placeholder="LEGAL_REVIEW"
          value={form.values().apiId}
          error={apiIdError()}
          onValueChange={(value) => {
            setApiIdEdited(true);
            form.setValue("apiId", value);
          }}
        />
        <fieldset class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend class="mb-2 p-0 text-[0.8125rem] font-medium">{t("common.color")}</legend>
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
        title={t("common.who")}
        description={t("workflowsSection.whoMayMoveEntriesIntoThis")}
      >
        <Loading fallback={null}>
          <MultiSelectField
            label={t("common.roles")}
            placeholder={t("workflowsSection.anyoneWhoCanEdit")}
            options={roles.data.map((role) => ({ value: role.key, label: roleText(role.name) }))}
            value={form.values().roleKeys}
            error={form.errors().roleKeys}
            onValueChange={(value) => form.setValue("roleKeys", value)}
          />
          <MultiSelectField
            label={t("common.apiTokens")}
            placeholder={t("workflowsSection.noTokens")}
            options={tokens.data
              .filter((token) => token.environmentId === workspace().environment._id)
              .map((token) => ({ value: token._id, label: token.name }))}
            value={form.values().tokenIds}
            error={form.errors().tokenIds}
            onValueChange={(value) => form.setValue("tokenIds", value)}
          />
        </Loading>
      </FormGroup>
      <FormGroup title={t("workflowsSection.inThisStep")}>
        <SwitchField
          label={t("workflowsSection.allowEditing")}
          description={t("workflowsSection.whenOffDraftsAreLockedWhile")}
          checked={form.values().editable}
          onCheckedChange={(checked) => form.setValue("editable", checked)}
        />
        <Show when={form.errors().editable}>
          {(message) => <p class="m-0 -mt-2 text-xs text-red-600 dark:text-red-400">{message()}</p>}
        </Show>
        <SelectField
          label={t("workflowsSection.sendBackTo")}
          description={t("workflowsSection.whereSendBackMovesAnEntry")}
          options={[
            { value: NO_RETURN, label: t("workflowsSection.nowhere") },
            ...props.workflow.steps
              .filter((candidate) => candidate.id !== props.step?.id)
              .map((candidate) => ({ value: candidate.id, label: candidate.name })),
          ]}
          value={form.values().returnToStepId ?? NO_RETURN}
          error={form.errors().returnToStepId}
          onValueChange={(value) => form.setValue("returnToStepId", value)}
        />
        <MultiSelectField
          label={t("common.publishTo")}
          description={t("workflowsSection.movingAnEntryIntoThisStep")}
          placeholder={t("workflowsSection.doesntPublish")}
          options={workspace()
            .environment.stages.filter((stage) => stage.apiId !== "DRAFT")
            .map((stage) => ({ value: stage.apiId, label: stage.displayName }))}
          value={form.values().publishStages}
          error={form.errors().publishStages}
          onValueChange={(value) => form.setValue("publishStages", value)}
        />
        {/* Content agents (components/agents): run on entries entering this step. */}
        <MultiSelectField
          label={t("workflowsSection.runAiAgents")}
          description={t("workflowsSection.enteringThisStepRunsTheseAgents")}
          placeholder={t("workflowsSection.noAgents")}
          options={configuredAgents().map((preset) => ({
            value: preset.agentId,
            label: preset.enabled ? preset.name : t("workflowsSection.off", { name: preset.name }),
          }))}
          value={form.values().agentIds}
          error={form.errors().agentIds}
          onValueChange={(value) => form.setValue("agentIds", value)}
        />
        {/* Per-locale workflows (L10N-07): a step for some locales only, e.g. legal review. */}
        <Show when={props.workflow.perLocale && index() > 0}>
          <MultiSelectField
            label={t("common.locales")}
            description={t("workflowsSection.onlyTheseLocalesGoThroughThis")}
            placeholder={t("common.everyLocale")}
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
