import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import {
  FREEZE_ACTION_LABELS,
  FREEZE_ACTIONS,
  type FreezeAction,
  freezeActive,
} from "@tessera/core";
import {
  Badge,
  Card,
  DateTimeField,
  EmptyState,
  FormDrawer,
  Icon,
  MultiSelectField,
  TextField,
  tableClasses,
} from "@tessera/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { MenuItem, MenuItemIcon } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { createClock, type Freeze, formatFreezeTime } from "~/components/freeze/Freeze";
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

type FreezeState = "active" | "scheduled" | "ended";

const STATE_BADGES: Record<FreezeState, { label: string; tone: "warning" | "info" | "neutral" }> = {
  active: { label: "Active", tone: "warning" },
  scheduled: { label: "Scheduled", tone: "info" },
  ended: { label: "Ended", tone: "neutral" },
};

/** Active freezes first, then those to come (soonest first), then past ones (latest first). */
const STATE_ORDER: Record<FreezeState, number> = { active: 0, scheduled: 1, ended: 2 };

/** The environment's content freezes: create, edit, end and delete them; active ones stand out. */
export function FreezeSection() {
  const workspace = useWorkspace();
  const freezes = useQuery(() =>
    convexQuery(api.freezes.list, { environmentId: workspace().environment._id }),
  );
  const end = useConvexMutation(api.freezes.end);
  const remove = useConvexMutation(api.freezes.remove);
  const confirm = createConfirm<Confirmation>();
  const now = createClock();
  const canWrite = () => workspace().permissions.includes("settings:write");
  const stateOf = (freeze: Freeze): FreezeState =>
    freezeActive(freeze, now()) ? "active" : freeze.startsAt > now() ? "scheduled" : "ended";
  const sorted = () =>
    [...freezes.data].sort(
      (a, b) =>
        STATE_ORDER[stateOf(a)] - STATE_ORDER[stateOf(b)] ||
        (stateOf(a) === "scheduled" ? a.startsAt - b.startsAt : b.startsAt - a.startsAt),
    );
  const modelNames = (freeze: Freeze) =>
    freeze.modelIds.length === 0
      ? "All models"
      : freeze.modelIds
          .map(
            (id) => workspace().snapshot.models.find((model) => model.id === id)?.displayName ?? id,
          )
          .join(", ");
  const stageNames = (freeze: Freeze) =>
    freeze.stages
      .map(
        (apiId) =>
          workspace().environment.stages.find((stage) => stage.apiId === apiId)?.displayName ??
          apiId,
      )
      .join(", ");

  const onEnd = async (freeze: Freeze) => {
    try {
      await end({ freezeId: freeze._id });
      toast("Freeze ended", { description: freeze.name });
    } catch (error) {
      toast("Couldn't end the freeze", { description: toAppError(error).message });
    }
  };
  const onDelete = async (freeze: Freeze) => {
    const confirmed = await confirm({
      title: `Delete ${freeze.name}?`,
      description:
        stateOf(freeze) === "active"
          ? "It stops blocking changes at once, and it's no longer listed here. The audit log keeps its history."
          : "It's no longer listed here. The audit log keeps its history.",
      action: "Delete freeze",
    });
    if (!confirmed) return;
    try {
      await remove({ freezeId: freeze._id });
      toast("Freeze deleted", { description: freeze.name });
    } catch (error) {
      toast("Couldn't delete the freeze", { description: toAppError(error).message });
    }
  };

  return (
    <SettingsSection
      id="content-freeze"
      title="Content freeze"
      description="Block editing, publishing or unpublishing for some models during a time window, like a launch or the holidays. Every way of changing content respects it; roles you exempt can override it with a reason that's audited."
      actions={
        <Show when={canWrite()} fallback={<ViewOnlyBadge permission="settings:write" />}>
          <FreezeDrawer />
        </Show>
      }
    >
      <Card flush>
        <Loading fallback={<RowsSkeleton />}>
          <Show
            when={freezes.data.length > 0}
            fallback={
              <EmptyState
                icon="snowflake"
                title="No freezes"
                description="Add one to stop changes going live during a launch, an audit or a holiday."
              />
            }
          >
            <div class={tableClasses.scroller}>
              <table class={tableClasses.table} aria-label="Content freezes">
                <thead class={tableClasses.head}>
                  <tr>
                    <th class={tableClasses.headCell}>Freeze</th>
                    <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>Blocks</th>
                    <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>When</th>
                    <th class={tableClasses.headCell}>
                      <span class="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <For each={sorted()}>
                    {(freeze) => (
                      <tr
                        class={`${tableClasses.row} ${stateOf(freeze) === "active" ? "bg-amber-50/70 dark:bg-amber-400/[0.06]" : ""}`}
                      >
                        <td class={`${tableClasses.cell} max-w-72`}>
                          <div class="flex items-center gap-2.5">
                            <span
                              class={`flex size-7 shrink-0 items-center justify-center rounded-md border ${
                                stateOf(freeze) === "active"
                                  ? "border-amber-300/70 bg-amber-100 text-amber-700 dark:border-amber-400/30 dark:bg-amber-400/15 dark:text-amber-300"
                                  : "border-line bg-canvas text-muted"
                              }`}
                            >
                              <Icon name="snowflake" class="size-3.5" />
                            </span>
                            <div class="flex min-w-0 flex-col">
                              <span class="flex items-center gap-2">
                                <span class="truncate font-medium">{freeze.name}</span>
                                <Badge tone={STATE_BADGES[stateOf(freeze)].tone}>
                                  {STATE_BADGES[stateOf(freeze)].label}
                                </Badge>
                              </span>
                              <span class="truncate text-xs text-muted" title={modelNames(freeze)}>
                                {modelNames(freeze)}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td class={`${tableClasses.cell} ${tableClasses.hideBelow.md}`}>
                          <div class="flex flex-col gap-0.5">
                            <span class="text-[0.8125rem]">
                              {freeze.actions
                                .map((action) => FREEZE_ACTION_LABELS[action])
                                .join(", ")}
                            </span>
                            <span class="text-xs text-muted">
                              {freeze.stages.length > 0
                                ? `To ${stageNames(freeze)}`
                                : "Every stage"}
                              <Show when={freeze.exemptRoleKeys.length > 0}>
                                {` · ${freeze.exemptRoleKeys.length === 1 ? "1 role" : `${freeze.exemptRoleKeys.length} roles`} can override`}
                              </Show>
                            </span>
                          </div>
                        </td>
                        <td
                          class={`${tableClasses.cell} whitespace-nowrap text-[0.8125rem] ${tableClasses.hideBelow.sm}`}
                        >
                          {formatFreezeTime(freeze.startsAt)}
                          <span class="text-muted"> → </span>
                          {freeze.endsAt === undefined
                            ? "until ended"
                            : formatFreezeTime(freeze.endsAt)}
                        </td>
                        <td class={`${tableClasses.cell} w-px`}>
                          <div class="flex items-center justify-end gap-1">
                            <Show when={canWrite() && stateOf(freeze) !== "ended"}>
                              <div class={REVEAL_ON_HOVER}>
                                <FreezeDrawer freeze={freeze} />
                              </div>
                            </Show>
                            <Show when={canWrite()}>
                              <RowMenu label={`Actions for freeze ${freeze.name}`}>
                                <Show when={stateOf(freeze) !== "ended"}>
                                  <MenuItem onSelect={() => void onEnd(freeze)}>
                                    <MenuItemIcon>
                                      <Icon name="check" class="size-4" />
                                    </MenuItemIcon>
                                    {stateOf(freeze) === "active" ? "End now" : "Cancel"}
                                  </MenuItem>
                                </Show>
                                <MenuItem
                                  destructive
                                  aria-label={`Delete freeze ${freeze.name}`}
                                  onSelect={() => void onDelete(freeze)}
                                >
                                  <MenuItemIcon>
                                    <Icon name="trash" class="size-4" />
                                  </MenuItemIcon>
                                  Delete freeze
                                </MenuItem>
                              </RowMenu>
                            </Show>
                          </div>
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </div>
          </Show>
        </Loading>
      </Card>
      <ConfirmDialog controller={confirm.controller} />
    </SettingsSection>
  );
}

interface FreezeValues extends Record<string, unknown> {
  name: string;
  actions: string[];
  modelIds: string[];
  stages: string[];
  startsAt: string | null;
  endsAt: string | null;
  exemptRoleKeys: string[];
}

const toIso = (time: number | undefined) =>
  time === undefined ? null : new Date(time).toISOString();

/** Adds a freeze, or edits `freeze`. */
function FreezeDrawer(props: { freeze?: Freeze }) {
  const workspace = useWorkspace();
  const create = useConvexMutation(api.freezes.create);
  const update = useConvexMutation(api.freezes.update);
  const roles = useQuery(() => convexQuery(api.roles.list, { projectId: workspace().project._id }));
  const [open, setOpen] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  const initialValues = (): FreezeValues => ({
    name: props.freeze?.name ?? "",
    actions: props.freeze?.actions ?? ["publish"],
    modelIds: props.freeze?.modelIds ?? [],
    stages: props.freeze?.stages ?? [],
    startsAt: toIso(props.freeze?.startsAt),
    endsAt: toIso(props.freeze?.endsAt),
    exemptRoleKeys: props.freeze?.exemptRoleKeys ?? [],
  });

  const form = createForm<FreezeValues>({
    defaultValues: initialValues(),
    onSubmit: async (values) => {
      const fields = {
        name: values.name,
        actions: FREEZE_ACTIONS.filter((action) => values.actions.includes(action)),
        modelIds: values.modelIds,
        stages: values.stages,
        exemptRoleKeys: values.exemptRoleKeys,
        ...(values.startsAt ? { startsAt: Date.parse(values.startsAt) } : {}),
        ...(values.endsAt ? { endsAt: Date.parse(values.endsAt) } : {}),
      };
      try {
        if (props.freeze) await update({ freezeId: props.freeze._id, ...fields });
        else await create({ environmentId: workspace().environment._id, ...fields });
        toast(props.freeze ? "Freeze saved" : "Freeze added", { description: values.name });
        setOpen(false);
      } catch (cause) {
        const appError = toAppError(cause);
        const fieldErrors = fieldErrorsOf(appError);
        form.setErrors(fieldErrors);
        setError(Object.keys(fieldErrors).length > 0 ? null : appError.message);
      }
    },
  });

  return (
    <FormDrawer
      trigger={props.freeze ? "Edit" : "Add freeze"}
      triggerLabel={props.freeze ? `Edit freeze ${props.freeze.name}` : undefined}
      triggerVariant={props.freeze ? "ghost" : "solid"}
      triggerSize={props.freeze ? "sm" : "md"}
      title={props.freeze ? `Edit ${props.freeze.name}` : "Add content freeze"}
      description="While it's in force, the blocked changes are refused everywhere: the Studio, the APIs, imports and scheduled publishing."
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          form.reset(initialValues());
          setError(null);
        }
        setOpen(next);
      }}
      onSubmit={() => void form.submit()}
      submitLabel={props.freeze ? "Save freeze" : "Add freeze"}
      submitting={form.isSubmitting()}
    >
      <FormGroup title="Freeze">
        <TextField
          label="Name"
          placeholder="Launch freeze"
          value={form.values().name}
          error={form.errors().name}
          onValueChange={(value) => form.setValue("name", value)}
        />
        <MultiSelectField
          label="Block"
          options={FREEZE_ACTIONS.map((action: FreezeAction) => ({
            value: action,
            label:
              action === "edit"
                ? "Editing drafts (create, edit, delete)"
                : FREEZE_ACTION_LABELS[action],
          }))}
          value={form.values().actions}
          error={form.errors().actions}
          onValueChange={(value) => form.setValue("actions", value)}
        />
        <MultiSelectField
          label="Models"
          description="Leave empty to freeze every model."
          placeholder="Every model"
          options={workspace()
            .snapshot.models.filter((model) => model.kind !== "component")
            .map((model) => ({ value: model.id, label: model.displayName }))}
          value={form.values().modelIds}
          error={form.errors().modelIds}
          onValueChange={(value) => form.setValue("modelIds", value)}
        />
        <MultiSelectField
          label="Stages"
          description="Publishing to and unpublishing from these stages only. Leave empty for every stage."
          placeholder="Every stage"
          options={workspace()
            .environment.stages.filter((stage) => stage.apiId !== "DRAFT")
            .map((stage) => ({ value: stage.apiId, label: stage.displayName }))}
          value={form.values().stages}
          error={form.errors().stages}
          onValueChange={(value) => form.setValue("stages", value)}
        />
      </FormGroup>
      <FormGroup title="When" description="In your time zone.">
        <DateTimeField
          label="Starts"
          description="Leave empty to start now."
          value={form.values().startsAt}
          error={form.errors().startsAt}
          onValueChange={(value) => form.setValue("startsAt", value)}
        />
        <DateTimeField
          label="Ends"
          description="Leave empty to keep it until someone ends it."
          value={form.values().endsAt}
          error={form.errors().endsAt}
          onValueChange={(value) => form.setValue("endsAt", value)}
        />
      </FormGroup>
      <FormGroup
        title="Exceptions"
        description="Members with these roles may override the freeze. They're asked why, and the reason and their changes go into the audit log."
      >
        <Loading fallback={null}>
          <MultiSelectField
            label="Roles that can override"
            placeholder="Nobody"
            options={roles.data.map((role) => ({ value: role.key, label: role.name }))}
            value={form.values().exemptRoleKeys}
            error={form.errors().exemptRoleKeys}
            onValueChange={(value) => form.setValue("exemptRoleKeys", value)}
          />
        </Loading>
      </FormGroup>
      <FormError message={error()} />
    </FormDrawer>
  );
}
