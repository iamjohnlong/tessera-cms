import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexAction, useConvexMutation } from "@tessera/convex-solid";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Icon,
  MultiSelectField,
  PasswordField,
  RelativeTime,
  SelectField,
  SwitchField,
  TextField,
  tableClasses,
} from "@tessera/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { MenuItem, MenuItemIcon } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { api, type Id } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import type { FormErrors } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import {
  type Confirmation,
  ConfirmDialog,
  FormError,
  Mono,
  RowMenu,
  RowsSkeleton,
  SettingsSection,
  ViewOnlyBadge,
} from "./parts";

const INTERVALS = [
  { value: "15", label: "Every 15 minutes" },
  { value: "60", label: "Every hour" },
  { value: "360", label: "Every 6 hours" },
  { value: "1440", label: "Every day" },
];

const RUN_STATUS: Record<string, { label: string; tone: "success" | "danger" | "neutral" }> = {
  done: { label: "Done", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  running: { label: "Running", tone: "neutral" },
};

interface Draft {
  enabled: boolean;
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  pathStyle: boolean;
  accessKeyId: string;
  secretAccessKey: string;
  intervalMinutes: string;
  environmentIds: string[];
  stages: string[];
}

interface Saved {
  enabled: boolean;
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  pathStyle: boolean;
  accessKeyId: string;
  intervalMinutes: number;
  environmentIds: string[];
  stages: string[];
  hasSecret: boolean;
}

const toDraft = (saved: Saved | null, mainEnvironment: string): Draft => ({
  enabled: saved?.enabled ?? true,
  endpoint: saved?.endpoint ?? "",
  region: saved?.region ?? "us-east-1",
  bucket: saved?.bucket ?? "",
  prefix: saved?.prefix ?? "tessera",
  pathStyle: saved?.pathStyle ?? false,
  accessKeyId: saved?.accessKeyId ?? "",
  secretAccessKey: "",
  intervalMinutes: String(saved?.intervalMinutes ?? 60),
  environmentIds: saved?.environmentIds ?? [mainEnvironment],
  stages: saved?.stages ?? ["PUBLISHED"],
});

/**
 * Settings → Data export (OPS-05, docs/DATA-EXPORT.md): JSON Lines snapshots and change files of
 * the project's content in an S3-compatible bucket, for a data warehouse to load.
 */
export function DataExportSection() {
  const workspace = useWorkspace();
  const projectId = () => workspace().project._id;
  const status = useQuery(() => convexQuery(api.warehouseExports.get, { projectId: projectId() }));
  const environments = useQuery(() =>
    convexQuery(api.environments.listByProject, { projectId: projectId() }),
  );
  const runNow = useConvexMutation(api.warehouseExports.runNow);
  const remove = useConvexMutation(api.warehouseExports.remove);
  const confirm = createConfirm<Confirmation>();
  const canWrite = () => workspace().permissions.includes("settings:write");

  const start = async (kind: "snapshot" | "incremental") => {
    try {
      const started = await runNow({ projectId: projectId(), kind });
      toast(started > 0 ? "Export started" : "An export is already running", {
        description:
          kind === "snapshot"
            ? "A full snapshot of each environment."
            : "The changes since the last run.",
      });
    } catch (error) {
      toast("Couldn't start the export", { description: toAppError(error).message });
    }
  };

  const onDelete = async () => {
    const confirmed = await confirm({
      title: "Delete the data export?",
      description:
        "Runs stop and the settings and run history are deleted. Files already in the bucket stay.",
      action: "Delete export",
    });
    if (!confirmed) return;
    try {
      await remove({ projectId: projectId() });
      toast("Data export deleted");
    } catch (error) {
      toast("Couldn't delete the export", { description: toAppError(error).message });
    }
  };

  return (
    <SettingsSection
      id="data-export"
      title="Data export"
      description="Copies this project's content to S3, R2 or MinIO as JSON Lines your warehouse can load: a full snapshot per environment, then the changes on a schedule. Rows are flattened by field apiId."
      actions={
        <Show when={canWrite()} fallback={<ViewOnlyBadge permission="settings:write" />}>
          <Show when={status.data?.settings}>
            <Button onClick={() => void start("incremental")}>
              <Icon name="upload" class="size-4" />
              Export changes now
            </Button>
            <RowMenu label="More export actions">
              <MenuItem onSelect={() => void start("snapshot")}>
                <MenuItemIcon>
                  <Icon name="database" class="size-4" />
                </MenuItemIcon>
                Export a full snapshot
              </MenuItem>
              <MenuItem
                destructive
                data-agent-confirm="Deletes the export's settings and run history"
                onSelect={() => void onDelete()}
              >
                <MenuItemIcon>
                  <Icon name="trash" class="size-4" />
                </MenuItemIcon>
                Delete export
              </MenuItem>
            </RowMenu>
          </Show>
        </Show>
      }
    >
      <Loading fallback={<RowsSkeleton rows={8} />}>
        <Show when={status.data && environments.data}>
          <ExportForm
            saved={status.data?.settings ?? null}
            canSealSecrets={status.data?.canSealSecrets ?? false}
            canWrite={canWrite()}
            environments={(environments.data ?? []).map((environment) => ({
              id: environment._id,
              name: environment.displayName,
              stages: environment.stages.map((stage) => ({
                apiId: stage.apiId,
                displayName: stage.displayName,
              })),
            }))}
          />
          <Show when={status.data?.settings}>
            <ExportStatus
              states={status.data?.states ?? []}
              runs={status.data?.runs ?? []}
              prefix={status.data?.settings?.prefix ?? ""}
              bucket={status.data?.settings?.bucket ?? ""}
              scheduled={status.data?.settings?.enabled ?? false}
            />
          </Show>
        </Show>
      </Loading>
      <ConfirmDialog controller={confirm.controller} />
    </SettingsSection>
  );
}

function ExportForm(props: {
  saved: Saved | null;
  canSealSecrets: boolean;
  canWrite: boolean;
  environments: { id: string; name: string; stages: { apiId: string; displayName: string }[] }[];
}) {
  const workspace = useWorkspace();
  const save = useConvexMutation(api.warehouseExports.save);
  const testConnection = useConvexAction(api.warehouseExports.testConnection);
  const initial = () => toDraft(props.saved, workspace().environment._id);
  const [draft, setDraft] = createSignal(initial());
  const [saving, setSaving] = createSignal(false);
  const [testing, setTesting] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [fieldErrors, setFieldErrors] = createSignal<FormErrors>({});
  const patch = (next: Partial<Draft>) => setDraft({ ...draft(), ...next });
  const dirty = () => JSON.stringify(draft()) !== JSON.stringify(initial());
  const stageOptions = () => {
    const seen: Record<string, string> = {};
    for (const environment of props.environments) {
      if (!draft().environmentIds.includes(environment.id)) continue;
      for (const stage of environment.stages) seen[stage.apiId] ??= stage.displayName;
    }
    return Object.entries(seen).map(([value, label]) => ({ value, label }));
  };

  const submit = async () => {
    const value = draft();
    setSaving(true);
    setError(null);
    setFieldErrors({});
    try {
      await save({
        projectId: workspace().project._id,
        enabled: value.enabled,
        endpoint: value.endpoint,
        region: value.region,
        bucket: value.bucket,
        prefix: value.prefix,
        pathStyle: value.pathStyle,
        accessKeyId: value.accessKeyId,
        ...(value.secretAccessKey.trim() ? { secretAccessKey: value.secretAccessKey } : {}),
        intervalMinutes: Number(value.intervalMinutes),
        environmentIds: value.environmentIds as Id<"environments">[],
        stages: value.stages,
      });
      patch({ secretAccessKey: "" });
      toast("Saved the data export", {
        description: props.saved ? undefined : "The first run, a full snapshot, starts shortly.",
      });
    } catch (cause) {
      const appError = toAppError(cause);
      const byField = fieldErrorsOf(appError);
      setFieldErrors(byField);
      if (Object.keys(byField).length === 0) setError(appError.message);
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    setTesting(true);
    try {
      const result = await testConnection({ projectId: workspace().project._id });
      toast(result.ok ? "Connected" : "Couldn't write to the bucket", {
        description: result.message,
      });
    } catch (cause) {
      toast("Couldn't test the connection", { description: toAppError(cause).message });
    } finally {
      setTesting(false);
    }
  };

  return (
    <form
      class="flex flex-col gap-5"
      aria-label="Data export settings"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Card
        title="Bucket"
        description="Any S3-compatible storage. Tessera signs its own requests (SigV4); give it a key that can only write to this bucket and prefix."
      >
        <div class="flex flex-col gap-5">
          <Show when={!props.canSealSecrets}>
            <p class="rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-[0.8125rem] text-amber-900 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-200">
              Set the <Mono>TESSERA_ENCRYPTION_KEY</Mono> deployment variable (32+ random
              characters) before storing the secret key.
            </p>
          </Show>
          <div class="grid gap-x-6 gap-y-4 md:grid-cols-2">
            <TextField
              label="Endpoint"
              type="url"
              placeholder="https://s3.eu-west-1.amazonaws.com"
              description="R2: https://<account>.r2.cloudflarestorage.com. MinIO: its API URL."
              disabled={!props.canWrite}
              error={fieldErrors().endpoint}
              value={draft().endpoint}
              onValueChange={(endpoint) => patch({ endpoint })}
            />
            <TextField
              label="Region"
              placeholder="us-east-1"
              description="R2 uses auto."
              disabled={!props.canWrite}
              error={fieldErrors().region}
              value={draft().region}
              onValueChange={(region) => patch({ region })}
            />
            <TextField
              label="Bucket"
              disabled={!props.canWrite}
              error={fieldErrors().bucket}
              value={draft().bucket}
              onValueChange={(bucket) => patch({ bucket })}
            />
            <TextField
              label="Key prefix"
              description="Files go under <prefix>/<project>/<environment>/."
              disabled={!props.canWrite}
              error={fieldErrors().prefix}
              value={draft().prefix}
              onValueChange={(prefix) => patch({ prefix })}
            />
            <TextField
              label="Access key ID"
              autocomplete="off"
              disabled={!props.canWrite}
              error={fieldErrors().accessKeyId}
              value={draft().accessKeyId}
              onValueChange={(accessKeyId) => patch({ accessKeyId })}
            />
            <PasswordField
              label="Secret access key"
              description={
                props.saved?.hasSecret
                  ? "Stored sealed; type a new one to replace it."
                  : "Stored sealed; never shown again."
              }
              autocomplete="new-password"
              disabled={!props.canWrite}
              error={fieldErrors().secretAccessKey}
              value={draft().secretAccessKey}
              onValueChange={(secretAccessKey) => patch({ secretAccessKey })}
            />
          </div>
          <SwitchField
            label="Path-style URLs"
            description="endpoint/bucket/key, as MinIO and R2 expect. Off: bucket.endpoint/key (AWS)."
            disabled={!props.canWrite}
            checked={draft().pathStyle}
            onCheckedChange={(pathStyle) => patch({ pathStyle })}
          />
        </div>
      </Card>

      <Card
        title="What and when"
        description="Each run writes only what changed since the last one."
      >
        <div class="flex flex-col gap-5">
          <SwitchField
            label="Export on a schedule"
            description="Off: runs only when you start them."
            disabled={!props.canWrite}
            checked={draft().enabled}
            onCheckedChange={(enabled) => patch({ enabled })}
          />
          <div class="grid gap-x-6 gap-y-4 md:grid-cols-3">
            <SelectField
              label="Interval"
              options={INTERVALS}
              disabled={!props.canWrite || !draft().enabled}
              error={fieldErrors().intervalMinutes}
              value={draft().intervalMinutes}
              onValueChange={(value) => patch({ intervalMinutes: value ?? "60" })}
            />
            <MultiSelectField
              label="Environments"
              options={props.environments.map((environment) => ({
                value: environment.id,
                label: environment.name,
              }))}
              disabled={!props.canWrite}
              error={fieldErrors().environmentIds}
              value={draft().environmentIds}
              onValueChange={(environmentIds) => patch({ environmentIds })}
            />
            <MultiSelectField
              label="Stages"
              options={stageOptions()}
              disabled={!props.canWrite}
              error={fieldErrors().stages}
              value={draft().stages}
              onValueChange={(stages) => patch({ stages })}
            />
          </div>
        </div>
      </Card>

      <FormError message={error()} />
      <Show when={props.canWrite}>
        <div class="flex items-center justify-end gap-3">
          <Show when={dirty()}>
            <span class="text-xs text-muted">Unsaved changes</span>
            <Button variant="ghost" onClick={() => setDraft(initial())}>
              Discard
            </Button>
          </Show>
          <Show when={props.saved}>
            <Button onClick={() => void test()} disabled={testing() || dirty()}>
              <Icon name="send" class="size-4" />
              Test connection
            </Button>
          </Show>
          <Button type="submit" variant="solid" disabled={saving() || !dirty()}>
            Save data export
          </Button>
        </div>
      </Show>
    </form>
  );
}

function ExportStatus(props: {
  bucket: string;
  scheduled: boolean;
  prefix: string;
  states: {
    environmentId: string;
    environment: string;
    apiId: string | null;
    cursor: string | null;
    lastSnapshotAt: number | null;
    lastSuccessAt: number | null;
    running: boolean;
  }[];
  runs: {
    _id: string;
    environment: string;
    kind: "snapshot" | "incremental";
    status: string;
    location: string;
    files: number;
    rows: number;
    startedAt: number;
    finishedAt: number | null;
    error: string | null;
  }[];
}) {
  const workspace = useWorkspace();
  const folder = (apiId: string | null) =>
    [props.prefix, workspace().project.slug, apiId ?? "…"].filter(Boolean).join("/");

  return (
    <>
      <Card title="Environments" flush>
        <ul class="m-0 list-none divide-y divide-line p-0" aria-label="Exported environments">
          <For each={props.states}>
            {(state) => (
              <li class="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
                <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span class="text-sm font-medium">{state.environment}</span>
                  <Mono class="truncate text-xs text-muted">
                    {`s3://${props.bucket}/${folder(state.apiId)}/`}
                  </Mono>
                </span>
                <span class="text-xs text-muted">
                  <Show when={state.lastSnapshotAt} fallback="No snapshot yet">
                    {(at) => (
                      <>
                        Snapshot <RelativeTime time={at()} />
                      </>
                    )}
                  </Show>
                </span>
                <span class="text-xs text-muted">
                  <Show when={state.lastSuccessAt} fallback="Never exported">
                    {(at) => (
                      <>
                        Last export <RelativeTime time={at()} />
                      </>
                    )}
                  </Show>
                </span>
                <Show when={state.running}>
                  <Badge>
                    <Icon name="clock" class="size-3" />
                    Running
                  </Badge>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Card>
      <Card title="Recent runs" flush>
        <Show
          when={props.runs.length > 0}
          fallback={
            <EmptyState
              icon="database"
              title="No runs yet"
              description={
                props.scheduled
                  ? "The first run, a full snapshot, starts within a few minutes."
                  : "Scheduled exports are off: start the first run, a full snapshot, with Export changes now."
              }
            />
          }
        >
          <div class={tableClasses.scroller}>
            <table class={tableClasses.table} aria-label="Recent export runs">
              <thead class={tableClasses.head}>
                <tr>
                  <th class={tableClasses.headCell}>Started</th>
                  <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>
                    Environment
                  </th>
                  <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>Kind</th>
                  <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>Rows</th>
                  <th class={tableClasses.headCell}>Status</th>
                </tr>
              </thead>
              <tbody>
                <For each={props.runs}>
                  {(run) => (
                    <tr class={tableClasses.row}>
                      <td class={`${tableClasses.cell} whitespace-nowrap text-muted`}>
                        <RelativeTime time={run.startedAt} />
                      </td>
                      <td
                        class={`${tableClasses.cell} whitespace-nowrap ${tableClasses.hideBelow.md}`}
                      >
                        {run.environment}
                      </td>
                      <td
                        class={`${tableClasses.cell} whitespace-nowrap ${tableClasses.hideBelow.sm}`}
                      >
                        {run.kind === "snapshot" ? "Snapshot" : "Changes"}
                      </td>
                      <td
                        class={`${tableClasses.cell} whitespace-nowrap text-muted tabular-nums ${tableClasses.hideBelow.md}`}
                      >
                        {run.rows.toLocaleString()} in {run.files}{" "}
                        {run.files === 1 ? "file" : "files"}
                      </td>
                      <td class={`${tableClasses.cell} max-w-0 w-full`}>
                        <span class="flex min-w-0 items-center gap-2">
                          <Badge tone={RUN_STATUS[run.status]?.tone ?? "neutral"}>
                            {RUN_STATUS[run.status]?.label ?? run.status}
                          </Badge>
                          <Show when={run.error}>
                            {(message) => (
                              <span
                                class="truncate text-xs text-red-600 dark:text-red-400"
                                title={message()}
                              >
                                {message()}
                              </span>
                            )}
                          </Show>
                        </span>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
      </Card>
    </>
  );
}
