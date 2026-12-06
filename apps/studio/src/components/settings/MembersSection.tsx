import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { Badge, Button, FormDrawer, SelectField, TextField, tableClasses } from "@tessera/ui";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm,
} from "@ui-sdk/solid/alert-dialog";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { Spinner } from "~/components/Spinner";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";

interface InviteLink {
  url: string;
  email: string | null;
  roleName: string;
}

/** Roles the caller may hand out: those whose every permission they hold themselves. */
function useGrantableRoles() {
  const workspace = useWorkspace();
  const roles = useQuery(() => convexQuery(api.roles.list, { projectId: workspace().project._id }));
  return () =>
    roles.data.filter((role) =>
      role.permissions.every((permission) =>
        workspace().permissions.some((held) => held === permission),
      ),
    );
}

export function MembersSection() {
  const workspace = useWorkspace();
  const projectId = () => workspace().project._id;
  const canManage = () => workspace().permissions.includes("members:manage");
  const members = useQuery(() => convexQuery(api.members.list, { projectId: projectId() }));
  const me = useQuery(() => convexQuery(api.instance.me, {}));
  const grantable = useGrantableRoles();
  const changeRole = useConvexMutation(api.members.changeRole);
  const removeMember = useConvexMutation(api.members.remove);
  const confirmRemove = createConfirm<{ name: string; leaving: boolean }>();
  const [link, setLink] = createSignal<InviteLink | null>(null);

  const onChangeRole = async (userId: string, roleId: Id<"roles">) => {
    try {
      await changeRole({ projectId: projectId(), userId, roleId });
      toast("Role changed");
    } catch (error) {
      toast("Couldn't change the role", { description: toAppError(error).message });
    }
  };
  const onRemove = async (userId: string, name: string) => {
    const leaving = userId === me.data.userId;
    if (!(await confirmRemove({ name, leaving }))) return;
    try {
      await removeMember({ projectId: projectId(), userId });
      toast(leaving ? "You left the project" : "Member removed", { description: name });
    } catch (error) {
      toast("Couldn't remove the member", { description: toAppError(error).message });
    }
  };

  return (
    <section class="flex flex-col gap-4" aria-labelledby="members-heading">
      <div class="flex items-center justify-between gap-4">
        <div>
          <h2 id="members-heading" class="text-lg font-semibold">
            Members
          </h2>
          <p class="text-sm text-muted">
            People in this project. Their role decides what they can do in every environment.
          </p>
        </div>
        <Show when={canManage()}>
          <InviteDrawer onCreated={setLink} />
        </Show>
      </div>
      <Loading fallback={<Spinner />}>
        <table class={tableClasses.table} aria-label="Members">
          <thead class={tableClasses.head}>
            <tr>
              <th class={tableClasses.headCell}>Username</th>
              <th class={tableClasses.headCell}>Role</th>
              <th class={tableClasses.headCell}>Joined</th>
              <th class={tableClasses.headCell}>
                <span class="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <For each={members.data} keyed={(member) => member.userId}>
              {(member) => {
                const name = () => member().username ?? "Unknown user";
                const isMe = () => member().userId === me.data.userId;
                // A member can be managed when the caller holds everything their role grants.
                const manageable = () =>
                  canManage() && grantable().some((role) => role._id === member().roleId);
                return (
                  <tr class={tableClasses.row}>
                    <td class={tableClasses.cell}>
                      {name()}
                      <Show when={isMe()}>
                        <span class="ml-2">
                          <Badge>you</Badge>
                        </span>
                      </Show>
                    </td>
                    <td class={tableClasses.cell}>
                      <Show when={manageable()} fallback={member().roleName}>
                        <Select<string>
                          value={member().roleId}
                          onValueChange={(value) => {
                            const roleId = grantable().find((role) => role._id === value)?._id;
                            if (roleId && roleId !== member().roleId) {
                              void onChangeRole(member().userId, roleId);
                            }
                          }}
                          itemToLabel={(id) =>
                            grantable().find((role) => role._id === id)?.name ?? member().roleName
                          }
                        >
                          <SelectTrigger aria-label={`Role of ${name()}`} class="h-8 min-w-36">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <For each={grantable()} keyed={(role) => role._id}>
                              {(role) => <SelectItem value={role()._id}>{role().name}</SelectItem>}
                            </For>
                          </SelectContent>
                        </Select>
                      </Show>
                    </td>
                    <td class={`${tableClasses.cell} text-muted`}>
                      {new Date(member().joinedAt).toLocaleDateString()}
                    </td>
                    <td class={`${tableClasses.cell} text-right`}>
                      <Show when={isMe() || manageable()}>
                        <Button
                          variant="outline"
                          aria-label={isMe() ? "Leave the project" : `Remove ${name()}`}
                          onClick={() => void onRemove(member().userId, name())}
                        >
                          {isMe() ? "Leave" : "Remove"}
                        </Button>
                      </Show>
                    </td>
                  </tr>
                );
              }}
            </For>
          </tbody>
        </table>
      </Loading>
      <Show when={canManage()}>
        <Loading fallback={<Spinner />}>
          <PendingInvitations />
        </Loading>
      </Show>
      <InviteLinkDialog link={link()} onClose={() => setLink(null)} />
      <AlertDialog controller={confirmRemove.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<{ name: string; leaving: boolean }>>
          {(state) => (
            <div class="flex flex-col gap-4">
              <AlertDialogTitle class="text-lg font-semibold">
                {state.payload?.leaving ? "Leave this project?" : `Remove ${state.payload?.name}?`}
              </AlertDialogTitle>
              <AlertDialogDescription class="text-sm text-muted">
                {state.payload?.leaving
                  ? "You lose access until someone invites you again."
                  : "They lose access to this project at once. Their content stays."}
              </AlertDialogDescription>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose data-variant="destructive" value="confirm">
                  {state.payload?.leaving ? "Leave" : "Remove"}
                </AlertDialogClose>
              </div>
            </div>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function PendingInvitations() {
  const workspace = useWorkspace();
  const invitations = useQuery(() =>
    convexQuery(api.invitations.list, { projectId: workspace().project._id }),
  );
  const revoke = useConvexMutation(api.invitations.revoke);
  return (
    <Show when={invitations.data.length > 0}>
      <table class={tableClasses.table} aria-label="Pending invitations">
        <thead class={tableClasses.head}>
          <tr>
            <th class={tableClasses.headCell}>Invitation</th>
            <th class={tableClasses.headCell}>Role</th>
            <th class={tableClasses.headCell}>Invited by</th>
            <th class={tableClasses.headCell}>Expires</th>
            <th class={tableClasses.headCell}>
              <span class="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <For each={invitations.data} keyed={(invitation) => invitation._id}>
            {(invitation) => {
              const expired = () => invitation().expiresAt <= Date.now();
              const label = () => invitation().email ?? "Link";
              return (
                <tr class={tableClasses.row}>
                  <td class={tableClasses.cell}>{label()}</td>
                  <td class={tableClasses.cell}>{invitation().roleName}</td>
                  <td class={`${tableClasses.cell} text-muted`}>{invitation().invitedBy ?? "—"}</td>
                  <td class={`${tableClasses.cell} text-muted`}>
                    <Show when={!expired()} fallback={<Badge tone="warning">expired</Badge>}>
                      {new Date(invitation().expiresAt).toLocaleDateString()}
                    </Show>
                  </td>
                  <td class={`${tableClasses.cell} text-right`}>
                    <Button
                      variant="outline"
                      aria-label={`Revoke the invitation for ${label()}`}
                      onClick={() =>
                        void revoke({ invitationId: invitation()._id })
                          .then(() => toast("Invitation revoked"))
                          .catch((error) =>
                            toast("Couldn't revoke the invitation", {
                              description: toAppError(error).message,
                            }),
                          )
                      }
                    >
                      Revoke
                    </Button>
                  </td>
                </tr>
              );
            }}
          </For>
        </tbody>
      </table>
    </Show>
  );
}

interface InviteFormValues extends Record<string, unknown> {
  email: string;
  roleId: string;
}

function InviteDrawer(props: { onCreated: (link: InviteLink) => void }) {
  const workspace = useWorkspace();
  const grantable = useGrantableRoles();
  const create = useConvexMutation(api.invitations.create);
  const [open, setOpen] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const empty = (): InviteFormValues => ({ email: "", roleId: "" });

  const form = createForm<InviteFormValues>({
    defaultValues: empty(),
    onSubmit: async (values) => {
      const role = grantable().find((candidate) => candidate._id === values.roleId);
      if (!role) {
        setError("Choose a role.");
        return;
      }
      try {
        const email = values.email.trim();
        const { secret } = await create({
          projectId: workspace().project._id,
          roleId: role._id,
          ...(email ? { email } : {}),
        });
        setOpen(false);
        props.onCreated({
          url: `${window.location.origin}/invite/${secret}`,
          email: email || null,
          roleName: role.name,
        });
      } catch (cause) {
        setError(toAppError(cause).message);
      }
    },
  });

  return (
    <FormDrawer
      trigger="Invite people"
      title="Invite to the project"
      description={`Creates a link that adds one person to ${workspace().project.name}. It works once and expires in 7 days.`}
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          form.reset(empty());
          setError(null);
        }
        setOpen(next);
      }}
      onSubmit={() => void form.submit()}
      submitLabel="Create invitation"
      submitting={form.isSubmitting()}
    >
      <TextField
        label="Email (optional)"
        description="Who the link is for; you can send it by email next."
        type="email"
        value={form.values().email}
        onValueChange={(value) => form.setValue("email", value)}
      />
      <Loading fallback={<Spinner />}>
        <SelectField
          label="Role"
          options={grantable().map((role) => ({ value: role._id, label: role.name }))}
          value={form.values().roleId || null}
          onValueChange={(value) => form.setValue("roleId", value ?? "")}
        />
      </Loading>
      <Show when={error()}>
        <p role="alert" class="text-xs text-red-600">
          {error()}
        </p>
      </Show>
    </FormDrawer>
  );
}

function InviteLinkDialog(props: { link: InviteLink | null; onClose: () => void }) {
  const workspace = useWorkspace();
  const mailto = (link: InviteLink) => {
    const subject = `Join ${workspace().project.name} on Tessera`;
    const body = `You're invited to ${workspace().project.name} as ${link.roleName}. Open this link to join (it works once, for 7 days):\n\n${link.url}`;
    return `mailto:${encodeURIComponent(link.email ?? "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };
  return (
    <Dialog open={props.link !== null} onOpenChange={(open) => !open && props.onClose()}>
      <DialogBackdrop />
      <DialogContent class="w-full max-w-lg">
        <Show when={props.link}>
          {(link) => (
            <div class="flex flex-col gap-4">
              <DialogTitle class="text-lg font-semibold">Share the invitation</DialogTitle>
              <DialogDescription class="text-sm text-muted">
                Whoever opens this link and signs in joins as {link().roleName}. It's shown only
                now; revoke it under Members if it goes to the wrong person.
              </DialogDescription>
              <code class="block rounded-md border border-line p-3 font-mono text-xs break-all select-all">
                {link().url}
              </code>
              <div class="flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    void navigator.clipboard.writeText(link().url);
                    toast("Link copied");
                  }}
                >
                  Copy link
                </Button>
                <Show when={link().email}>
                  <a
                    class="inline-flex items-center rounded-md border border-line px-3 text-sm"
                    href={mailto(link())}
                  >
                    Send by email
                  </a>
                </Show>
                <DialogClose data-variant="solid">Done</DialogClose>
              </div>
            </div>
          )}
        </Show>
      </DialogContent>
    </Dialog>
  );
}
