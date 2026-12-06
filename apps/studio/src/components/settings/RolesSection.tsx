import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { PERMISSION_INFO, PERMISSIONS } from "@tessera/core";
import { Badge, Button, CheckboxControl, FormDrawer, TextField, tableClasses } from "@tessera/ui";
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
import { createSignal, For, Loading, Show } from "solid-js";
import { Spinner } from "~/components/Spinner";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";

interface Role {
  _id: Id<"roles">;
  name: string;
  system: boolean;
  permissions: string[];
  memberCount: number;
}

/** Roles and what they allow; members:manage holders create and edit custom roles. */
export function RolesSection() {
  const workspace = useWorkspace();
  const roles = useQuery(() => convexQuery(api.roles.list, { projectId: workspace().project._id }));
  const remove = useConvexMutation(api.roles.remove);
  const confirmRemove = createConfirm<{ name: string }>();
  const holds = (permission: string) => workspace().permissions.some((held) => held === permission);

  const onRemove = async (role: Role) => {
    if (!(await confirmRemove({ name: role.name }))) return;
    try {
      await remove({ roleId: role._id });
      toast("Role deleted", { description: role.name });
    } catch (error) {
      toast("Couldn't delete the role", { description: toAppError(error).message });
    }
  };

  return (
    <section class="flex flex-col gap-4" aria-labelledby="roles-heading">
      <div class="flex items-center justify-between gap-4">
        <div>
          <h2 id="roles-heading" class="text-lg font-semibold">
            Roles
          </h2>
          <p class="text-sm text-muted">
            System roles are fixed. Custom roles hold any permissions you have yourself, and
            changing one changes what its members can do at once.
          </p>
        </div>
        <RoleDrawer />
      </div>
      <Loading fallback={<Spinner />}>
        <table class={tableClasses.table} aria-label="Roles">
          <thead class={tableClasses.head}>
            <tr>
              <th class={tableClasses.headCell}>Role</th>
              <th class={tableClasses.headCell}>Permissions</th>
              <th class={tableClasses.headCell}>Members</th>
              <th class={tableClasses.headCell}>
                <span class="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <For each={roles.data} keyed={(role) => role._id}>
              {(role) => (
                <tr class={tableClasses.row}>
                  <td class={tableClasses.cell}>
                    <div class="flex items-center gap-2">
                      {role().name}
                      <Show when={role().system}>
                        <Badge>system</Badge>
                      </Show>
                    </div>
                  </td>
                  <td class={`${tableClasses.cell} text-muted`}>
                    {PERMISSIONS.filter((permission) => role().permissions.includes(permission))
                      .map((permission) => PERMISSION_INFO[permission].label)
                      .join(", ")}
                  </td>
                  <td class={`${tableClasses.cell} text-muted`}>{role().memberCount}</td>
                  <td class={`${tableClasses.cell} text-right`}>
                    <Show when={!role().system && role().permissions.every(holds)}>
                      <div class="flex justify-end gap-2">
                        <RoleDrawer role={role()} />
                        <Button
                          variant="outline"
                          aria-label={`Delete role ${role().name}`}
                          onClick={() => void onRemove(role())}
                        >
                          Delete
                        </Button>
                      </div>
                    </Show>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Loading>
      <AlertDialog controller={confirmRemove.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<{ name: string }>>
          {(state) => (
            <div class="flex flex-col gap-4">
              <AlertDialogTitle class="text-lg font-semibold">
                Delete {state.payload?.name}?
              </AlertDialogTitle>
              <AlertDialogDescription class="text-sm text-muted">
                Only a role no member or invitation uses can be deleted.
              </AlertDialogDescription>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose data-variant="destructive" value="confirm">
                  Delete role
                </AlertDialogClose>
              </div>
            </div>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

interface RoleFormValues extends Record<string, unknown> {
  name: string;
  permissions: string[];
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
  });
  const holds = (permission: string) => workspace().permissions.some((held) => held === permission);

  const form = createForm<RoleFormValues>({
    defaultValues: initial(),
    onSubmit: async (values) => {
      try {
        if (props.role) {
          await update({ roleId: props.role._id, ...values });
          toast("Role saved", { description: values.name });
        } else {
          await create({ projectId: workspace().project._id, ...values });
          toast("Role created", { description: values.name });
        }
        setOpen(false);
      } catch (cause) {
        setError(toAppError(cause).message);
      }
    },
  });
  const toggle = (permission: string, checked: boolean) => {
    const current = form.values().permissions.filter((p) => p !== permission);
    form.setValue("permissions", checked ? [...current, permission] : current);
  };

  return (
    <FormDrawer
      trigger={props.role ? "Edit" : "Create role"}
      triggerLabel={props.role ? `Edit role ${props.role.name}` : undefined}
      triggerVariant={props.role ? "outline" : "solid"}
      title={props.role ? `Edit ${props.role.name}` : "Create a role"}
      description="Members with this role can do what you tick, in every environment."
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          form.reset(initial());
          setError(null);
        }
        setOpen(next);
      }}
      onSubmit={() => void form.submit()}
      submitLabel={props.role ? "Save role" : "Create role"}
      submitting={form.isSubmitting()}
    >
      <TextField
        label="Name"
        value={form.values().name}
        onValueChange={(value) => form.setValue("name", value)}
      />
      <fieldset class="flex flex-col gap-3">
        <legend class="mb-3 text-sm font-medium">Permissions</legend>
        <For each={PERMISSIONS}>
          {(permission) => (
            <div class="flex items-start gap-3">
              <div class="pt-0.5">
                <CheckboxControl
                  label={PERMISSION_INFO[permission].label}
                  checked={form.values().permissions.includes(permission)}
                  // Every role reads content; nobody grants what they don't hold.
                  disabled={permission === "content:read" || !holds(permission)}
                  onCheckedChange={(checked) => toggle(permission, checked)}
                />
              </div>
              <div class="flex flex-col">
                <span class="text-sm">{PERMISSION_INFO[permission].label}</span>
                <span class="text-xs text-muted">
                  {permission === "content:read"
                    ? "Every role can read content."
                    : holds(permission)
                      ? PERMISSION_INFO[permission].description
                      : "You don't have this permission, so you can't give it."}
                </span>
              </div>
            </div>
          )}
        </For>
      </fieldset>
      <Show when={error()}>
        <p role="alert" class="text-xs text-red-600">
          {error()}
        </p>
      </Show>
    </FormDrawer>
  );
}
