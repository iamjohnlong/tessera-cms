import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { PERMISSIONS } from "@tessera-cms/core";
import {
  Badge,
  Card,
  CheckboxControl,
  FormDrawer,
  Icon,
  TextField,
  tableClasses,
} from "@tessera-cms/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { MenuItem, MenuItemIcon } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { StageBadge, StageDot } from "~/components/stages/stageParts";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api, type Id } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { permissionDescription, permissionLabel, roleText } from "~/lib/permissionText";
import { useWorkspace } from "~/lib/workspace";
import {
  type Confirmation,
  ConfirmDialog,
  FormError,
  REVEAL_ON_HOVER,
  RowMenu,
  RowsSkeleton,
  SettingsSection,
  ViewOnlyBadge,
} from "./parts";
import { RoleAccessDrawer, RoleAccessSummary } from "./RoleAccess";

interface Role {
  _id: Id<"roles">;
  name: string;
  system: boolean;
  permissions: string[];
  /** The stages a custom role may publish into; absent: every stage. */
  publishStages?: string[];
  memberCount: number;
}

/** Roles and what they allow; members:manage holders create and edit custom roles. */
export function RolesSection() {
  const workspace = useWorkspace();
  return (
    <SettingsSection
      id="roles"
      title={t("common.roles")}
      description={t("rolesSection.systemRolesAreFixedCustomRoles")}
      actions={
        <Show
          when={workspace().permissions.includes("members:manage")}
          fallback={<ViewOnlyBadge permission="members:manage" />}
        >
          <RoleDrawer />
        </Show>
      }
    >
      <Card flush>
        <Loading fallback={<RowsSkeleton rows={6} />}>
          <RolesTable />
        </Loading>
      </Card>
    </SettingsSection>
  );
}

function RolesTable() {
  const workspace = useWorkspace();
  const roles = useQuery(() => convexQuery(api.roles.list, { projectId: workspace().project._id }));
  const remove = useConvexMutation(api.roles.remove);
  const confirm = createConfirm<Confirmation>();
  const holds = (permission: string) => workspace().permissions.some((held) => held === permission);

  const onRemove = async (role: Role) => {
    const confirmed = await confirm({
      title: t("rolesSection.delete", { name: roleText(role.name) }),
      description: t("rolesSection.onlyARoleNoMemberOr"),
      action: t("rolesSection.deleteRole"),
    });
    if (!confirmed) return;
    try {
      await remove({ roleId: role._id });
      toast(t("rolesSection.roleDeleted"), { description: roleText(role.name) });
    } catch (error) {
      toast(t("rolesSection.couldntDeleteTheRole"), { description: toAppError(error).message });
    }
  };

  return (
    <div class={tableClasses.scroller}>
      <table class={tableClasses.table} aria-label={t("common.roles")}>
        <thead class={tableClasses.head}>
          <tr>
            <th class={tableClasses.headCell}>{t("common.role")}</th>
            <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>
              {t("common.permissions")}
            </th>
            <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>
              {t("common.members")}
            </th>
            <th class={tableClasses.headCell}>
              <span class="sr-only">{t("common.actions")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <For each={roles.data} keyed={(role) => role._id}>
            {(role) => {
              const labels = () =>
                PERMISSIONS.filter((permission) => role().permissions.includes(permission))
                  .map((permission) => permissionLabel(permission))
                  .join(", ");
              return (
                <tr class={tableClasses.row}>
                  <td class={`${tableClasses.cell} min-w-32 wrap-anywhere`}>
                    <div class="flex items-center gap-2.5">
                      <span class="flex size-7 shrink-0 items-center justify-center rounded-md border border-line bg-canvas text-muted">
                        <Icon name="shield" class="size-3.5" />
                      </span>
                      <span class="font-medium">{roleText(role().name)}</span>
                      <Show when={role().system}>
                        <Badge>{t("common.system")}</Badge>
                      </Show>
                    </div>
                  </td>
                  <td class={`${tableClasses.cell} ${tableClasses.hideBelow.md}`}>
                    <div class="flex flex-col gap-0.5">
                      <span class="text-[0.8125rem]">
                        {role().permissions.length === PERMISSIONS.length
                          ? t("rolesSection.allPermissions")
                          : t("rolesSection.ofPermissions", {
                              count: role().permissions.length,
                              count2: PERMISSIONS.length,
                            })}
                      </span>
                      <span class="line-clamp-1 max-w-md text-xs text-muted" title={labels()}>
                        {labels()}
                      </span>
                      <Show when={role().publishStages}>
                        {(stages) => (
                          <span class="inline-flex flex-wrap items-center gap-1 text-xs text-muted">
                            {t("rolesSection.publishesOnlyTo")}
                            <For each={stages()}>{(stage) => <StageBadge apiId={stage} />}</For>
                          </span>
                        )}
                      </Show>
                      {/* Content permissions: content rules and field access (RoleAccess.tsx). */}
                      <RoleAccessSummary role={role()} />
                    </div>
                  </td>
                  <td
                    class={`${tableClasses.cell} text-[0.8125rem] whitespace-nowrap text-muted ${tableClasses.hideBelow.sm}`}
                  >
                    <span class="inline-flex items-center gap-1.5">
                      <Icon name="users" class="size-3.5" />
                      {role().memberCount}
                    </span>
                  </td>
                  <td class={`${tableClasses.cell} w-px`}>
                    <Show
                      when={
                        holds("members:manage") && !role().system && role().permissions.every(holds)
                      }
                    >
                      <div class="flex items-center justify-end gap-1">
                        <div class={`flex items-center gap-1 ${REVEAL_ON_HOVER}`}>
                          <RoleDrawer role={role()} />
                          <RoleAccessDrawer role={role()} />
                        </div>
                        <RowMenu
                          label={t("rolesSection.actionsForRole", { name: roleText(role().name) })}
                        >
                          <MenuItem
                            destructive
                            aria-label={t("rolesSection.deleteRole2", {
                              name: roleText(role().name),
                            })}
                            onSelect={() => void onRemove(role())}
                          >
                            <MenuItemIcon>
                              <Icon name="trash" class="size-4" />
                            </MenuItemIcon>
                            {t("rolesSection.deleteRole")}
                          </MenuItem>
                        </RowMenu>
                      </div>
                    </Show>
                  </td>
                </tr>
              );
            }}
          </For>
        </tbody>
      </table>
      <ConfirmDialog controller={confirm.controller} />
    </div>
  );
}

interface RoleFormValues extends Record<string, unknown> {
  name: string;
  permissions: string[];
  /** Stages: the stages it may publish to, or null for every stage. */
  publishStages: string[] | null;
}

function RoleDrawer(props: { role?: Role }) {
  const workspace = useWorkspace();
  const create = useConvexMutation(api.roles.create);
  const update = useConvexMutation(api.roles.update);
  const [open, setOpen] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const initial = (): RoleFormValues => ({
    name: props.role?.name ?? "",
    permissions: props.role ? [...props.role.permissions] : ["content:read"],
    publishStages: props.role?.publishStages ? [...props.role.publishStages] : null,
  });
  // Stages are matched by apiId in every environment; this one's offer the choices.
  const publishableStages = () =>
    workspace().environment.stages.filter((stage) => stage.apiId !== "DRAFT");
  const holds = (permission: string) => workspace().permissions.some((held) => held === permission);

  const form = createForm<RoleFormValues>({
    defaultValues: initial(),
    onSubmit: async (values) => {
      const { publishStages, ...rest } = values;
      const input = { ...rest, ...(publishStages ? { publishStages } : {}) };
      try {
        if (props.role) {
          await update({ roleId: props.role._id, ...input });
          toast(t("rolesSection.roleSaved"), { description: values.name });
        } else {
          await create({ projectId: workspace().project._id, ...input });
          toast(t("rolesSection.roleCreated"), { description: values.name });
        }
        setOpen(false);
      } catch (cause) {
        const appError = toAppError(cause);
        const fieldErrors = fieldErrorsOf(appError);
        form.setErrors(fieldErrors);
        setError(Object.keys(fieldErrors).length > 0 ? null : appError.message);
      }
    },
  });
  const toggle = (permission: string, checked: boolean) => {
    const current = form.values().permissions.filter((p) => p !== permission);
    form.setValue("permissions", checked ? [...current, permission] : current);
  };

  return (
    <FormDrawer
      trigger={props.role ? t("common.edit") : t("rolesSection.createRole")}
      triggerLabel={
        props.role ? t("rolesSection.editRole", { name: roleText(props.role.name) }) : undefined
      }
      triggerVariant={props.role ? "ghost" : "solid"}
      triggerSize={props.role ? "sm" : "md"}
      title={
        props.role
          ? t("rolesSection.edit", { name: roleText(props.role.name) })
          : t("rolesSection.createARole")
      }
      description={t("rolesSection.membersWithThisRoleCanDo")}
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          form.reset(initial());
          setError(null);
        }
        setOpen(next);
      }}
      onSubmit={() => void form.submit()}
      submitLabel={props.role ? t("rolesSection.saveRole") : t("rolesSection.createRole")}
      submitting={form.isSubmitting()}
    >
      <TextField
        label={t("common.name")}
        placeholder={t("rolesSection.translator")}
        value={form.values().name}
        error={form.errors().name}
        onValueChange={(value) => form.setValue("name", value)}
      />
      <fieldset class="m-0 flex min-w-0 flex-col border-0 p-0">
        <legend class="mb-2 p-0 text-[0.8125rem] font-medium">
          <Trans
            message="rolesSection.permissionsOf"
            values={{ count: form.values().permissions.length, count2: PERMISSIONS.length }}
            tags={{
              span: (children) => <span class="ms-1.5 font-normal text-muted">{children}</span>,
            }}
          />
        </legend>
        <div class="flex flex-col divide-y divide-line rounded-lg border border-line">
          <For each={PERMISSIONS}>
            {(permission) => (
              <div class="flex items-start gap-3 px-3 py-2.5">
                <div class="pt-0.5">
                  <CheckboxControl
                    label={permissionLabel(permission)}
                    checked={form.values().permissions.includes(permission)}
                    // Every role reads content; nobody grants what they don't hold.
                    disabled={permission === "content:read" || !holds(permission)}
                    onCheckedChange={(checked) => toggle(permission, checked)}
                  />
                </div>
                <div class="flex min-w-0 flex-col gap-0.5">
                  <span class="text-sm">{permissionLabel(permission)}</span>
                  <span class="text-xs text-muted">
                    {permission === "content:read"
                      ? t("rolesSection.everyRoleCanReadContent")
                      : holds(permission)
                        ? permissionDescription(permission)
                        : t("rolesSection.youDontHaveThisPermissionSo")}
                  </span>
                </div>
              </div>
            )}
          </For>
        </div>
      </fieldset>
      <Show when={form.values().permissions.includes("content:publish")}>
        <fieldset class="m-0 flex min-w-0 flex-col border-0 p-0">
          <legend class="mb-2 p-0 text-[0.8125rem] font-medium">{t("common.publishTo")}</legend>
          <div class="flex flex-col divide-y divide-line rounded-lg border border-line">
            <div class="flex items-start gap-3 px-3 py-2.5">
              <div class="pt-0.5">
                <CheckboxControl
                  label={t("common.everyStage")}
                  checked={form.values().publishStages === null}
                  onCheckedChange={(checked) =>
                    form.setValue(
                      "publishStages",
                      checked ? null : publishableStages().map((stage) => stage.apiId),
                    )
                  }
                />
              </div>
              <div class="flex min-w-0 flex-col gap-0.5">
                <span class="text-sm">{t("common.everyStage")}</span>
                <span class="text-xs text-muted">
                  {t("rolesSection.untickToLimitPublishingAndUnpublishing")}
                </span>
              </div>
            </div>
            <Show when={form.values().publishStages}>
              {(chosen) => (
                <For each={publishableStages()}>
                  {(stage) => (
                    <div class="flex items-center gap-3 px-3 py-2.5 ps-10">
                      <CheckboxControl
                        label={t("rolesSection.publishTo", { displayName: stage.displayName })}
                        checked={chosen().includes(stage.apiId)}
                        onCheckedChange={(checked) => {
                          const others = chosen().filter((apiId) => apiId !== stage.apiId);
                          form.setValue(
                            "publishStages",
                            checked ? [...others, stage.apiId] : others,
                          );
                        }}
                      />
                      <span class="inline-flex items-center gap-2 text-sm">
                        <StageDot color={stage.color} />
                        {stage.displayName}
                      </span>
                      <span class="ms-auto font-mono text-xs text-muted">{stage.apiId}</span>
                    </div>
                  )}
                </For>
              )}
            </Show>
          </div>
        </fieldset>
      </Show>
      <FormError message={error()} />
    </FormDrawer>
  );
}
