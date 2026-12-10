import { useQuery } from "@tanstack/solid-query";
import { convexQuery, createPaginatedQuery, useConvexAction } from "@tessera/convex-solid";
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  Icon,
  IconButton,
  type IconName,
  RelativeTime,
  Toolbar,
  tableClasses,
} from "@tessera/ui";
import { Menu, MenuContent, MenuItem, MenuItemIcon, MenuTrigger } from "@ui-sdk/solid/menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { createSignal, For, Loading, Show } from "solid-js";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { Mono, RowsSkeleton, SettingsSection } from "./parts";

type AuditEntry = FunctionReturnType<typeof api.audit.list>["page"][number];
type AuditFilters = Omit<FunctionArgs<typeof api.audit.list>, "paginationOpts">;
type Details = Record<string, unknown>;

const text = (value: unknown) => (typeof value === "string" ? value : "");
const quoted = (value: unknown) => (typeof value === "string" && value ? ` “${value}”` : "");

/**
 * Every audited action: its filter label and how a row says what happened (after the actor's
 * name). Unknown actions fall back to their raw name.
 */
const ACTIONS: Record<string, { label: string; describe: (details: Details) => string }> = {
  "project.create": { label: "Project created", describe: () => "created the project" },
  "member.join": { label: "Member joined", describe: () => "joined the project" },
  "member.role": {
    label: "Member role changed",
    describe: (d) => `changed a member's role${d.to ? ` to ${text(d.to)}` : ""}`,
  },
  "member.remove": {
    label: "Member removed",
    describe: (d) => (d.left ? "left the project" : "removed a member"),
  },
  "role.create": { label: "Role created", describe: (d) => `created the role${quoted(d.name)}` },
  "role.update": { label: "Role changed", describe: () => "changed a role" },
  "role.delete": { label: "Role deleted", describe: (d) => `deleted the role${quoted(d.name)}` },
  "invitation.create": {
    label: "Invitation created",
    describe: (d) => `invited ${text(d.email) || "someone"} as ${text(d.role) || "a member"}`,
  },
  "invitation.revoke": { label: "Invitation revoked", describe: () => "revoked an invitation" },
  "locales.update": {
    label: "Locales changed",
    describe: (d) =>
      `changed the locales${Array.isArray(d.locales) ? ` to ${d.locales.join(", ")}` : ""}`,
  },
  "schema.apply": {
    label: "Schema changed",
    describe: (d) =>
      `applied ${typeof d.opCount === "number" ? `${d.opCount} schema change${d.opCount === 1 ? "" : "s"}` : "schema changes"}${quoted(d.title)}`,
  },
  "entry.create": {
    label: "Entry created",
    describe: (d) => `created ${d.model ? `a ${text(d.model)} entry` : "an entry"}`,
  },
  "entry.publish": {
    label: "Entry published",
    describe: (d) => `published an entry${d.stage ? ` to ${text(d.stage)}` : ""}`,
  },
  "entry.unpublish": {
    label: "Entry unpublished",
    describe: (d) => `unpublished an entry${d.stage ? ` from ${text(d.stage)}` : ""}`,
  },
  "entry.delete": { label: "Entry deleted", describe: () => "deleted an entry" },
  "token.create": {
    label: "API token created",
    describe: (d) => `created the API token${quoted(d.name)}`,
  },
  "token.revoke": {
    label: "API token revoked",
    describe: (d) => `revoked the API token${quoted(d.name)}`,
  },
  "token.update": {
    label: "API token IP allowlist changed",
    describe: (d) => `changed the IP allowlist of the API token${quoted(d.name)}`,
  },
  "previewUrl.create": { label: "Preview URL added", describe: () => "added a preview URL" },
  "previewUrl.update": { label: "Preview URL changed", describe: () => "changed a preview URL" },
  "previewUrl.remove": {
    label: "Preview URL removed",
    describe: (d) => `removed the preview URL${quoted(d.name)}`,
  },
  "previewLink.create": {
    label: "Preview link shared",
    describe: (d) => `shared the preview link${quoted(d.name)}`,
  },
  "previewLink.revoke": {
    label: "Preview link revoked",
    describe: (d) => `revoked the preview link${quoted(d.name)}`,
  },
  "asset.create": { label: "Asset uploaded", describe: (d) => `uploaded${quoted(d.fileName)}` },
  "asset.delete": { label: "Asset deleted", describe: (d) => `deleted${quoted(d.fileName)}` },
  "asset.replace": {
    label: "Asset file replaced",
    describe: (d) => `replaced the file of${quoted(d.fileName)}`,
  },
  "asset.visibility": {
    label: "Asset visibility changed",
    describe: (d) => `made${quoted(d.fileName)} ${String(d.visibility ?? "")}`,
  },
  "webhook.create": {
    label: "Webhook created",
    describe: (d) => `created the webhook${quoted(d.name)}`,
  },
  "webhook.update": {
    label: "Webhook changed",
    describe: (d) =>
      d.rotatedSecret ? "rotated a webhook's secret" : `changed the webhook${quoted(d.name)}`,
  },
  "webhook.delete": {
    label: "Webhook deleted",
    describe: (d) => `deleted the webhook${quoted(d.name)}`,
  },
  "preset.create": {
    label: "Block preset created",
    describe: (d) => `created the block preset${quoted(d.name)}`,
  },
  "preset.delete": {
    label: "Block preset deleted",
    describe: (d) => `deleted the block preset${quoted(d.name)}`,
  },
  "glossary.update": { label: "Glossary changed", describe: () => "changed the glossary" },
  "brandKit.update": { label: "Brand kit changed", describe: () => "changed the brand kit" },
  "publicAccess.update": {
    label: "Public API changed",
    describe: (d) =>
      Array.isArray(d.after) && d.after.length > 0
        ? `made ${d.after.length} model${d.after.length === 1 ? "" : "s"} public`
        : "turned public API access off",
  },
  // Stages (convex/stages.ts)
  "stage.create": { label: "Stage added", describe: (d) => `added the stage${quoted(d.stage)}` },
  "stage.update": {
    label: "Stage changed",
    describe: (d) => `changed the stage${quoted(d.stage)}`,
  },
  "stage.reorder": { label: "Stages reordered", describe: () => "reordered the stages" },
  "stage.delete": {
    label: "Stage deleted",
    describe: (d) =>
      `deleted the stage${quoted(d.stage)}${typeof d.entries === "number" && d.entries > 0 ? `, taking ${d.entries} ${d.entries === 1 ? "entry" : "entries"} out of it` : ""}`,
  },
  // Versions, trash, duplicate, copy and templates
  "entry.restoreVersion": {
    label: "Version restored",
    describe: (d) =>
      `restored ${Array.isArray(d.fields) ? `${d.fields.length} field${d.fields.length === 1 ? "" : "s"} of ` : ""}an entry from its ${text(d.version) || "history"}${d.locale ? ` (${text(d.locale)})` : ""}`,
  },
  // Version retention (convex/versionRetention.ts)
  "versions.retention": {
    label: "Version history changed",
    describe: (d) =>
      typeof d.days === "number"
        ? `set versions to be kept ${d.days} day${d.days === 1 ? "" : "s"}`
        : "set versions to be kept forever",
  },
  "entry.restore": {
    label: "Entry restored",
    describe: (d) =>
      `restored an entry from the trash${Array.isArray(d.stages) && d.stages.length > 0 ? ` into ${d.stages.join(", ")}` : ""}`,
  },
  "entry.purge": {
    label: "Entry deleted for good",
    describe: () => "deleted an entry from the trash for good",
  },
  "entry.duplicate": { label: "Entry duplicated", describe: () => "duplicated an entry" },
  "entry.copy": {
    label: "Entry copied",
    describe: () => "copied an entry from another environment",
  },
  "template.create": {
    label: "Entry template created",
    describe: (d) => `saved the ${text(d.model) || "entry"} template${quoted(d.name)}`,
  },
  "template.delete": {
    label: "Entry template deleted",
    describe: (d) => `deleted the ${text(d.model) || "entry"} template${quoted(d.name)}`,
  },
  // Scheduling and releases
  "schedule.create": {
    label: "Publish scheduled",
    describe: (d) =>
      `scheduled an entry to ${text(d.action) || "publish"}${typeof d.runAt === "number" ? ` on ${new Date(d.runAt).toLocaleString()}` : ""}`,
  },
  "schedule.update": {
    label: "Schedule moved",
    describe: (d) =>
      `moved a scheduled ${text(d.action) || "publish"}${typeof d.runAt === "number" ? ` to ${new Date(d.runAt).toLocaleString()}` : ""}`,
  },
  "schedule.cancel": {
    label: "Schedule cancelled",
    describe: (d) => `cancelled a scheduled ${text(d.action) || "publish"}`,
  },
  "schedule.fail": {
    label: "Scheduled action failed",
    describe: (d) =>
      `couldn't ${text(d.action) || "publish"} an entry as scheduled${d.message ? `: ${text(d.message)}` : ""}`,
  },
  "release.create": {
    label: "Release created",
    describe: (d) => `created the release${quoted(d.name)}`,
  },
  "release.update": {
    label: "Release changed",
    describe: (d) => `changed the release${quoted(d.name)}`,
  },
  "release.delete": {
    label: "Release deleted",
    describe: (d) => `deleted the release${quoted(d.name)}`,
  },
  "release.merge": {
    label: "Releases merged",
    describe: (d) =>
      `merged${quoted(d.from)} into${quoted(d.into)}${typeof d.moved === "number" ? ` (${d.moved} ${d.moved === 1 ? "entry" : "entries"} moved)` : ""}`,
  },
  "release.schedule": {
    label: "Release scheduled",
    describe: (d) =>
      typeof d.runAt === "number"
        ? `scheduled the release${quoted(d.name)} for ${new Date(d.runAt).toLocaleString()}`
        : `unscheduled the release${quoted(d.name)}`,
  },
  "release.run": { label: "Release run", describe: (d) => `ran the release${quoted(d.name)}` },
  "release.item.remove": {
    label: "Release entry removed",
    describe: (d) =>
      `removed a deleted entry from the release${quoted(d.name)}${d.reason ? ` (${text(d.reason)})` : ""}`,
  },
  // Content freeze and find & replace
  "freeze.create": {
    label: "Content freeze created",
    describe: (d) => `created the content freeze${quoted(d.name)}`,
  },
  "freeze.update": {
    label: "Content freeze changed",
    describe: (d) => `changed the content freeze${quoted(d.name)}`,
  },
  "freeze.end": {
    label: "Content freeze ended",
    describe: (d) => `ended the content freeze${quoted(d.name)}`,
  },
  "freeze.delete": {
    label: "Content freeze deleted",
    describe: (d) => `deleted the content freeze${quoted(d.name)}`,
  },
  "freeze.override": {
    label: "Freeze override granted",
    describe: (d) =>
      `allowed changes during the content freeze${quoted(d.name)}${d.note ? `: ${text(d.note)}` : ""}`,
  },
  "freeze.bypass": {
    label: "Freeze bypassed",
    describe: (d) =>
      `made a ${text(d.action) || "change"}${d.stage ? ` to ${text(d.stage)}` : ""} during the content freeze${quoted(d.name)}`,
  },
  "content.replace": {
    label: "Find & replace",
    describe: (d) =>
      `replaced${quoted(d.find)} with${quoted(d.replace) || " nothing"}${typeof d.replaced === "number" ? ` (${d.replaced} match${d.replaced === 1 ? "" : "es"}${Array.isArray(d.entries) ? ` in ${d.entries.length} ${d.entries.length === 1 ? "entry" : "entries"}` : ""})` : ""}`,
  },
  // Content migrations (convex/migrations.ts)
  "migration.apply": {
    label: "Migration run",
    describe: (d) =>
      `ran the migration${quoted(d.name)}${typeof d.changed === "number" ? `: ${d.changed} changed, ${typeof d.created === "number" ? d.created : 0} created${typeof d.failed === "number" && d.failed > 0 ? `, ${d.failed} failed` : ""}` : ""}`,
  },
  // Review workflows (convex/workflows.ts)
  "workflow.create": {
    label: "Workflow created",
    describe: (d) => `created the workflow${quoted(d.name)}`,
  },
  "workflow.update": {
    label: "Workflow changed",
    describe: (d) => `changed the workflow${quoted(d.name)}`,
  },
  "workflow.delete": {
    label: "Workflow deleted",
    describe: (d) => `deleted the workflow${quoted(d.name)}`,
  },
  "entry.transition": {
    label: "Entry moved",
    describe: (d) =>
      `moved an entry${d.from ? ` from${quoted(d.from)}` : ""} to${quoted(d.to)}${d.comment ? `: ${text(d.comment)}` : ""}`,
  },
  // Persisted queries (convex/persistedQueries.ts)
  "persistedQuery.register": {
    label: "Persisted queries registered",
    describe: (d) =>
      `registered ${Number(d.created ?? 0)} persisted ${d.created === 1 ? "query" : "queries"}${Number(d.pruned ?? 0) > 0 ? ` and deleted ${Number(d.pruned)}` : ""}`,
  },
  "persistedQuery.delete": {
    label: "Persisted query deleted",
    describe: (d) => `deleted the persisted query${quoted(d.name)}`,
  },
  "persistedQuery.lockdown": {
    label: "Persisted query lockdown changed",
    describe: (d) => (d.enabled ? "allowed only persisted queries" : "allowed any query again"),
  },
  // Studio theming (components/branding, docs/THEMING.md)
  "branding.update": {
    label: "Theme changed",
    describe: (d) => (d.reset ? "reset the project's theme" : "changed the project's theme"),
  },
  // Segments and variants (docs/VARIANTS.md)
  "segment.create": {
    label: "Segment added",
    describe: (d) => `added the segment${quoted(d.name)}`,
  },
  "segment.update": {
    label: "Segment changed",
    describe: (d) => `changed the segment${quoted(d.apiId)}`,
  },
  "segment.delete": {
    label: "Segment deleted",
    describe: (d) => `deleted the segment${quoted(d.name)}`,
  },
  "variants.settings": {
    label: "Variant limit changed",
    describe: (d) => `allowed ${Number(d.maxVariantsPerEntry ?? 0)} variants per entry`,
  },
  "variant.create": {
    label: "Variant added",
    describe: (d) => `added a variant${quoted(d.name)} to an entry`,
  },
  "variant.publish": {
    label: "Variant published",
    describe: (d) => `published a variant${d.stage ? ` to ${text(d.stage)}` : ""}`,
  },
  "variant.unpublish": {
    label: "Variant unpublished",
    describe: (d) => `unpublished a variant${d.stage ? ` from ${text(d.stage)}` : ""}`,
  },
  "variant.delete": {
    label: "Variant deleted",
    describe: (d) => `deleted a variant${quoted(d.name)}`,
  },
};

/** The target types audit entries use, with the label the Studio shows. */
const TARGET_TYPES: Record<string, string> = {
  project: "Project",
  user: "Member",
  role: "Role",
  invitation: "Invitation",
  environment: "Environment",
  schemaChangeset: "Schema change",
  entry: "Entry",
  apiToken: "Token or link",
  previewUrl: "Preview URL",
  asset: "Asset",
  webhook: "Webhook",
  componentPreset: "Block preset",
  release: "Release",
  freeze: "Content freeze",
  entryTemplate: "Entry template",
  workflow: "Workflow",
  migration: "Migration",
  branding: "Theme",
  segment: "Segment",
};

const RANGES = [
  { value: "any", label: "Any time", ms: 0 },
  { value: "24h", label: "Last 24 hours", ms: 24 * 60 * 60_000 },
  { value: "7d", label: "Last 7 days", ms: 7 * 24 * 60 * 60_000 },
  { value: "30d", label: "Last 30 days", ms: 30 * 24 * 60 * 60_000 },
] as const;

const ALL = "all";

/** The project's audit log, with filters and export; needs audit:read. */
export function AuditSection() {
  const workspace = useWorkspace();
  const [action, setAction] = createSignal<string>(ALL);
  const [actor, setActor] = createSignal<string>(ALL);
  const [target, setTarget] = createSignal<string>(ALL);
  const [range, setRange] = createSignal<string>("any");
  // Fixed when the range is chosen, so the subscription's arguments stay put.
  const [from, setFrom] = createSignal<number | undefined>(undefined);
  const [exporting, setExporting] = createSignal(false);
  const exportLog = useConvexAction(api.audit.exportLog);

  const filters = () => ({
    projectId: workspace().project._id,
    ...(action() !== ALL ? { action: action() } : {}),
    ...(actor() !== ALL ? { actorId: actor() } : {}),
    ...(target() !== ALL ? { targetType: target() } : {}),
    ...(from() !== undefined ? { from: from() } : {}),
  });
  const filtered = () =>
    action() !== ALL || actor() !== ALL || target() !== ALL || range() !== "any";

  const download = async (format: "csv" | "jsonl") => {
    setExporting(true);
    try {
      const file = await exportLog({ ...filters(), format });
      const url = URL.createObjectURL(
        new Blob([file.content], {
          type: format === "csv" ? "text/csv" : "application/x-ndjson",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = file.filename;
      link.click();
      URL.revokeObjectURL(url);
      toast(`Exported ${file.rows} ${file.rows === 1 ? "entry" : "entries"}`, {
        description: file.truncated
          ? "That's the most one export holds: narrow the filters for the rest."
          : file.filename,
      });
    } catch (error) {
      toast("Couldn't export the audit log", { description: toAppError(error).message });
    } finally {
      setExporting(false);
    }
  };

  return (
    <SettingsSection
      id="audit-log"
      title="Audit log"
      description="Who changed what in this project: schema, content, members, roles, tokens, webhooks and settings. Entries are kept for good."
      actions={
        <Menu>
          <MenuTrigger
            data-variant="outline"
            disabled={exporting()}
            aria-label="Export the audit log"
          >
            <Icon name="arrowDown" class="size-3.5" />
            {exporting() ? "Exporting…" : "Export"}
            <Icon name="chevronDown" class="size-3 text-muted" />
          </MenuTrigger>
          <MenuContent align="end" class="min-w-48">
            <MenuItem onSelect={() => void download("csv")}>
              <MenuItemIcon>
                <Icon name="fileText" class="size-4" />
              </MenuItemIcon>
              CSV
            </MenuItem>
            <MenuItem onSelect={() => void download("jsonl")}>
              <MenuItemIcon>
                <Icon name="braces" class="size-4" />
              </MenuItemIcon>
              JSON Lines
            </MenuItem>
          </MenuContent>
        </Menu>
      }
    >
      <Toolbar label="Audit log filters">
        <FilterSelect
          label="Action"
          icon="zap"
          value={action()}
          onChange={setAction}
          options={[
            { value: ALL, label: "All actions" },
            ...Object.entries(ACTIONS).map(([value, info]) => ({ value, label: info.label })),
          ]}
        />
        <Loading
          fallback={
            <FilterSelect
              label="Actor"
              icon="users"
              value={ALL}
              onChange={setActor}
              options={[{ value: ALL, label: "Anyone" }]}
            />
          }
        >
          <ActorFilter value={actor()} onChange={setActor} />
        </Loading>
        <FilterSelect
          label="Target"
          icon="box"
          value={target()}
          onChange={setTarget}
          options={[
            { value: ALL, label: "Any target" },
            ...Object.entries(TARGET_TYPES).map(([value, label]) => ({ value, label })),
          ]}
        />
        <FilterSelect
          label="Time"
          icon="calendar"
          value={range()}
          onChange={(value) => {
            setRange(value);
            const ms = RANGES.find((option) => option.value === value)?.ms ?? 0;
            setFrom(ms > 0 ? Date.now() - ms : undefined);
          }}
          options={RANGES.map(({ value, label }) => ({ value, label }))}
        />
        <Show when={filtered()}>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setAction(ALL);
              setActor(ALL);
              setTarget(ALL);
              setRange("any");
              setFrom(undefined);
            }}
          >
            Clear filters
          </Button>
        </Show>
      </Toolbar>
      <Card flush>
        <AuditTable filters={filters()} filtered={filtered()} />
      </Card>
    </SettingsSection>
  );
}

/** A compact filter dropdown for a log toolbar (also used by the Organization page's Activity). */
export function FilterSelect(props: {
  label: string;
  icon: IconName;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <Select<string>
      value={props.value}
      onValueChange={(value) => {
        if (typeof value === "string") props.onChange(value);
      }}
      itemToLabel={(value) =>
        props.options.find((option) => option.value === value)?.label ?? value
      }
    >
      <SelectTrigger
        aria-label={props.label}
        title={props.label}
        class="h-8 min-w-0 gap-1.5 px-2.5 text-[0.8125rem]"
      >
        <Icon name={props.icon} class="size-3.5 shrink-0 text-muted" />
        <SelectValue />
        <Icon name="chevronDown" class="size-3 shrink-0 text-muted" />
      </SelectTrigger>
      <SelectContent class="max-h-80">
        <For each={props.options}>
          {(option) => <SelectItem value={option.value}>{option.label}</SelectItem>}
        </For>
      </SelectContent>
    </Select>
  );
}

function ActorFilter(props: { value: string; onChange: (value: string) => void }) {
  const workspace = useWorkspace();
  const actors = useQuery(() =>
    convexQuery(api.audit.actors, { projectId: workspace().project._id }),
  );
  return (
    <FilterSelect
      label="Actor"
      icon="users"
      value={props.value}
      onChange={props.onChange}
      options={[
        { value: ALL, label: "Anyone" },
        ...actors.data.map((actor) => ({
          value: actor.id,
          label: actor.kind === "token" ? `${actor.name} (API token)` : actor.name,
        })),
      ]}
    />
  );
}

function AuditTable(props: { filters: AuditFilters; filtered: boolean }) {
  const log = createPaginatedQuery(api.audit.list, () => props.filters, { initialNumItems: 30 });
  return (
    <Show when={log.status() !== "LoadingFirstPage"} fallback={<RowsSkeleton rows={6} />}>
      <Show
        when={log.results().length > 0}
        fallback={
          <EmptyState
            icon="history"
            title={props.filtered ? "Nothing matches these filters" : "Nothing recorded yet"}
            description={
              props.filtered
                ? "Try another action, person or time range."
                : "Changes to the schema, content, members and settings show up here."
            }
          />
        }
      >
        <div class={tableClasses.scroller}>
          <table class={tableClasses.table} aria-label="Audit log">
            <thead class={tableClasses.head}>
              <tr>
                <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>Who</th>
                <th class={tableClasses.headCell}>What</th>
                <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>Target</th>
                <th class={tableClasses.headCell}>When</th>
                <th class={tableClasses.headCell}>
                  <span class="sr-only">Details</span>
                </th>
              </tr>
            </thead>
            <For each={log.results()}>{(entry) => <AuditRow entry={entry} />}</For>
          </table>
        </div>
        <Show when={log.status() !== "Exhausted"}>
          <div class="flex justify-center border-t border-line px-4 py-3">
            <Button
              variant="outline"
              size="sm"
              disabled={log.status() === "LoadingMore"}
              onClick={() => log.loadMore(30)}
            >
              {log.status() === "LoadingMore" ? "Loading…" : "Load more"}
            </Button>
          </div>
        </Show>
      </Show>
    </Show>
  );
}

/** One log entry; its details open in a row underneath. */
function AuditRow(props: { entry: AuditEntry }) {
  const [open, setOpen] = createSignal(false);
  const details = (): Details => props.entry.details ?? {};
  const what = () => {
    const sentence =
      ACTIONS[props.entry.action]?.describe(details()) ?? props.entry.action.replace(".", " ");
    return sentence.charAt(0).toUpperCase() + sentence.slice(1);
  };
  const detailsId = () => `audit-details-${props.entry._id}`;

  return (
    <tbody>
      <tr class={tableClasses.row}>
        <td class={`${tableClasses.cell} ${tableClasses.hideBelow.md}`}>
          <span class="inline-flex items-center gap-2">
            <Show
              when={props.entry.actor.kind === "token"}
              fallback={<Avatar name={props.entry.actor.name} size="xs" />}
            >
              <span class="flex size-5 items-center justify-center rounded-full bg-slate-100 text-muted dark:bg-white/10">
                <Icon name="key" class="size-3" />
              </span>
            </Show>
            <span
              class={props.entry.actor.kind === "system" ? "text-muted" : "font-medium text-ink"}
            >
              {props.entry.actor.name}
            </span>
          </span>
        </td>
        <td class={tableClasses.cell}>
          <div class="flex min-w-0 flex-col gap-0.5">
            <span class="wrap-anywhere">{what()}</span>
            <span class="font-mono text-xs break-all text-muted">{props.entry.action}</span>
          </div>
        </td>
        <td class={`${tableClasses.cell} ${tableClasses.hideBelow.md}`}>
          <span class="inline-flex flex-wrap items-center gap-x-1.5 text-[0.8125rem]">
            <span class="text-muted">
              {TARGET_TYPES[props.entry.targetType] ?? props.entry.targetType}
            </span>
            <Mono title={props.entry.targetId}>{props.entry.targetId.slice(0, 8)}</Mono>
          </span>
        </td>
        <td class={`${tableClasses.cell} text-[0.8125rem] whitespace-nowrap text-muted`}>
          <RelativeTime time={props.entry._creationTime} />
        </td>
        <td class={`${tableClasses.cell} w-px`}>
          <IconButton
            icon={open() ? "chevronDown" : "chevronRight"}
            label={open() ? "Hide details" : "Show details"}
            variant="ghost"
            size="sm"
            aria-expanded={open() ? "true" : "false"}
            aria-controls={detailsId()}
            onClick={() => {
              setOpen(!open());
            }}
          />
        </td>
      </tr>
      <Show when={open()}>
        <tr id={detailsId()}>
          <td colspan={5} class="border-b border-line bg-canvas px-4 py-3">
            <dl class="m-0 grid gap-x-6 gap-y-1.5 text-xs sm:grid-cols-[8rem_minmax(0,1fr)]">
              <dt class="text-muted">Time</dt>
              <dd class="m-0">{new Date(props.entry._creationTime).toLocaleString()}</dd>
              <dt class="text-muted">Actor</dt>
              <dd class="m-0">
                {props.entry.actor.name}{" "}
                <span class="font-mono break-all">{props.entry.actor.id}</span>
              </dd>
              <dt class="text-muted">Target id</dt>
              <dd class="m-0 font-mono break-all">{props.entry.targetId}</dd>
              <Show when={props.entry.environmentId}>
                {(environmentId) => (
                  <>
                    <dt class="text-muted">Environment</dt>
                    <dd class="m-0 font-mono break-all">{environmentId()}</dd>
                  </>
                )}
              </Show>
            </dl>
            <Show when={props.entry.details !== undefined}>
              <pre class="m-0 mt-3 max-h-64 overflow-auto rounded-md border border-line bg-surface p-2.5 font-mono text-xs leading-5 break-all whitespace-pre-wrap">
                {JSON.stringify(props.entry.details, null, 2)}
              </pre>
            </Show>
          </td>
        </tr>
      </Show>
    </tbody>
  );
}
