import { useQuery } from "@tanstack/solid-query";
import { convexQuery, createPaginatedQuery, useConvexAction } from "@tessera/convex-solid";
import {
  Avatar,
  Button,
  Card,
  EmptyState,
  Icon,
  IconButton,
  RelativeTime,
  Toolbar,
  tableClasses,
} from "@tessera/ui";
import { Menu, MenuContent, MenuItem, MenuItemIcon, MenuTrigger } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { createSignal, For, Loading, Show } from "solid-js";
import { FilterSelect } from "~/components/settings/AuditSection";
import { Mono, RowsSkeleton, SettingsSection } from "~/components/settings/parts";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";

type ActivityEntry = FunctionReturnType<typeof api.instanceAudit.list>["page"][number];
type ActivityFilters = Omit<FunctionArgs<typeof api.instanceAudit.list>, "paginationOpts">;
type Details = Record<string, unknown>;

const text = (value: unknown) => (typeof value === "string" ? value : "");
const quoted = (value: unknown) => (typeof value === "string" && value ? ` “${value}”` : "");
const count = (value: unknown) => (Array.isArray(value) ? value.length : 0);

const REASONS: Record<string, string> = {
  scim: " (identity provider)",
  studio: " (Organization page)",
};

/**
 * Every instance action (convex/lib/directory.ts `InstanceAuditAction`): its filter label and how a
 * row says what happened, after the actor's name. `target` is the target user's name, if known.
 */
const ACTIONS: Record<
  string,
  { label: string; describe: (details: Details, target: string) => string }
> = {
  "sso.update": {
    label: "SSO connection saved",
    describe: (d) => `saved the SSO connection${quoted(d.name)}`,
  },
  "sso.remove": { label: "SSO connection removed", describe: () => "removed the SSO connection" },
  "sso.signIn": { label: "Signed in with SSO", describe: () => "signed in with SSO" },
  "user.provision": {
    label: "User provisioned",
    describe: (d, target) =>
      d.source === "scim"
        ? `provisioned ${text(d.userName) || target}`
        : `joined with SSO${d.email ? ` as ${text(d.email)}` : ""}`,
  },
  "user.update": { label: "User updated", describe: (_d, target) => `updated ${target}` },
  "user.deactivate": {
    label: "User deactivated",
    describe: (d, target) => `deactivated ${target}${REASONS[text(d.reason)] ?? ""}`,
  },
  "user.reactivate": {
    label: "User reactivated",
    describe: (_d, target) => `reactivated ${target}`,
  },
  "user.delete": {
    label: "User deprovisioned",
    describe: (d, target) => `deprovisioned ${text(d.userName) || target}`,
  },
  "scimToken.create": {
    label: "SCIM token created",
    describe: (d) => `created the SCIM token${quoted(d.name)}`,
  },
  "scimToken.revoke": {
    label: "SCIM token revoked",
    describe: (d) => `revoked the SCIM token${quoted(d.name)}`,
  },
  "group.create": {
    label: "Group created",
    describe: (d) =>
      `created the group${quoted(d.displayName)}${count(d.members) ? ` with ${count(d.members)} ${count(d.members) === 1 ? "member" : "members"}` : ""}`,
  },
  "group.update": {
    label: "Group changed",
    describe: (d) => {
      const changes = [
        count(d.added) ? `added ${count(d.added)}` : "",
        count(d.removed) ? `removed ${count(d.removed)}` : "",
      ].filter(Boolean);
      return `changed the group${quoted(d.displayName)}${changes.length ? `: ${changes.join(", ")}` : ""}`;
    },
  },
  "group.delete": {
    label: "Group deleted",
    describe: (d) => `deleted the group${quoted(d.displayName)}`,
  },
  "branding.update": {
    label: "Theme changed",
    describe: (d) => (d.reset ? "reset the Studio's theme" : "changed the Studio's theme"),
  },
};

const TARGET_TYPES: Record<string, string> = {
  user: "User",
  ssoConnection: "SSO connection",
  scimToken: "SCIM token",
  group: "Group",
  branding: "Theme",
};

const RANGES = [
  { value: "any", label: "Any time", ms: 0 },
  { value: "24h", label: "Last 24 hours", ms: 24 * 60 * 60_000 },
  { value: "7d", label: "Last 7 days", ms: 7 * 24 * 60 * 60_000 },
  { value: "30d", label: "Last 30 days", ms: 30 * 24 * 60 * 60_000 },
] as const;

const ALL = "all";

/** The instance audit log: SSO, SCIM and member changes, with filters and export. */
export function ActivitySection() {
  const [action, setAction] = createSignal<string>(ALL);
  const [actor, setActor] = createSignal<string>(ALL);
  const [range, setRange] = createSignal<string>("any");
  // Fixed when the range is chosen, so the subscription's arguments stay put.
  const [from, setFrom] = createSignal<number | undefined>(undefined);
  const [exporting, setExporting] = createSignal(false);
  const exportLog = useConvexAction(api.instanceAudit.exportLog);

  const filters = (): ActivityFilters => ({
    ...(action() !== ALL ? { action: action() } : {}),
    ...(actor() !== ALL ? { actorId: actor() } : {}),
    ...(from() !== undefined ? { from: from() } : {}),
  });
  const filtered = () => action() !== ALL || actor() !== ALL || range() !== "any";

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
      toast("Couldn't export the activity", { description: toAppError(error).message });
    } finally {
      setExporting(false);
    }
  };

  return (
    <SettingsSection
      id="activity"
      title="Activity"
      description="Single sign-on settings and sign-ins, provisioning by your identity provider, and members deactivated or reactivated. Project changes are in each project's audit log."
      actions={
        <Menu>
          <MenuTrigger
            data-variant="outline"
            disabled={exporting()}
            aria-label="Export the activity"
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
      <Toolbar label="Activity filters">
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
              setRange("any");
              setFrom(undefined);
            }}
          >
            Clear filters
          </Button>
        </Show>
      </Toolbar>
      <Card flush>
        <ActivityTable filters={filters()} filtered={filtered()} />
      </Card>
    </SettingsSection>
  );
}

function ActorFilter(props: { value: string; onChange: (value: string) => void }) {
  const actors = useQuery(() => convexQuery(api.instanceAudit.actors, {}));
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
          label: actor.kind === "token" ? `${actor.name} (SCIM token)` : actor.name,
        })),
      ]}
    />
  );
}

function ActivityTable(props: { filters: ActivityFilters; filtered: boolean }) {
  const log = createPaginatedQuery(api.instanceAudit.list, () => props.filters, {
    initialNumItems: 30,
  });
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
                : "SSO, provisioning and member changes show up here."
            }
          />
        }
      >
        <div class={tableClasses.scroller}>
          <table class={tableClasses.table} aria-label="Activity">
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
            <For each={log.results()}>{(entry) => <ActivityRow entry={entry} />}</For>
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

/** One entry; its details open in a row underneath. */
function ActivityRow(props: { entry: ActivityEntry }) {
  const [open, setOpen] = createSignal(false);
  const target = () => props.entry.targetName ?? "a user";
  /** How the Target column names it: a username, a group or token name, or the issuer. */
  const targetLabel = () => {
    const details: Details = props.entry.details ?? {};
    if (props.entry.targetType === "group") return text(details.displayName);
    if (props.entry.targetType === "scimToken") return text(details.name);
    if (props.entry.targetType === "ssoConnection") return props.entry.targetId;
    return props.entry.targetName ?? "";
  };
  const what = () => {
    const sentence =
      ACTIONS[props.entry.action]?.describe(props.entry.details ?? {}, target()) ??
      props.entry.action.replace(".", " ");
    return sentence.charAt(0).toUpperCase() + sentence.slice(1);
  };
  const detailsId = () => `activity-details-${props.entry._id}`;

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
            <Show
              when={targetLabel()}
              fallback={
                <Mono title={props.entry.targetId}>{props.entry.targetId.slice(0, 8)}</Mono>
              }
            >
              {(label) => (
                <span class="max-w-56 truncate text-ink" title={props.entry.targetId}>
                  {label()}
                </span>
              )}
            </Show>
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
            onClick={() => setOpen(!open())}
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
