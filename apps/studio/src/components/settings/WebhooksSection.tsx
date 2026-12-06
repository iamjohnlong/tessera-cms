import { useQuery } from "@tanstack/solid-query";
import { convexQuery, createPaginatedQuery, useConvexMutation } from "@tessera/convex-solid";
import { WEBHOOK_EVENTS, type WebhookEvent } from "@tessera/core";
import {
  Badge,
  Button,
  FormDrawer,
  MultiSelectField,
  SwitchField,
  TextField,
  tableClasses,
} from "@tessera/ui";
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
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
} from "@ui-sdk/solid/drawer";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createSignal, For, Loading, Show } from "solid-js";
import { Spinner } from "~/components/Spinner";
import { api } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";

type Webhook = FunctionReturnType<typeof api.webhooks.list>[number];

const EVENT_LABELS: Record<WebhookEvent, string> = {
  "entry.create": "Entry created",
  "entry.update": "Entry draft saved",
  "entry.publish": "Entry published",
  "entry.unpublish": "Entry unpublished",
  "entry.delete": "Entry deleted",
  "asset.create": "Asset uploaded",
  "asset.delete": "Asset deleted",
};

const STATUS_TONES: Record<string, "success" | "danger" | "warning" | "neutral"> = {
  succeeded: "success",
  failed: "danger",
  retrying: "warning",
  pending: "neutral",
};

const formatTime = (time: number) => new Date(time).toLocaleString();

/** The environment's webhooks: where content events are sent, and how deliveries went. */
export function WebhooksSection() {
  const workspace = useWorkspace();
  const webhooks = useQuery(() =>
    convexQuery(api.webhooks.list, { environmentId: workspace().environment._id }),
  );
  const remove = useConvexMutation(api.webhooks.remove);
  const confirmDelete = createConfirm<{ name: string }>();
  const [deliveriesOf, setDeliveriesOf] = createSignal<Webhook | null>(null);

  const onDelete = async (webhook: Webhook) => {
    if (!(await confirmDelete({ name: webhook.name }))) return;
    try {
      await remove({ webhookId: webhook._id });
      toast("Webhook deleted", { description: webhook.name });
    } catch (error) {
      toast("Couldn't delete the webhook", { description: toAppError(error).message });
    }
  };

  return (
    <section id="webhooks" class="flex flex-col gap-4" aria-labelledby="webhooks-heading">
      <div class="flex items-center justify-between gap-4">
        <div>
          <h2 id="webhooks-heading" class="text-lg font-semibold">
            Webhooks
          </h2>
          <p class="text-sm text-muted">
            Signed POST requests to your services when content changes, retried when they fail.
          </p>
        </div>
        <WebhookDrawer />
      </div>
      <Loading fallback={<Spinner />}>
        <table class={tableClasses.table} aria-label="Webhooks">
          <thead class={tableClasses.head}>
            <tr>
              <th class={tableClasses.headCell}>Name</th>
              <th class={tableClasses.headCell}>Events</th>
              <th class={tableClasses.headCell}>Last delivery</th>
              <th class={tableClasses.headCell}>
                <span class="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <For
              each={webhooks.data}
              fallback={
                <tr>
                  <td colspan={4} class="px-3 py-6 text-center text-muted">
                    No webhooks yet.
                  </td>
                </tr>
              }
            >
              {(webhook) => (
                <tr class={tableClasses.row}>
                  <td class={`${tableClasses.cell} max-w-64`}>
                    <div class="flex items-center gap-2">
                      <span class="font-medium">{webhook.name}</span>
                      <Show when={!webhook.enabled}>
                        <Badge>Disabled</Badge>
                      </Show>
                    </div>
                    <div class="truncate font-mono text-xs text-muted" title={webhook.url}>
                      {webhook.url}
                    </div>
                  </td>
                  <td class={`${tableClasses.cell} text-xs text-muted`}>
                    {webhook.events
                      .map((event) => EVENT_LABELS[event as WebhookEvent] ?? event)
                      .join(", ")}
                  </td>
                  <td class={tableClasses.cell}>
                    <Show
                      when={webhook.lastDelivery}
                      fallback={<span class="text-xs text-muted">None yet</span>}
                    >
                      {(last) => (
                        <div class="flex flex-col gap-1">
                          <span class="flex items-center gap-1">
                            <Badge tone={STATUS_TONES[last().status] ?? "neutral"}>
                              {last().status.toUpperCase()}
                            </Badge>
                            <Show when={last().responseStatus}>
                              <span class="font-mono text-xs">{last().responseStatus}</span>
                            </Show>
                          </span>
                          <span class="text-xs text-muted">{formatTime(last().at)}</span>
                        </div>
                      )}
                    </Show>
                  </td>
                  <td class={tableClasses.cell}>
                    <div class="flex justify-end gap-2">
                      <Button
                        variant="outline"
                        aria-label={`Deliveries of ${webhook.name}`}
                        onClick={() => setDeliveriesOf(webhook)}
                      >
                        Deliveries
                      </Button>
                      <WebhookDrawer webhook={webhook} />
                      <Button
                        variant="outline"
                        aria-label={`Delete webhook ${webhook.name}`}
                        onClick={() => void onDelete(webhook)}
                      >
                        Delete
                      </Button>
                    </div>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Loading>
      <DeliveriesDrawer webhook={deliveriesOf()} onClose={() => setDeliveriesOf(null)} />
      <AlertDialog controller={confirmDelete.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<{ name: string }>>
          {(state) => (
            <div class="flex flex-col gap-4">
              <AlertDialogTitle class="text-lg font-semibold">
                Delete {state.payload?.name}?
              </AlertDialogTitle>
              <AlertDialogDescription class="text-sm text-muted">
                No more events are sent to it, and its delivery log is removed.
              </AlertDialogDescription>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose data-variant="destructive" value="confirm">
                  Delete webhook
                </AlertDialogClose>
              </div>
            </div>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

interface WebhookValues extends Record<string, unknown> {
  name: string;
  url: string;
  events: string[];
  modelIds: string[];
  stages: string[];
  includePayload: boolean;
  enabled: boolean;
}

/** Adds a webhook, or edits `webhook` (including its signing secret). */
function WebhookDrawer(props: { webhook?: Webhook }) {
  const workspace = useWorkspace();
  const create = useConvexMutation(api.webhooks.create);
  const update = useConvexMutation(api.webhooks.update);
  const rotateSecret = useConvexMutation(api.webhooks.rotateSecret);
  const [open, setOpen] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [revealed, setRevealed] = createSignal(false);

  const initialValues = (): WebhookValues => ({
    name: props.webhook?.name ?? "",
    url: props.webhook?.url ?? "",
    events: props.webhook?.events ?? ["entry.publish", "entry.unpublish", "entry.delete"],
    modelIds: props.webhook?.modelIds ?? [],
    stages: props.webhook?.stages ?? [],
    includePayload: props.webhook?.includePayload ?? false,
    enabled: props.webhook?.enabled ?? true,
  });

  const form = createForm<WebhookValues>({
    defaultValues: initialValues(),
    onSubmit: async (values) => {
      try {
        if (props.webhook) await update({ webhookId: props.webhook._id, ...values });
        else await create({ environmentId: workspace().environment._id, ...values });
        toast(props.webhook ? "Webhook saved" : "Webhook added", { description: values.name });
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
      trigger={props.webhook ? "Edit" : "Add webhook"}
      triggerLabel={props.webhook ? `Edit webhook ${props.webhook.name}` : undefined}
      triggerVariant={props.webhook ? "outline" : "solid"}
      title={props.webhook ? `Edit ${props.webhook.name}` : "Add webhook"}
      description="Events of this environment are POSTed to the URL as JSON, signed with the secret."
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          form.reset(initialValues());
          form.setErrors({});
          setError(null);
          setRevealed(false);
        }
        setOpen(next);
      }}
      onSubmit={() => void form.submit()}
      submitLabel={props.webhook ? "Save webhook" : "Add webhook"}
      submitting={form.isSubmitting()}
    >
      <TextField
        label="Name"
        value={form.values().name}
        error={form.errors().name}
        onValueChange={(value) => form.setValue("name", value)}
      />
      <TextField
        label="URL"
        type="url"
        placeholder="https://example.com/hooks/tessera"
        value={form.values().url}
        error={form.errors().url}
        onValueChange={(value) => form.setValue("url", value)}
      />
      <MultiSelectField
        label="Events"
        options={WEBHOOK_EVENTS.map((event) => ({ value: event, label: EVENT_LABELS[event] }))}
        value={form.values().events}
        error={form.errors().events}
        onValueChange={(value) => form.setValue("events", value)}
      />
      <MultiSelectField
        label="Models"
        description="Entry events of these models only. Leave empty for every model."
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
        description="Entry events in these stages only. Deletes always count."
        placeholder="Every stage"
        options={workspace().environment.stages.map((stage) => ({
          value: stage.apiId,
          label: stage.displayName,
        }))}
        value={form.values().stages}
        error={form.errors().stages}
        onValueChange={(value) => form.setValue("stages", value)}
      />
      <SwitchField
        label="Include entry data"
        description="Adds the entry's fields (in the event's stage) to the request body."
        checked={form.values().includePayload}
        onCheckedChange={(value) => form.setValue("includePayload", value)}
      />
      <SwitchField
        label="Enabled"
        checked={form.values().enabled}
        onCheckedChange={(value) => form.setValue("enabled", value)}
      />
      <Show when={props.webhook}>
        {(webhook) => (
          <div class="flex flex-col gap-2 rounded-lg border border-line p-3">
            <span class="text-sm font-medium">Signing secret</span>
            <code class="block break-all rounded bg-slate-100 px-2 py-1 font-mono text-xs dark:bg-slate-800">
              {revealed() ? webhook().secret : `${webhook().secret.slice(0, 10)}${"•".repeat(24)}`}
            </code>
            <div class="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setRevealed(!revealed())}>
                {revealed() ? "Hide" : "Reveal"}
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  void navigator.clipboard.writeText(webhook().secret);
                  toast("Secret copied");
                }}
              >
                Copy
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  void rotateSecret({ webhookId: webhook()._id }).then(() =>
                    toast("Secret rotated", {
                      description: "Update your receiver with the new secret.",
                    }),
                  )
                }
              >
                Rotate
              </Button>
            </div>
          </div>
        )}
      </Show>
      <Show when={error()}>
        <p role="alert" class="text-xs text-red-600">
          {error()}
        </p>
      </Show>
    </FormDrawer>
  );
}

/** A webhook's deliveries, newest first, with their requests, answers and a redeliver button. */
function DeliveriesDrawer(props: { webhook: Webhook | null; onClose: () => void }) {
  return (
    <Drawer
      side="right"
      open={props.webhook !== null}
      onOpenChange={(open) => !open && props.onClose()}
    >
      <DrawerBackdrop class="bg-black/30" />
      <DrawerContent class="w-[min(48rem,95vw)] max-w-none gap-0 p-0">
        <Show when={props.webhook}>{(webhook) => <DeliveriesBody webhook={webhook()} />}</Show>
      </DrawerContent>
    </Drawer>
  );
}

function DeliveriesBody(props: { webhook: Webhook }) {
  const sendTest = useConvexMutation(api.webhooks.sendTest);
  const redeliver = useConvexMutation(api.webhooks.redeliver);
  const deliveries = createPaginatedQuery(
    api.webhooks.deliveries,
    () => ({ webhookId: props.webhook._id }),
    { initialNumItems: 20 },
  );
  const pretty = (body: string) => {
    try {
      return JSON.stringify(JSON.parse(body), null, 2);
    } catch {
      return body;
    }
  };
  const run = (action: () => Promise<unknown>, message: string) =>
    void action()
      .then(() => toast(message))
      .catch((error) => toast("Something went wrong", { description: toAppError(error).message }));

  return (
    <div class="flex h-full min-h-0 flex-col">
      <div class="flex items-center justify-between gap-3 border-b border-line px-6 py-4">
        <div class="min-w-0">
          <DrawerTitle class="truncate text-lg font-semibold">
            Deliveries · {props.webhook.name}
          </DrawerTitle>
          <p class="m-0 truncate font-mono text-xs text-muted">{props.webhook.url}</p>
        </div>
        <div class="flex gap-2">
          <Button
            variant="outline"
            onClick={() => run(() => sendTest({ webhookId: props.webhook._id }), "Test event sent")}
          >
            Send test
          </Button>
          <DrawerClose>Close</DrawerClose>
        </div>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto p-6">
        <Show when={deliveries.status() !== "LoadingFirstPage"} fallback={<Spinner />}>
          <ul class="m-0 flex list-none flex-col gap-2 p-0" aria-label="Deliveries">
            <For
              each={deliveries.results()}
              fallback={
                <li class="text-sm text-muted">No deliveries yet. Send a test event to try it.</li>
              }
            >
              {(delivery) => (
                <li class="rounded-lg border border-line">
                  <details>
                    <summary class="flex cursor-pointer list-none flex-wrap items-center gap-3 px-3 py-2 text-sm">
                      <Badge tone={STATUS_TONES[delivery.status] ?? "neutral"}>
                        {delivery.status.toUpperCase()}
                      </Badge>
                      <span class="font-mono text-xs">{delivery.event}</span>
                      <Show when={delivery.responseStatus}>
                        <span class="font-mono text-xs">HTTP {delivery.responseStatus}</span>
                      </Show>
                      <span class="text-xs text-muted">
                        {delivery.attempts} {delivery.attempts === 1 ? "attempt" : "attempts"}
                        {delivery.durationMs !== undefined ? ` · ${delivery.durationMs} ms` : ""}
                      </span>
                      <span class="ml-auto text-xs text-muted">
                        {formatTime(delivery._creationTime)}
                      </span>
                    </summary>
                    <div class="flex flex-col gap-3 border-t border-line px-3 py-3 text-xs">
                      <Show when={delivery.nextAttemptAt}>
                        {(next) => <p class="m-0 text-muted">Next attempt {formatTime(next())}.</p>}
                      </Show>
                      <div>
                        <p class="m-0 mb-1 font-medium">Request body</p>
                        <pre class="m-0 max-h-64 overflow-auto rounded bg-slate-50 p-2 dark:bg-slate-900">
                          {pretty(delivery.body)}
                        </pre>
                      </div>
                      <Show when={delivery.responseText}>
                        <div>
                          <p class="m-0 mb-1 font-medium">Response</p>
                          <pre class="m-0 max-h-40 overflow-auto rounded bg-slate-50 p-2 dark:bg-slate-900">
                            {delivery.responseText}
                          </pre>
                        </div>
                      </Show>
                      <div>
                        <Button
                          variant="outline"
                          onClick={() =>
                            run(() => redeliver({ deliveryId: delivery._id }), "Redelivery queued")
                          }
                        >
                          Redeliver
                        </Button>
                      </div>
                    </div>
                  </details>
                </li>
              )}
            </For>
          </ul>
          <Show when={deliveries.status() === "CanLoadMore"}>
            <div class="mt-3">
              <Button variant="outline" onClick={() => deliveries.loadMore(20)}>
                Load more
              </Button>
            </div>
          </Show>
        </Show>
      </div>
    </div>
  );
}
