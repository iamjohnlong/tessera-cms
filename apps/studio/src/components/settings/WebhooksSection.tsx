import { useQuery } from "@tanstack/solid-query";
import { convexQuery, createPaginatedQuery, useConvexMutation } from "@tessera/convex-solid";
import {
  WEBHOOK_EVENTS,
  WEBHOOK_PRESETS,
  WEBHOOK_SOURCES,
  type WebhookEvent,
  type WebhookPreset,
  type WebhookSource,
} from "@tessera/core";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FormDrawer,
  Icon,
  IconButton,
  MultiSelectField,
  RelativeTime,
  SelectField,
  SwitchField,
  TextField,
  Toolbar,
  tableClasses,
} from "@tessera/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
} from "@ui-sdk/solid/drawer";
import { MenuItem, MenuItemIcon } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createEffect, createSignal, For, Loading, Show } from "solid-js";
import { CodeField } from "~/components/remote/remoteUi";
import { Spinner } from "~/components/Spinner";
import { api, type Id } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import { FilterSelect } from "./AuditSection";
import {
  type Confirmation,
  ConfirmDialog,
  CopyButton,
  FormError,
  FormGroup,
  REVEAL_ON_HOVER,
  RowMenu,
  RowsSkeleton,
  SettingsSection,
  ViewOnlyBadge,
} from "./parts";

const SOURCE_LABELS: Record<WebhookSource, string> = {
  member: "Members (Studio)",
  token: "API tokens",
  app: "Apps",
  public: "Public API (no token)",
};

/** A template to start from when switching to a custom payload. */
const STARTER_TEMPLATE = `{
  "event": "{{ type }}",
  "model": "{{ entry.model }}",
  "title": "{{ data.title | default: entry.id }}",
  "url": "{{ links.studio }}"
}`;

const ALL = "all";

/** The presets by id, for lookups by a stored or picked id. */
const PRESETS: Record<string, WebhookPreset> = WEBHOOK_PRESETS;

const DELIVERY_STATUSES = ["succeeded", "failed", "retrying", "pending"] as const;

type Webhook = FunctionReturnType<typeof api.webhooks.list>[number];

const EVENT_LABELS: Record<WebhookEvent, string> = {
  "entry.create": "Entry created",
  "entry.update": "Entry draft saved",
  "entry.publish": "Entry published",
  "entry.unpublish": "Entry unpublished",
  "entry.delete": "Entry deleted",
  "entry.transition": "Entry moved to a workflow step",
  "variant.publish": "Variant published",
  "variant.unpublish": "Variant unpublished",
  "variant.delete": "Variant deleted",
  "asset.create": "Asset uploaded",
  "asset.replace": "Asset file replaced",
  "asset.delete": "Asset deleted",
  "environment.promote": "Environment alias promoted or rolled back",
  "task.create": "Task created",
  "task.complete": "Task completed",
};

const STATUSES: Record<
  string,
  { label: string; tone: "success" | "danger" | "warning" | "neutral" }
> = {
  succeeded: { label: "Succeeded", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  retrying: { label: "Retrying", tone: "warning" },
  pending: { label: "Pending", tone: "neutral" },
};

/** A delivery status as a sentence-case badge. */
function DeliveryStatus(props: { status: string }) {
  return (
    <Badge tone={STATUSES[props.status]?.tone ?? "neutral"}>
      {STATUSES[props.status]?.label ?? props.status}
    </Badge>
  );
}

/** The environment's webhooks: where content events are sent, and how deliveries went. */
export function WebhooksSection() {
  const workspace = useWorkspace();
  const webhooks = useQuery(() =>
    convexQuery(api.webhooks.list, { environmentId: workspace().environment._id }),
  );
  const remove = useConvexMutation(api.webhooks.remove);
  const confirm = createConfirm<Confirmation>();
  const [deliveriesOf, setDeliveriesOf] = createSignal<Webhook | null>(null);
  const canWrite = () => workspace().permissions.includes("settings:write");

  const onDelete = async (webhook: Webhook) => {
    const confirmed = await confirm({
      title: `Delete ${webhook.name}?`,
      description: "No more events are sent to it, and its delivery log is removed.",
      action: "Delete webhook",
    });
    if (!confirmed) return;
    try {
      await remove({ webhookId: webhook._id });
      toast("Webhook deleted", { description: webhook.name });
    } catch (error) {
      toast("Couldn't delete the webhook", { description: toAppError(error).message });
    }
  };

  return (
    <SettingsSection
      id="webhooks"
      title="Webhooks"
      description="Signed POST requests to your services when content changes, retried when they fail."
      actions={
        <Show when={canWrite()} fallback={<ViewOnlyBadge permission="settings:write" />}>
          <WebhookDrawer />
        </Show>
      }
    >
      <Card flush>
        <Loading fallback={<RowsSkeleton />}>
          <Show
            when={webhooks.data.length > 0}
            fallback={
              <EmptyState
                icon="zap"
                title="No webhooks yet"
                description="Add one to rebuild your site, sync a search index or notify a channel when content is published."
              />
            }
          >
            <div class={tableClasses.scroller}>
              <table class={tableClasses.table} aria-label="Webhooks">
                <thead class={tableClasses.head}>
                  <tr>
                    <th class={tableClasses.headCell}>Webhook</th>
                    <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>Events</th>
                    <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>
                      Last delivery
                    </th>
                    <th class={tableClasses.headCell}>
                      <span class="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <For each={webhooks.data}>
                    {(webhook) => (
                      <tr class={tableClasses.row}>
                        <td class={`${tableClasses.cell} max-w-72`}>
                          <div class="flex items-center gap-2.5">
                            <span
                              class={`flex size-7 shrink-0 items-center justify-center rounded-md border border-line ${webhook.enabled ? "bg-brand-soft text-brand" : "bg-canvas text-muted"}`}
                            >
                              <Icon name="zap" class="size-3.5" />
                            </span>
                            <div class="flex min-w-0 flex-col">
                              <span class="flex items-center gap-2">
                                <span class="truncate font-medium">{webhook.name}</span>
                                <Show when={!webhook.enabled}>
                                  <Badge>Disabled</Badge>
                                </Show>
                                <Show when={webhook.listener}>
                                  {(listener) => (
                                    <span
                                      title={`A \`tessera listen\` session; it ends ${new Date(listener().expiresAt).toLocaleTimeString()} unless the CLI keeps it alive`}
                                    >
                                      <Badge tone="info">CLI listener</Badge>
                                    </span>
                                  )}
                                </Show>
                                <Show when={webhook.preset ? PRESETS[webhook.preset] : undefined}>
                                  {(preset) => (
                                    <Show when={webhook.preset !== "generic"}>
                                      <Badge>{preset().label}</Badge>
                                    </Show>
                                  )}
                                </Show>
                              </span>
                              <span
                                class="truncate font-mono text-xs text-muted"
                                title={webhook.url}
                              >
                                {webhook.url}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td class={`${tableClasses.cell} ${tableClasses.hideBelow.md}`}>
                          <span
                            class="line-clamp-2 max-w-64 text-xs text-muted"
                            title={webhook.events
                              .map((event) => EVENT_LABELS[event as WebhookEvent] ?? event)
                              .join(", ")}
                          >
                            {webhook.events
                              .map((event) => EVENT_LABELS[event as WebhookEvent] ?? event)
                              .join(", ")}
                          </span>
                        </td>
                        <td
                          class={`${tableClasses.cell} whitespace-nowrap ${tableClasses.hideBelow.sm}`}
                        >
                          <Show
                            when={webhook.lastDelivery}
                            fallback={<span class="text-[0.8125rem] text-muted">None yet</span>}
                          >
                            {(last) => (
                              <div class="flex items-center gap-2">
                                <DeliveryStatus status={last().status} />
                                <Show when={last().responseStatus}>
                                  <span class="font-mono text-xs text-muted">
                                    {last().responseStatus}
                                  </span>
                                </Show>
                                <RelativeTime time={last().at} class="text-xs text-muted" />
                              </div>
                            )}
                          </Show>
                        </td>
                        <td class={`${tableClasses.cell} w-px`}>
                          <div class="flex items-center justify-end gap-1">
                            <div class={`flex items-center gap-1 ${REVEAL_ON_HOVER}`}>
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label={`Deliveries of ${webhook.name}`}
                                onClick={() => setDeliveriesOf(webhook)}
                              >
                                Deliveries
                              </Button>
                              <Show when={canWrite() && !webhook.listener}>
                                <WebhookDrawer webhook={webhook} />
                              </Show>
                            </div>
                            <RowMenu label={`Actions for webhook ${webhook.name}`}>
                              <MenuItem onSelect={() => setDeliveriesOf(webhook)}>
                                <MenuItemIcon>
                                  <Icon name="history" class="size-4" />
                                </MenuItemIcon>
                                View deliveries
                              </MenuItem>
                              <Show when={canWrite()}>
                                <MenuItem
                                  destructive
                                  aria-label={`Delete webhook ${webhook.name}`}
                                  onSelect={() => void onDelete(webhook)}
                                >
                                  <MenuItemIcon>
                                    <Icon name="trash" class="size-4" />
                                  </MenuItemIcon>
                                  Delete webhook
                                </MenuItem>
                              </Show>
                            </RowMenu>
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
      <DeliveriesDrawer webhook={deliveriesOf()} onClose={() => setDeliveriesOf(null)} />
      <ConfirmDialog controller={confirm.controller} />
    </SettingsSection>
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
  preset: string;
  sources: string[];
  /** The payload template; "" sends the standard event. */
  template: string;
  /** `stored`: kept as it is when `value` stays empty. */
  headers: { name: string; value: string; stored: boolean }[];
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
    events: props.webhook?.events ?? [...WEBHOOK_PRESETS.generic.events],
    modelIds: props.webhook?.modelIds ?? [],
    stages: props.webhook?.stages ?? [],
    includePayload: props.webhook?.includePayload ?? false,
    enabled: props.webhook?.enabled ?? true,
    preset: props.webhook?.preset ?? "generic",
    sources: props.webhook?.sources ?? [],
    template: props.webhook?.template ?? "",
    headers: (props.webhook?.headers ?? []).map(({ name }) => ({ name, value: "", stored: true })),
  });

  const form = createForm<WebhookValues>({
    defaultValues: initialValues(),
    onSubmit: async ({ preset, template, headers, ...values }) => {
      const settings = {
        ...values,
        preset,
        template: template.trim() === "" ? null : template,
        headers: headers
          .filter((header) => header.name.trim() !== "")
          .map((header) =>
            header.stored && header.value === ""
              ? { name: header.name }
              : { name: header.name, value: header.value },
          ),
      };
      try {
        if (props.webhook) await update({ webhookId: props.webhook._id, ...settings });
        else await create({ environmentId: workspace().environment._id, ...settings });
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
  const headers = () => form.values().headers;
  const setHeader = (index: number, patch: Partial<WebhookValues["headers"][number]>) =>
    form.setValue(
      "headers",
      headers().map((header, at) => (at === index ? { ...header, ...patch } : header)),
    );

  return (
    <FormDrawer
      trigger={props.webhook ? "Edit" : "Add webhook"}
      triggerLabel={props.webhook ? `Edit webhook ${props.webhook.name}` : undefined}
      triggerVariant={props.webhook ? "ghost" : "solid"}
      triggerSize={props.webhook ? "sm" : "md"}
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
      <FormGroup title="Endpoint">
        <Show when={!props.webhook}>
          <SelectField
            label="Start from"
            description={PRESETS[form.values().preset]?.description}
            options={Object.entries(WEBHOOK_PRESETS).map(([value, preset]) => ({
              value,
              label: preset.label,
            }))}
            value={form.values().preset}
            onValueChange={(value) => {
              const preset = value ? PRESETS[value] : undefined;
              if (!value || !preset) return;
              form.setValue("preset", value);
              form.setValue("template", preset.template ?? "");
              form.setValue("events", [...preset.events]);
              form.setValue("includePayload", preset.includePayload);
            }}
          />
        </Show>
        <TextField
          label="Name"
          placeholder="Rebuild website"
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
      </FormGroup>
      <FormGroup title="Triggers" description="Which events are sent.">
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
        <MultiSelectField
          label="Caused by"
          description="Events from these sources only. Leave empty for any source."
          placeholder="Any source"
          options={WEBHOOK_SOURCES.map((source) => ({
            value: source,
            label: SOURCE_LABELS[source],
          }))}
          value={form.values().sources}
          error={form.errors().sources}
          onValueChange={(value) => form.setValue("sources", value)}
        />
      </FormGroup>
      <FormGroup title="Payload">
        <SwitchField
          label="Include entry data"
          description="Adds the entry's fields (in the event's stage) to the event, as data."
          checked={form.values().includePayload}
          onCheckedChange={(value) => form.setValue("includePayload", value)}
        />
        <SwitchField
          label="Custom payload template"
          description="Send your own JSON, e.g. a chat message, instead of the standard event."
          checked={form.values().template !== ""}
          onCheckedChange={(value) => form.setValue("template", value ? STARTER_TEMPLATE : "")}
        />
        <Show when={form.values().template !== ""}>
          <div class="flex flex-col gap-1.5">
            <CodeField
              label="Payload template"
              language="json"
              value={form.values().template}
              onChange={(value) => form.setValue("template", value)}
              description={
                <>
                  JSON with <code>{"{{ path | filter }}"}</code> placeholders over the event:{" "}
                  <code>type</code>, <code>entry</code>, <code>data</code>, <code>actor</code>,{" "}
                  <code>links.studio</code>…; filters: default, upper, lower, truncate, join, json,
                  length, first, last, urlencode, replace.
                </>
              }
            />
            <Show when={form.errors().template}>
              <p role="alert" class="m-0 text-xs text-red-600 dark:text-red-400">
                {form.errors().template}
              </p>
            </Show>
          </div>
        </Show>
        <PayloadPreview
          environmentId={workspace().environment._id}
          events={form.values().events}
          template={form.values().template}
          modelIds={form.values().modelIds}
          includePayload={form.values().includePayload}
        />
      </FormGroup>
      <FormGroup
        title="Headers"
        description="Extra request headers, e.g. a receiver's auth token. Values are stored encrypted and never shown again."
      >
        <For each={headers()} keyed={false}>
          {(header, index) => (
            <div class="flex items-end gap-2">
              <div class="min-w-0 flex-1">
                <TextField
                  label={`Header ${index + 1} name`}
                  placeholder="Authorization"
                  value={header().name}
                  onValueChange={(name) => setHeader(index, { name })}
                />
              </div>
              <div class="min-w-0 flex-1">
                <TextField
                  label={`Header ${index + 1} value`}
                  placeholder={header().stored ? "Unchanged" : "Bearer …"}
                  value={header().value}
                  onValueChange={(value) => setHeader(index, { value })}
                />
              </div>
              <IconButton
                icon="x"
                variant="ghost"
                label={`Remove header ${header().name || index + 1}`}
                onClick={() =>
                  form.setValue(
                    "headers",
                    headers().filter((_, at) => at !== index),
                  )
                }
              />
            </div>
          )}
        </For>
        <Show when={form.errors().headers}>
          <p role="alert" class="m-0 text-xs text-red-600 dark:text-red-400">
            {form.errors().headers}
          </p>
        </Show>
        <div>
          <Button
            size="sm"
            disabled={headers().length >= 10}
            onClick={() =>
              form.setValue("headers", [...headers(), { name: "", value: "", stored: false }])
            }
          >
            <Icon name="plus" class="size-3.5" />
            Add header
          </Button>
        </div>
      </FormGroup>
      <FormGroup title="Delivery">
        <SwitchField
          label="Enabled"
          checked={form.values().enabled}
          onCheckedChange={(value) => form.setValue("enabled", value)}
        />
      </FormGroup>
      <Show when={props.webhook}>
        {(webhook) => (
          <FormGroup
            title="Signing secret"
            description="Verify the signature header with it. Rotating it takes effect at once."
          >
            <div class="flex items-center gap-1 rounded-lg border border-line bg-canvas py-1 pr-1 pl-3">
              <code class="min-w-0 flex-1 truncate font-mono text-xs">
                {revealed()
                  ? webhook().secret
                  : `${webhook().secret.slice(0, 10)}${"•".repeat(24)}`}
              </code>
              <IconButton
                icon="eye"
                variant="ghost"
                size="sm"
                label={revealed() ? "Hide the secret" : "Reveal the secret"}
                onClick={() => {
                  setRevealed(!revealed());
                }}
              />
              <CopyButton value={webhook().secret} label="Copy the secret" copied="Secret copied" />
            </div>
            <div>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  void rotateSecret({ webhookId: webhook()._id }).then(() =>
                    toast("Secret rotated", {
                      description: "Update your receiver with the new secret.",
                    }),
                  )
                }
              >
                Rotate secret
              </Button>
            </div>
          </FormGroup>
        )}
      </Show>
      <FormError message={error()} />
    </FormDrawer>
  );
}

/**
 * The request body a sample event would send, rendered on the server from the form's current
 * settings (after typing pauses), so templates can be checked before saving.
 */
function PayloadPreview(props: {
  environmentId: Id<"environments">;
  events: string[];
  template: string;
  modelIds: string[];
  includePayload: boolean;
}) {
  const [chosen, setChosen] = createSignal<string | null>(null);
  const [template, setTemplate] = createSignal(props.template);
  createEffect(
    () => props.template,
    (value) => {
      const timer = window.setTimeout(() => setTemplate(value), 400);
      return () => window.clearTimeout(timer);
    },
  );
  const event = () => {
    const picked = chosen();
    return picked && props.events.includes(picked) ? picked : (props.events[0] ?? "entry.publish");
  };
  const preview = useQuery(() =>
    convexQuery(api.webhooks.preview, {
      environmentId: props.environmentId,
      event: event(),
      template: template().trim() === "" ? null : template(),
      modelIds: props.modelIds,
      includePayload: props.includePayload,
    }),
  );
  return (
    <div class="flex flex-col gap-2">
      <div class="flex items-center justify-between gap-3">
        <span class="text-sm font-medium">Preview</span>
        <FilterSelect
          label="Sample event"
          icon="zap"
          value={event()}
          onChange={setChosen}
          options={(props.events.length > 0 ? props.events : ["entry.publish"]).map((value) => ({
            value,
            label: EVENT_LABELS[value as WebhookEvent] ?? value,
          }))}
        />
      </div>
      <Loading fallback={<RowsSkeleton rows={2} />}>
        <Show
          when={"body" in preview.data ? preview.data.body : null}
          fallback={
            <p
              role="alert"
              class="m-0 rounded-md border border-red-200 bg-red-50 p-2.5 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
            >
              {"error" in preview.data ? preview.data.error : ""}
            </p>
          }
        >
          {(body) => (
            <pre class="m-0 max-h-64 overflow-auto rounded-md border border-line bg-canvas p-2.5 font-mono text-xs break-all whitespace-pre-wrap">
              {body()}
            </pre>
          )}
        </Show>
      </Loading>
      <p class="m-0 text-xs text-muted">
        Rendered against the newest entry of the first chosen model, or placeholders.
      </p>
    </div>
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
      <DrawerBackdrop />
      <DrawerContent class="w-[min(48rem,95vw)] max-w-none gap-0 p-0">
        <Show when={props.webhook}>{(webhook) => <DeliveriesBody webhook={webhook()} />}</Show>
      </DrawerContent>
    </Drawer>
  );
}

function DeliveriesBody(props: { webhook: Webhook }) {
  const workspace = useWorkspace();
  const canWrite = () => workspace().permissions.includes("settings:write");
  const sendTest = useConvexMutation(api.webhooks.sendTest);
  const redeliver = useConvexMutation(api.webhooks.redeliver);
  const [status, setStatus] = createSignal(ALL);
  const [event, setEvent] = createSignal(ALL);
  const deliveries = createPaginatedQuery(
    api.webhooks.deliveries,
    () => {
      const known = DELIVERY_STATUSES.find((candidate) => candidate === status());
      return {
        webhookId: props.webhook._id,
        ...(known ? { status: known } : {}),
        ...(event() === ALL ? {} : { event: event() }),
      };
    },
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
      <div class="flex items-start justify-between gap-3 border-b border-line px-6 py-5">
        <div class="flex min-w-0 flex-col gap-1">
          <DrawerTitle class="truncate text-base font-semibold tracking-tight">
            Deliveries · {props.webhook.name}
          </DrawerTitle>
          <p class="m-0 truncate font-mono text-xs text-muted">{props.webhook.url}</p>
        </div>
        <div class="flex shrink-0 gap-2">
          <Show when={canWrite()}>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                run(() => sendTest({ webhookId: props.webhook._id }), "Test event sent")
              }
            >
              <Icon name="send" class="size-3.5" />
              Send test
            </Button>
          </Show>
          <DrawerClose data-size="sm">Close</DrawerClose>
        </div>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <Toolbar label="Delivery filters">
          <FilterSelect
            label="Status"
            icon="circleCheck"
            value={status()}
            onChange={setStatus}
            options={[
              { value: ALL, label: "Any status" },
              ...Object.entries(STATUSES).map(([value, { label }]) => ({ value, label })),
            ]}
          />
          <FilterSelect
            label="Event"
            icon="zap"
            value={event()}
            onChange={setEvent}
            options={[
              { value: ALL, label: "Any event" },
              ...[...props.webhook.events, "webhook.test"].map((value) => ({
                value,
                label: EVENT_LABELS[value as WebhookEvent] ?? "Test event",
              })),
            ]}
          />
        </Toolbar>
        <div class="mt-4" />
        <Show when={deliveries.status() !== "LoadingFirstPage"} fallback={<Spinner />}>
          <Show
            when={deliveries.results().length > 0}
            fallback={
              <EmptyState
                icon="send"
                title="No deliveries yet"
                description="Send a test event to try the endpoint. Every request and its answer show up here."
              />
            }
          >
            <ul class="m-0 flex list-none flex-col gap-2 p-0" aria-label="Deliveries">
              <For each={deliveries.results()}>
                {(delivery) => (
                  <li class="overflow-clip rounded-lg border border-line bg-surface">
                    <details class="group/delivery">
                      <summary class="flex cursor-pointer list-none flex-wrap items-center gap-3 px-3 py-2.5 text-sm hover:bg-canvas/70">
                        <Icon
                          name="chevronRight"
                          class="size-3.5 text-muted transition-transform group-open/delivery:rotate-90"
                        />
                        <DeliveryStatus status={delivery.status} />
                        <span class="font-mono text-xs">{delivery.event}</span>
                        <Show when={delivery.responseStatus}>
                          <span class="font-mono text-xs text-muted">
                            HTTP {delivery.responseStatus}
                          </span>
                        </Show>
                        <span class="text-xs text-muted">
                          {delivery.attempts} {delivery.attempts === 1 ? "attempt" : "attempts"}
                          {delivery.durationMs !== undefined ? ` · ${delivery.durationMs} ms` : ""}
                        </span>
                        <RelativeTime
                          time={delivery._creationTime}
                          class="ml-auto text-xs text-muted"
                        />
                      </summary>
                      <div class="flex flex-col gap-3 border-t border-line px-3 py-3 text-xs">
                        <Show when={delivery.nextAttemptAt}>
                          {(next) => (
                            <p class="m-0 text-muted">
                              Next attempt <RelativeTime time={next()} />.
                            </p>
                          )}
                        </Show>
                        <div>
                          <p class="m-0 mb-1.5 font-medium">Request body</p>
                          <pre class="m-0 max-h-64 overflow-auto rounded-md border border-line bg-canvas p-2.5 font-mono break-all whitespace-pre-wrap">
                            {pretty(delivery.body)}
                          </pre>
                        </div>
                        <Show when={delivery.responseText}>
                          <div>
                            <p class="m-0 mb-1.5 font-medium">Response</p>
                            <pre class="m-0 max-h-40 overflow-auto rounded-md border border-line bg-canvas p-2.5 font-mono">
                              {delivery.responseText}
                            </pre>
                          </div>
                        </Show>
                        <Show when={canWrite()}>
                          <div>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                run(
                                  () => redeliver({ deliveryId: delivery._id }),
                                  "Redelivery queued",
                                )
                              }
                            >
                              Redeliver
                            </Button>
                          </div>
                        </Show>
                      </div>
                    </details>
                  </li>
                )}
              </For>
            </ul>
          </Show>
          <Show when={deliveries.status() === "CanLoadMore"}>
            <div class="mt-3">
              <Button variant="outline" size="sm" onClick={() => deliveries.loadMore(20)}>
                Load more
              </Button>
            </div>
          </Show>
        </Show>
      </div>
    </div>
  );
}
