import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import {
  Avatar,
  Badge,
  Button,
  Card,
  FormDrawer,
  Icon,
  RelativeTime,
  SelectField,
  SwitchField,
  TextField,
  tableClasses,
} from "@tessera/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { MenuItem, MenuItemIcon } from "@ui-sdk/solid/menu";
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
import {
  type Confirmation,
  ConfirmDialog,
  FormError,
  RowMenu,
  RowsSkeleton,
  SettingsSection,
  ViewOnlyBadge,
} from "./parts";

interface InviteLink {
  url: string;
  email: string | null;
  roleName: string;
  /** The link was emailed to `email` (convex/invitations.ts, lib/email.ts). */
  emailed: boolean;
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
  const canManage = () => workspace().permissions.includes("members:manage");
  const [link, setLink] = createSignal<InviteLink | null>(null);

  return (
    <SettingsSection
      id="members"
      title="Members"
      description="People in this project. Their role decides what they can do in every environment."
      actions={
        <Show when={canManage()} fallback={<ViewOnlyBadge permission="members:manage" />}>
          {/* Waits for whether email is set up: the drawer offers to send the invitation. */}
          <Loading>
            <InviteDrawer onCreated={setLink} />
          </Loading>
        </Show>
      }
    >
      <Card flush>
        <Loading fallback={<RowsSkeleton />}>
          <MembersTable />
        </Loading>
      </Card>
      <Show when={canManage()}>
        <Loading>
          <PendingInvitations />
        </Loading>
      </Show>
      <InviteLinkDialog link={link()} onClose={() => setLink(null)} />
    </SettingsSection>
  );
}

function MembersTable() {
  const workspace = useWorkspace();
  const projectId = () => workspace().project._id;
  const canManage = () => workspace().permissions.includes("members:manage");
  const members = useQuery(() => convexQuery(api.members.list, { projectId: projectId() }));
  const me = useQuery(() => convexQuery(api.instance.me, {}));
  const grantable = useGrantableRoles();
  const changeRole = useConvexMutation(api.members.changeRole);
  const removeMember = useConvexMutation(api.members.remove);
  const confirm = createConfirm<Confirmation>();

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
    const confirmed = await confirm(
      leaving
        ? {
            title: "Leave this project?",
            description: "You lose access until someone invites you again.",
            action: "Leave",
          }
        : {
            title: `Remove ${name}?`,
            description: "They lose access to this project at once. Their content stays.",
            action: "Remove",
          },
    );
    if (!confirmed) return;
    try {
      await removeMember({ projectId: projectId(), userId });
      toast(leaving ? "You left the project" : "Member removed", { description: name });
    } catch (error) {
      toast("Couldn't remove the member", { description: toAppError(error).message });
    }
  };

  return (
    <div class={tableClasses.scroller}>
      <table class={tableClasses.table} aria-label="Members">
        <thead class={tableClasses.head}>
          <tr>
            <th class={tableClasses.headCell}>Member</th>
            <th class={tableClasses.headCell}>Role</th>
            <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>Joined</th>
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
                    <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <Avatar name={name()} size="md" />
                      <span class="font-medium wrap-anywhere">{name()}</span>
                      <Show when={isMe()}>
                        <Badge>You</Badge>
                      </Show>
                    </div>
                  </td>
                  <td class={tableClasses.cell}>
                    <Show
                      when={manageable()}
                      fallback={<span class="text-[0.8125rem]">{member().roleName}</span>}
                    >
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
                        <SelectTrigger aria-label={`Role of ${name()}`} class="h-8 min-w-32">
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
                  <td
                    class={`${tableClasses.cell} text-[0.8125rem] text-muted ${tableClasses.hideBelow.sm}`}
                  >
                    <RelativeTime time={member().joinedAt} />
                  </td>
                  <td class={`${tableClasses.cell} w-px`}>
                    <Show when={isMe() || manageable()}>
                      <div class="flex justify-end">
                        <RowMenu label={`Actions for ${name()}`}>
                          <MenuItem
                            destructive
                            aria-label={isMe() ? "Leave the project" : `Remove ${name()}`}
                            onSelect={() => void onRemove(member().userId, name())}
                          >
                            <MenuItemIcon>
                              <Icon name={isMe() ? "logOut" : "trash"} class="size-4" />
                            </MenuItemIcon>
                            {isMe() ? "Leave project" : "Remove from project"}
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

function PendingInvitations() {
  const workspace = useWorkspace();
  const invitations = useQuery(() =>
    convexQuery(api.invitations.list, { projectId: workspace().project._id }),
  );
  const revoke = useConvexMutation(api.invitations.revoke);
  return (
    <Show when={invitations.data.length > 0}>
      <Card
        title="Pending invitations"
        description="Links that haven't been used yet. Each adds one person and expires after 7 days."
        flush
      >
        <div class={tableClasses.scroller}>
          <table class={tableClasses.table} aria-label="Pending invitations">
            <thead class={tableClasses.head}>
              <tr>
                <th class={tableClasses.headCell}>Invitation</th>
                <th class={tableClasses.headCell}>Role</th>
                <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>Invited by</th>
                <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>Expires</th>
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
                      <td class={tableClasses.cell}>
                        <div class="flex items-center gap-2.5">
                          <span class="flex size-8 shrink-0 items-center justify-center rounded-full border border-dashed border-line text-muted">
                            <Icon name={invitation().email ? "send" : "link"} class="size-3.5" />
                          </span>
                          <span class="font-medium">{label()}</span>
                          <Show when={invitation().emailedAt}>
                            <Badge tone="info">Emailed</Badge>
                          </Show>
                        </div>
                      </td>
                      <td class={`${tableClasses.cell} text-[0.8125rem]`}>
                        {invitation().roleName}
                      </td>
                      <td
                        class={`${tableClasses.cell} text-[0.8125rem] text-muted ${tableClasses.hideBelow.md}`}
                      >
                        {invitation().invitedBy ?? "—"}
                      </td>
                      <td
                        class={`${tableClasses.cell} text-[0.8125rem] text-muted ${tableClasses.hideBelow.sm}`}
                      >
                        <Show when={!expired()} fallback={<Badge tone="warning">Expired</Badge>}>
                          <RelativeTime time={invitation().expiresAt} />
                        </Show>
                      </td>
                      <td class={`${tableClasses.cell} w-px`}>
                        <div class="flex justify-end">
                          <RowMenu label={`Actions for the invitation for ${label()}`}>
                            <MenuItem
                              destructive
                              aria-label={`Revoke the invitation for ${label()}`}
                              onSelect={() =>
                                void revoke({ invitationId: invitation()._id })
                                  .then(() => toast("Invitation revoked"))
                                  .catch((error) =>
                                    toast("Couldn't revoke the invitation", {
                                      description: toAppError(error).message,
                                    }),
                                  )
                              }
                            >
                              <MenuItemIcon>
                                <Icon name="x" class="size-4" />
                              </MenuItemIcon>
                              Revoke invitation
                            </MenuItem>
                          </RowMenu>
                        </div>
                      </td>
                    </tr>
                  );
                }}
              </For>
            </tbody>
          </table>
        </div>
      </Card>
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
  const email = useQuery(() => convexQuery(api.notificationEmails.status, {}));
  const [open, setOpen] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [sendEmail, setSendEmail] = createSignal(true);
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
        const address = values.email.trim();
        const { secret, emailed } = await create({
          projectId: workspace().project._id,
          roleId: role._id,
          ...(address ? { email: address, sendEmail: willSend() } : {}),
        });
        setOpen(false);
        props.onCreated({
          url: `${window.location.origin}/invite/${secret}`,
          email: address || null,
          roleName: role.name,
          emailed,
        });
      } catch (cause) {
        setError(toAppError(cause).message);
      }
    },
  });
  /** Whether submitting emails the invitation: an address, email set up, and the switch on. */
  const willSend = () =>
    email.data.configured && sendEmail() && form.values().email.trim().length > 0;

  return (
    <FormDrawer
      trigger="Invite people"
      title="Invite to the project"
      description={`Creates a link that adds one person to ${workspace().project.name}. It works once and expires in 7 days.`}
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          form.reset(empty());
          setSendEmail(true);
          setError(null);
        }
        setOpen(next);
      }}
      onSubmit={() => void form.submit()}
      submitLabel={willSend() ? "Send invitation" : "Create invitation"}
      submitting={form.isSubmitting()}
    >
      <TextField
        label="Email (optional)"
        description={
          email.data.configured
            ? "Who the invitation is for. Leave it empty to only get a link to share."
            : "Who the link is for; you can send it by email next."
        }
        type="email"
        placeholder="name@example.com"
        value={form.values().email}
        onValueChange={(value) => form.setValue("email", value)}
      />
      <Show
        when={email.data.configured}
        fallback={
          <p role="note" class="text-xs text-muted">
            Email isn't set up on this workspace, so the invitation isn't emailed: you'll get a link
            to share.
          </p>
        }
      >
        <SwitchField
          label="Send invitation email"
          description="Emails the link to this address. You also get the link to copy."
          disabled={form.values().email.trim().length === 0}
          checked={sendEmail()}
          onCheckedChange={setSendEmail}
        />
      </Show>
      <Loading fallback={<Spinner />}>
        <SelectField
          label="Role"
          description="What they can do once they join. You can change it later."
          options={grantable().map((role) => ({ value: role._id, label: role.name }))}
          value={form.values().roleId || null}
          onValueChange={(value) => form.setValue("roleId", value ?? "")}
        />
      </Loading>
      <FormError message={error()} />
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
              <div class="flex flex-col gap-1.5">
                <DialogTitle class="text-base font-semibold">
                  {link().emailed ? "Invitation sent" : "Share the invitation"}
                </DialogTitle>
                <DialogDescription class="text-[0.8125rem] text-muted">
                  <Show
                    when={link().emailed}
                    fallback={
                      <>
                        Whoever opens this link and signs in joins as {link().roleName}. It's shown
                        only now; revoke it under Members if it goes to the wrong person.
                      </>
                    }
                  >
                    We emailed the link to <span class="font-medium text-ink">{link().email}</span>.
                    They join as {link().roleName} when they open it. You can also copy it now; it
                    isn't shown again.
                  </Show>
                </DialogDescription>
              </div>
              <div class="flex items-center rounded-lg border border-line bg-canvas px-3 py-2.5">
                <code class="min-w-0 flex-1 font-mono text-xs break-all select-all">
                  {link().url}
                </code>
              </div>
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
                <Show when={link().email && !link().emailed}>
                  <a
                    data-slot="button"
                    class="inline-flex items-center gap-1.5"
                    href={mailto(link())}
                  >
                    <Icon name="send" class="size-3.5" />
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
