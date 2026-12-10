import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { Badge, Button, Card, Icon, SwitchField, TextField } from "@tessera/ui";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionArgs } from "convex/server";
import { createSignal, For, Show } from "solid-js";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";

/**
 * Account → Notifications (COL-05, docs/NOTIFICATIONS.md): where each kind of notification
 * goes (the bell, the bell and email, or nowhere), the daily digest, and the address emails go
 * to. Backed by convex/notificationEmails.ts.
 */

type Channel = "inApp" | "email" | "off";
type PreferencesChange = FunctionArgs<typeof api.notificationEmails.updatePreferences>;

const KINDS: Record<string, { label: string; description: string }> = {
  mention: { label: "Mentions", description: "Someone @mentions you in a comment or task." },
  reply: { label: "Replies", description: "Someone replies in a comment thread you're in." },
  workflow: {
    label: "Workflow steps",
    description: "An entry moves into a workflow step you act on.",
  },
  taskAssigned: { label: "Task assignments", description: "You're assigned a task." },
  taskDue: { label: "Tasks due soon", description: "A task of yours is due within a day." },
  taskOverdue: { label: "Overdue tasks", description: "A task of yours is past its due date." },
  taskCompleted: { label: "Completed tasks", description: "A task you created is completed." },
  publishFailed: {
    label: "Failed scheduled publishing",
    description: "A publish you scheduled, or a release you ran, failed.",
  },
  aiBudget: {
    label: "AI budget warnings",
    description: "A project you own used 80% of its monthly AI budget.",
  },
};

const CHANNELS: { value: Channel; label: string }[] = [
  { value: "inApp", label: "In app" },
  { value: "email", label: "Email" },
  { value: "off", label: "Off" },
];

export function NotificationSettings() {
  const settings = useQuery(() => convexQuery(api.notificationEmails.settings, {}));
  const update = useConvexMutation(api.notificationEmails.updatePreferences);

  const save = (change: PreferencesChange) =>
    void update(change).catch((error) =>
      toast("Couldn't save your notification settings", {
        description: toAppError(error).message,
      }),
    );

  return (
    <Card
      id="notifications"
      title="Notifications"
      description="Choose where each kind of notification reaches you: in the app's bell, also by email, or not at all."
      flush
    >
      <Show when={!settings.data.emailConfigured}>
        <p
          role="note"
          class="mx-5 mt-4 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-[0.8125rem] text-amber-900 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-200"
        >
          Email isn't set up on this workspace, so notifications show in the app only. Your email
          choices are kept and apply once an administrator sets it up.
        </p>
      </Show>
      <EmailAddress />
      <ul class="divide-y divide-line" aria-label="Notification channels">
        <For each={settings.data.channels}>
          {(row) => {
            const kind = () => KINDS[row.kind] ?? { label: row.kind, description: "" };
            return (
              <li class="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:gap-4">
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="text-sm font-medium">{kind().label}</span>
                  <span class="text-xs text-muted">{kind().description}</span>
                </span>
                <SegmentedControl<Channel>
                  aria-label={`Where ${kind().label.toLowerCase()} go`}
                  value={row.channel}
                  onValueChange={(channel) =>
                    channel &&
                    channel !== row.channel &&
                    save({ channels: { [row.kind]: channel } })
                  }
                  class="shrink-0 self-start text-[0.8125rem] sm:self-auto"
                >
                  <SegmentedControlIndicator />
                  <For each={CHANNELS}>
                    {(channel) => (
                      <SegmentedControlItem value={channel.value}>
                        {channel.label}
                      </SegmentedControlItem>
                    )}
                  </For>
                </SegmentedControl>
              </li>
            );
          }}
        </For>
      </ul>
      <div class="border-t border-line bg-canvas/60 px-5 py-4">
        <SwitchField
          label="Daily digest"
          description="Collect notification emails into one email a day (08:00 UTC) instead of sending each as it happens."
          checked={settings.data.digest}
          onCheckedChange={(digest) => save({ digest })}
        />
      </div>
    </Card>
  );
}

/** Where notification emails go: a sign-in's verified address, or one confirmed by link. */
function EmailAddress() {
  const settings = useQuery(() => convexQuery(api.notificationEmails.settings, {}));
  const setAddress = useConvexMutation(api.notificationEmails.setAddress);
  const [editing, setEditing] = createSignal(false);
  const [email, setEmail] = createSignal("");
  const [error, setError] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal(false);

  const submit = async (value: string | null) => {
    setBusy(true);
    setError(null);
    try {
      const outcome = await setAddress({ email: value });
      setEditing(false);
      toast(
        outcome === "confirmationSent"
          ? "Check your inbox to confirm the address"
          : outcome === "set"
            ? "Notification email updated"
            : "Notification email reset",
      );
    } catch (cause) {
      setError(toAppError(cause).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="flex flex-col gap-3 border-b border-line px-5 py-4">
      <Show
        when={editing()}
        fallback={
          <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span class="flex size-8 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas">
              <Icon name="send" class="size-4 text-muted" />
            </span>
            <span class="flex min-w-52 flex-1 flex-col">
              <span class="text-xs text-muted">Emails go to</span>
              <Show
                when={settings.data.address}
                fallback={
                  <Show when={!settings.data.pendingEmail}>
                    <span class="text-sm text-muted">
                      No address yet. Add one, or connect a sign-in method with an email.
                    </span>
                  </Show>
                }
              >
                {(address) => (
                  <span class="flex min-w-0 items-center gap-2">
                    <span class="truncate text-sm font-medium" title={address().email}>
                      {address().email}
                    </span>
                    <Badge tone={address().source === "custom" ? "success" : "neutral"}>
                      {address().source === "custom" ? "Confirmed" : "From sign-in"}
                    </Badge>
                  </span>
                )}
              </Show>
              <Show when={settings.data.pendingEmail}>
                {(pending) => (
                  <span class="text-xs text-muted">
                    Waiting for you to confirm <span class="font-medium text-ink">{pending()}</span>
                  </span>
                )}
              </Show>
            </span>
            <div class="flex gap-2">
              <Show when={settings.data.address?.source === "custom" || settings.data.pendingEmail}>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy()}
                  onClick={() => void submit(null)}
                >
                  {settings.data.signInEmails.length > 0 ? "Use sign-in email" : "Remove"}
                </Button>
              </Show>
              <Button
                size="sm"
                onClick={() => {
                  setEmail(settings.data.pendingEmail ?? settings.data.address?.email ?? "");
                  setError(null);
                  setEditing(true);
                }}
              >
                <Icon name="pencil" class="size-3.5" />
                {settings.data.address || settings.data.pendingEmail ? "Change" : "Add email"}
              </Button>
            </div>
          </div>
        }
      >
        <form
          class="flex flex-col gap-2 sm:flex-row sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            void submit(email().trim());
          }}
        >
          <div class="min-w-0 flex-1">
            <TextField
              label="Notification email"
              description="Another address than your sign-in's gets a confirmation link first."
              type="email"
              autocomplete="email"
              value={email()}
              onValueChange={setEmail}
              error={error() ?? undefined}
            />
          </div>
          <div class="flex gap-2 sm:pb-5">
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="solid" disabled={busy() || !email().includes("@")}>
              Save
            </Button>
          </div>
        </form>
      </Show>
    </div>
  );
}
