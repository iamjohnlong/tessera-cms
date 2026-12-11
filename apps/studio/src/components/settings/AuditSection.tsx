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
import { locale, t } from "~/i18n";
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
  "project.create": {
    get label() {
      return t("auditSection.projectCreated");
    },
    describe: () => t("auditSection.createdTheProject"),
  },
  "member.join": {
    get label() {
      return t("auditSection.memberJoined");
    },
    describe: () => t("auditSection.joinedTheProject"),
  },
  "member.role": {
    get label() {
      return t("auditSection.memberRoleChanged");
    },
    describe: (d) =>
      t("auditSection.changedAMembersRole", { value: d.to ? ` to ${text(d.to)}` : "" }),
  },
  "member.remove": {
    get label() {
      return t("auditSection.memberRemoved");
    },
    describe: (d) => (d.left ? t("auditSection.leftTheProject") : t("auditSection.removedAMember")),
  },
  "role.create": {
    get label() {
      return t("auditSection.roleCreated");
    },
    describe: (d) => t("auditSection.createdTheRole", { name: quoted(d.name) }),
  },
  "role.update": {
    get label() {
      return t("auditSection.roleChanged");
    },
    describe: () => t("auditSection.changedARole"),
  },
  "role.delete": {
    get label() {
      return t("auditSection.roleDeleted");
    },
    describe: (d) => t("auditSection.deletedTheRole", { name: quoted(d.name) }),
  },
  "invitation.create": {
    get label() {
      return t("auditSection.invitationCreated");
    },
    describe: (d) =>
      t("auditSection.invitedAs", {
        email: text(d.email) || "someone",
        role: text(d.role) || t("auditSection.aMember"),
      }),
  },
  "invitation.revoke": {
    get label() {
      return t("auditSection.invitationRevoked");
    },
    describe: () => t("auditSection.revokedAnInvitation"),
  },
  "locales.update": {
    get label() {
      return t("auditSection.localesChanged");
    },
    describe: (d) =>
      t("auditSection.changedTheLocales", {
        value: Array.isArray(d.locales) ? ` to ${d.locales.join(", ")}` : "",
      }),
  },
  "schema.apply": {
    get label() {
      return t("auditSection.schemaChanged");
    },
    describe: (d) =>
      t("auditSection.applied", {
        value:
          typeof d.opCount === "number"
            ? t("auditSection.schema", { opCount: d.opCount })
            : t("auditSection.schemaChanges"),
        title: quoted(d.title),
      }),
  },
  "entry.create": {
    get label() {
      return t("auditSection.entryCreated");
    },
    describe: (d) =>
      t("auditSection.created", {
        value: d.model
          ? t("auditSection.aEntry", { model: text(d.model) })
          : t("auditSection.anEntry"),
      }),
  },
  "entry.publish": {
    get label() {
      return t("common.entryPublished");
    },
    describe: (d) =>
      t("auditSection.publishedAnEntry", { value: d.stage ? ` to ${text(d.stage)}` : "" }),
  },
  "entry.unpublish": {
    get label() {
      return t("common.entryUnpublished");
    },
    describe: (d) =>
      t("auditSection.unpublishedAnEntry", { value: d.stage ? ` from ${text(d.stage)}` : "" }),
  },
  "entry.delete": {
    get label() {
      return t("common.entryDeleted");
    },
    describe: () => t("auditSection.deletedAnEntry"),
  },
  "token.create": {
    get label() {
      return t("auditSection.apiTokenCreated");
    },
    describe: (d) => t("auditSection.createdTheApiToken", { name: quoted(d.name) }),
  },
  "token.revoke": {
    get label() {
      return t("auditSection.apiTokenRevoked");
    },
    describe: (d) => t("auditSection.revokedTheApiToken", { name: quoted(d.name) }),
  },
  "token.update": {
    get label() {
      return t("auditSection.apiTokenIpAllowlistChanged");
    },
    describe: (d) => t("auditSection.changedTheIpAllowlistOfThe", { name: quoted(d.name) }),
  },
  "previewUrl.create": {
    get label() {
      return t("auditSection.previewUrlAdded");
    },
    describe: () => t("auditSection.addedAPreviewUrl"),
  },
  "previewUrl.update": {
    get label() {
      return t("auditSection.previewUrlChanged");
    },
    describe: () => t("auditSection.changedAPreviewUrl"),
  },
  "previewUrl.remove": {
    get label() {
      return t("auditSection.previewUrlRemoved");
    },
    describe: (d) => t("auditSection.removedThePreviewUrl", { name: quoted(d.name) }),
  },
  "previewLink.create": {
    get label() {
      return t("auditSection.previewLinkShared");
    },
    describe: (d) => t("auditSection.sharedThePreviewLink", { name: quoted(d.name) }),
  },
  "previewLink.revoke": {
    get label() {
      return t("auditSection.previewLinkRevoked");
    },
    describe: (d) => t("auditSection.revokedThePreviewLink", { name: quoted(d.name) }),
  },
  "asset.create": {
    get label() {
      return t("common.assetUploaded");
    },
    describe: (d) => `uploaded${quoted(d.fileName)}`,
  },
  "asset.delete": {
    get label() {
      return t("common.assetDeleted");
    },
    describe: (d) => `deleted${quoted(d.fileName)}`,
  },
  "asset.replace": {
    get label() {
      return t("auditSection.assetFileReplaced");
    },
    describe: (d) => t("auditSection.replacedTheFileOf", { fileName: quoted(d.fileName) }),
  },
  "asset.visibility": {
    get label() {
      return t("auditSection.assetVisibilityChanged");
    },
    describe: (d) =>
      t("auditSection.made", {
        fileName: quoted(d.fileName),
        visibility: String(d.visibility ?? ""),
      }),
  },
  "webhook.create": {
    get label() {
      return t("auditSection.webhookCreated");
    },
    describe: (d) => t("auditSection.createdTheWebhook", { name: quoted(d.name) }),
  },
  "webhook.update": {
    get label() {
      return t("auditSection.webhookChanged");
    },
    describe: (d) =>
      d.rotatedSecret
        ? t("auditSection.rotatedAWebhooksSecret")
        : t("auditSection.changedTheWebhook", { name: quoted(d.name) }),
  },
  "webhook.delete": {
    get label() {
      return t("auditSection.webhookDeleted");
    },
    describe: (d) => t("auditSection.deletedTheWebhook", { name: quoted(d.name) }),
  },
  "preset.create": {
    get label() {
      return t("auditSection.blockPresetCreated");
    },
    describe: (d) => t("auditSection.createdTheBlockPreset", { name: quoted(d.name) }),
  },
  "preset.delete": {
    get label() {
      return t("auditSection.blockPresetDeleted");
    },
    describe: (d) => t("auditSection.deletedTheBlockPreset", { name: quoted(d.name) }),
  },
  "glossary.update": {
    get label() {
      return t("auditSection.glossaryChanged");
    },
    describe: () => t("auditSection.changedTheGlossary"),
  },
  "brandKit.update": {
    get label() {
      return t("auditSection.brandKitChanged");
    },
    describe: () => t("auditSection.changedTheBrandKit"),
  },
  "publicAccess.update": {
    get label() {
      return t("auditSection.publicApiChanged");
    },
    describe: (d) =>
      Array.isArray(d.after) && d.after.length > 0
        ? t("auditSection.madePublic", { count: d.after.length })
        : t("auditSection.turnedPublicApiAccessOff"),
  },
  // Stages (convex/stages.ts)
  "stage.create": {
    get label() {
      return t("auditSection.stageAdded");
    },
    describe: (d) => t("auditSection.addedTheStage", { stage: quoted(d.stage) }),
  },
  "stage.update": {
    get label() {
      return t("auditSection.stageChanged");
    },
    describe: (d) => t("auditSection.changedTheStage", { stage: quoted(d.stage) }),
  },
  "stage.reorder": {
    get label() {
      return t("auditSection.stagesReordered");
    },
    describe: () => t("auditSection.reorderedTheStages"),
  },
  "stage.delete": {
    get label() {
      return t("auditSection.stageDeleted");
    },
    describe: (d) =>
      t("auditSection.deletedTheStage", {
        stage: quoted(d.stage),
        value:
          typeof d.entries === "number" && d.entries > 0
            ? t("auditSection.takingOutOfIt", { entries: d.entries })
            : "",
      }),
  },
  // Versions, trash, duplicate, copy and templates
  "entry.restoreVersion": {
    get label() {
      return t("auditSection.versionRestored");
    },
    describe: (d) =>
      t("auditSection.restoredAnEntryFromIts", {
        value: Array.isArray(d.fields) ? t("auditSection.of", { count: d.fields.length }) : "",
        version:
          d.version === "revision"
            ? t("auditSection.stageRevision", {
                stage: text(d.stage),
                revision: Number(d.revision),
              })
            : d.version === "snapshot"
              ? t("auditSection.draftSnapshot")
              : text(d.version) || "history",
        value2: d.locale ? ` (${text(d.locale)})` : "",
      }),
  },
  // Version retention (convex/versionRetention.ts)
  "versions.retention": {
    get label() {
      return t("auditSection.versionHistoryChanged");
    },
    describe: (d) =>
      typeof d.days === "number"
        ? t("auditSection.setVersionsToBeKept", { days: d.days })
        : t("auditSection.setVersionsToBeKeptForever"),
  },
  "entry.restore": {
    get label() {
      return t("auditSection.entryRestored");
    },
    describe: (d) =>
      t("auditSection.restoredAnEntryFromTheTrash", {
        value: Array.isArray(d.stages) && d.stages.length > 0 ? ` into ${d.stages.join(", ")}` : "",
      }),
  },
  "entry.purge": {
    get label() {
      return t("auditSection.entryDeletedForGood");
    },
    describe: () => t("auditSection.deletedAnEntryFromTheTrash"),
  },
  "entry.duplicate": {
    get label() {
      return t("auditSection.entryDuplicated");
    },
    describe: () => t("auditSection.duplicatedAnEntry"),
  },
  "entry.copy": {
    get label() {
      return t("auditSection.entryCopied");
    },
    describe: () => t("auditSection.copiedAnEntryFromAnotherEnvironment"),
  },
  "template.create": {
    get label() {
      return t("auditSection.entryTemplateCreated");
    },
    describe: (d) =>
      t("auditSection.savedTheTemplate", { model: text(d.model) || "entry", name: quoted(d.name) }),
  },
  "template.delete": {
    get label() {
      return t("auditSection.entryTemplateDeleted");
    },
    describe: (d) =>
      t("auditSection.deletedTheTemplate", {
        model: text(d.model) || "entry",
        name: quoted(d.name),
      }),
  },
  // Scheduling and releases
  "schedule.create": {
    get label() {
      return t("auditSection.publishScheduled");
    },
    describe: (d) =>
      t("auditSection.scheduledAnEntryTo", {
        action: text(d.action) || "publish",
        value:
          typeof d.runAt === "number" ? ` on ${new Date(d.runAt).toLocaleString(locale())}` : "",
      }),
  },
  "schedule.update": {
    get label() {
      return t("auditSection.scheduleMoved");
    },
    describe: (d) =>
      t("auditSection.movedAScheduled", {
        action: text(d.action) || "publish",
        value:
          typeof d.runAt === "number" ? ` to ${new Date(d.runAt).toLocaleString(locale())}` : "",
      }),
  },
  "schedule.cancel": {
    get label() {
      return t("common.scheduleCancelled");
    },
    describe: (d) => t("auditSection.cancelledAScheduled", { action: text(d.action) || "publish" }),
  },
  "schedule.fail": {
    get label() {
      return t("auditSection.scheduledActionFailed");
    },
    describe: (d) =>
      t("auditSection.couldntAnEntryAsScheduled", {
        action: text(d.action) || "publish",
        value: d.message ? `: ${text(d.message)}` : "",
      }),
  },
  "release.create": {
    get label() {
      return t("auditSection.releaseCreated");
    },
    describe: (d) => t("auditSection.createdTheRelease", { name: quoted(d.name) }),
  },
  "release.update": {
    get label() {
      return t("auditSection.releaseChanged");
    },
    describe: (d) => t("auditSection.changedTheRelease", { name: quoted(d.name) }),
  },
  "release.delete": {
    get label() {
      return t("common.releaseDeleted");
    },
    describe: (d) => t("auditSection.deletedTheRelease", { name: quoted(d.name) }),
  },
  "release.merge": {
    get label() {
      return t("auditSection.releasesMerged");
    },
    describe: (d) =>
      t("auditSection.mergedInto", {
        from: quoted(d.from),
        into: quoted(d.into),
        value: typeof d.moved === "number" ? t("auditSection.moved", { moved: d.moved }) : "",
      }),
  },
  "release.schedule": {
    get label() {
      return t("auditSection.releaseScheduled");
    },
    describe: (d) =>
      typeof d.runAt === "number"
        ? t("auditSection.scheduledTheReleaseFor", {
            name: quoted(d.name),
            date: new Date(d.runAt).toLocaleString(locale()),
          })
        : t("auditSection.unscheduledTheRelease", { name: quoted(d.name) }),
  },
  "release.run": {
    get label() {
      return t("auditSection.releaseRun");
    },
    describe: (d) => t("auditSection.ranTheRelease", { name: quoted(d.name) }),
  },
  "release.item.remove": {
    get label() {
      return t("auditSection.releaseEntryRemoved");
    },
    describe: (d) =>
      t("auditSection.removedADeletedEntryFromThe", {
        name: quoted(d.name),
        value: d.reason ? ` (${text(d.reason)})` : "",
      }),
  },
  // Content freeze and find & replace
  "freeze.create": {
    get label() {
      return t("auditSection.contentFreezeCreated");
    },
    describe: (d) => t("auditSection.createdTheContentFreeze", { name: quoted(d.name) }),
  },
  "freeze.update": {
    get label() {
      return t("auditSection.contentFreezeChanged");
    },
    describe: (d) => t("auditSection.changedTheContentFreeze", { name: quoted(d.name) }),
  },
  "freeze.end": {
    get label() {
      return t("auditSection.contentFreezeEnded");
    },
    describe: (d) => t("auditSection.endedTheContentFreeze", { name: quoted(d.name) }),
  },
  "freeze.delete": {
    get label() {
      return t("auditSection.contentFreezeDeleted");
    },
    describe: (d) => t("auditSection.deletedTheContentFreeze", { name: quoted(d.name) }),
  },
  "freeze.override": {
    get label() {
      return t("auditSection.freezeOverrideGranted");
    },
    describe: (d) =>
      t("auditSection.allowedChangesDuringTheContentFreeze", {
        name: quoted(d.name),
        value: d.note ? `: ${text(d.note)}` : "",
      }),
  },
  "freeze.bypass": {
    get label() {
      return t("auditSection.freezeBypassed");
    },
    describe: (d) =>
      t("auditSection.madeADuringTheContentFreeze", {
        action: text(d.action) || "change",
        value: d.stage ? ` to ${text(d.stage)}` : "",
        name: quoted(d.name),
      }),
  },
  "content.replace": {
    get label() {
      return t("common.findReplace");
    },
    describe: (d) =>
      t("auditSection.replacedWith", {
        find: quoted(d.find),
        replace: quoted(d.replace) || t("auditSection.nothing"),
        value:
          typeof d.replaced === "number"
            ? t("auditSection.matches", {
                replaced: d.replaced,
                value: Array.isArray(d.entries)
                  ? t("auditSection.in", { count: d.entries.length })
                  : "",
              })
            : "",
      }),
  },
  // Content migrations (convex/migrations.ts)
  "migration.apply": {
    get label() {
      return t("auditSection.migrationRun");
    },
    describe: (d) =>
      t("auditSection.ranTheMigration", {
        name: quoted(d.name),
        value:
          typeof d.changed === "number"
            ? t("auditSection.changedCreated", {
                changed: d.changed,
                value: typeof d.created === "number" ? d.created : 0,
                value2: typeof d.failed === "number" && d.failed > 0 ? `, ${d.failed} failed` : "",
              })
            : "",
      }),
  },
  // Review workflows (convex/workflows.ts)
  "workflow.create": {
    get label() {
      return t("auditSection.workflowCreated");
    },
    describe: (d) => t("auditSection.createdTheWorkflow", { name: quoted(d.name) }),
  },
  "workflow.update": {
    get label() {
      return t("auditSection.workflowChanged");
    },
    describe: (d) => t("auditSection.changedTheWorkflow", { name: quoted(d.name) }),
  },
  "workflow.delete": {
    get label() {
      return t("auditSection.workflowDeleted");
    },
    describe: (d) => t("auditSection.deletedTheWorkflow", { name: quoted(d.name) }),
  },
  "entry.transition": {
    get label() {
      return t("auditSection.entryMoved");
    },
    describe: (d) =>
      t("auditSection.movedAnEntryTo", {
        value: d.from ? ` from${quoted(d.from)}` : "",
        to: quoted(d.to),
        value2: d.comment ? `: ${text(d.comment)}` : "",
      }),
  },
  // Persisted queries (convex/persistedQueries.ts)
  "persistedQuery.register": {
    get label() {
      return t("auditSection.persistedQueriesRegistered");
    },
    describe: (d) =>
      t("auditSection.registeredPersisted", {
        number: Number(d.created ?? 0),
        count: Number(d.created ?? 0),
        value:
          Number(d.pruned ?? 0) > 0
            ? t("auditSection.andDeleted", { number: Number(d.pruned) })
            : "",
      }),
  },
  "persistedQuery.delete": {
    get label() {
      return t("auditSection.persistedQueryDeleted");
    },
    describe: (d) => t("auditSection.deletedThePersistedQuery", { name: quoted(d.name) }),
  },
  "persistedQuery.lockdown": {
    get label() {
      return t("auditSection.persistedQueryLockdownChanged");
    },
    describe: (d) =>
      d.enabled
        ? t("auditSection.allowedOnlyPersistedQueries")
        : t("auditSection.allowedAnyQueryAgain"),
  },
  // Studio theming (components/branding, docs/THEMING.md)
  "branding.update": {
    get label() {
      return t("auditSection.themeChanged");
    },
    describe: (d) =>
      d.reset ? t("auditSection.resetTheProjectsTheme") : t("auditSection.changedTheProjectsTheme"),
  },
  // Segments and variants (docs/VARIANTS.md)
  "segment.create": {
    get label() {
      return t("auditSection.segmentAdded");
    },
    describe: (d) => t("auditSection.addedTheSegment", { name: quoted(d.name) }),
  },
  "segment.update": {
    get label() {
      return t("auditSection.segmentChanged");
    },
    describe: (d) => t("auditSection.changedTheSegment", { apiId: quoted(d.apiId) }),
  },
  "segment.delete": {
    get label() {
      return t("auditSection.segmentDeleted");
    },
    describe: (d) => t("auditSection.deletedTheSegment", { name: quoted(d.name) }),
  },
  "variants.settings": {
    get label() {
      return t("auditSection.variantLimitChanged");
    },
    describe: (d) =>
      t("auditSection.allowedVariantsPerEntry", { number: Number(d.maxVariantsPerEntry ?? 0) }),
  },
  "variant.create": {
    get label() {
      return t("auditSection.variantAdded");
    },
    describe: (d) => t("auditSection.addedAVariantToAnEntry", { name: quoted(d.name) }),
  },
  "variant.publish": {
    get label() {
      return t("common.variantPublished");
    },
    describe: (d) =>
      t("auditSection.publishedAVariant", { value: d.stage ? ` to ${text(d.stage)}` : "" }),
  },
  "variant.unpublish": {
    get label() {
      return t("common.variantUnpublished");
    },
    describe: (d) =>
      t("auditSection.unpublishedAVariant", { value: d.stage ? ` from ${text(d.stage)}` : "" }),
  },
  "variant.delete": {
    get label() {
      return t("common.variantDeleted");
    },
    describe: (d) => t("auditSection.deletedAVariant", { name: quoted(d.name) }),
  },
};

/** The target types audit entries use, with the label the Studio shows. */
const TARGET_TYPES: Record<string, string> = {
  get project() {
    return t("common.project");
  },
  get user() {
    return t("common.member");
  },
  role: "Role",
  get invitation() {
    return t("common.invitation");
  },
  get environment() {
    return t("common.environment");
  },
  get schemaChangeset() {
    return t("auditSection.schemaChange");
  },
  get entry() {
    return t("common.entry2");
  },
  get apiToken() {
    return t("auditSection.tokenOrLink");
  },
  previewUrl: "Preview URL",
  get asset() {
    return t("common.asset");
  },
  get webhook() {
    return t("auditSection.webhook");
  },
  get componentPreset() {
    return t("auditSection.blockPreset");
  },
  get release() {
    return t("common.release");
  },
  get freeze() {
    return t("common.contentFreeze");
  },
  get entryTemplate() {
    return t("auditSection.entryTemplate");
  },
  get workflow() {
    return t("common.workflow");
  },
  get migration() {
    return t("auditSection.migration");
  },
  get branding() {
    return t("common.theme");
  },
  get segment() {
    return t("auditSection.segment");
  },
};

const RANGES = [
  {
    value: "any",
    get label() {
      return t("common.anyTime");
    },
    ms: 0,
  },
  {
    value: "24h",
    get label() {
      return t("auditSection.last24Hours");
    },
    ms: 24 * 60 * 60_000,
  },
  {
    value: "7d",
    get label() {
      return t("auditSection.last7Days");
    },
    ms: 7 * 24 * 60 * 60_000,
  },
  {
    value: "30d",
    get label() {
      return t("auditSection.last30Days");
    },
    ms: 30 * 24 * 60 * 60_000,
  },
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
      toast(t("auditSection.exported", { rows: file.rows }), {
        description: file.truncated ? t("auditSection.thatsTheMostOneExportHolds") : file.filename,
      });
    } catch (error) {
      toast(t("auditSection.couldntExportTheAuditLog"), { description: toAppError(error).message });
    } finally {
      setExporting(false);
    }
  };

  return (
    <SettingsSection
      id="audit-log"
      title={t("auditSection.auditLog")}
      description={t("auditSection.whoChangedWhatInThisProject")}
      actions={
        <Menu>
          <MenuTrigger
            data-variant="outline"
            disabled={exporting()}
            aria-label={t("auditSection.exportTheAuditLog")}
          >
            <Icon name="arrowDown" class="size-3.5" />
            {exporting() ? t("common.exporting") : t("common.export")}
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
              {t("auditSection.jsonLines")}
            </MenuItem>
          </MenuContent>
        </Menu>
      }
    >
      <Toolbar label={t("auditSection.auditLogFilters")}>
        <FilterSelect
          label={t("common.action")}
          icon="zap"
          value={action()}
          onChange={setAction}
          options={[
            { value: ALL, label: t("auditSection.allActions") },
            ...Object.entries(ACTIONS).map(([value, info]) => ({ value, label: info.label })),
          ]}
        />
        <Loading
          fallback={
            <FilterSelect
              label={t("auditSection.actor")}
              icon="users"
              value={ALL}
              onChange={setActor}
              options={[{ value: ALL, label: t("common.anyone") }]}
            />
          }
        >
          <ActorFilter value={actor()} onChange={setActor} />
        </Loading>
        <FilterSelect
          label={t("common.target")}
          icon="box"
          value={target()}
          onChange={setTarget}
          options={[
            { value: ALL, label: t("auditSection.anyTarget") },
            ...Object.entries(TARGET_TYPES).map(([value, label]) => ({ value, label })),
          ]}
        />
        <FilterSelect
          label={t("auditSection.time")}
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
            {t("common.clearFilters")}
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
      label={t("auditSection.actor")}
      icon="users"
      value={props.value}
      onChange={props.onChange}
      options={[
        { value: ALL, label: t("common.anyone") },
        ...actors.data.map((actor) => ({
          value: actor.id,
          label:
            actor.kind === "token" ? t("auditSection.apiToken", { name: actor.name }) : actor.name,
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
            title={
              props.filtered
                ? t("auditSection.nothingMatchesTheseFilters")
                : t("auditSection.nothingRecordedYet")
            }
            description={
              props.filtered
                ? t("auditSection.tryAnotherActionPersonOrTime")
                : t("auditSection.changesToTheSchemaContentMembers")
            }
          />
        }
      >
        <div class={tableClasses.scroller}>
          <table class={tableClasses.table} aria-label={t("auditSection.auditLog")}>
            <thead class={tableClasses.head}>
              <tr>
                <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>
                  {t("common.who")}
                </th>
                <th class={tableClasses.headCell}>{t("auditSection.what")}</th>
                <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>
                  {t("common.target")}
                </th>
                <th class={tableClasses.headCell}>{t("common.when")}</th>
                <th class={tableClasses.headCell}>
                  <span class="sr-only">{t("common.details")}</span>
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
              {log.status() === "LoadingMore" ? t("common.loading") : t("common.loadMore")}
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
            label={open() ? t("auditSection.hideDetails") : t("auditSection.showDetails")}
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
              <dt class="text-muted">{t("auditSection.time")}</dt>
              <dd class="m-0">{new Date(props.entry._creationTime).toLocaleString(locale())}</dd>
              <dt class="text-muted">{t("auditSection.actor")}</dt>
              <dd class="m-0">
                {props.entry.actor.name}{" "}
                <span class="font-mono break-all">{props.entry.actor.id}</span>
              </dd>
              <dt class="text-muted">{t("auditSection.targetId")}</dt>
              <dd class="m-0 font-mono break-all">{props.entry.targetId}</dd>
              <Show when={props.entry.environmentId}>
                {(environmentId) => (
                  <>
                    <dt class="text-muted">{t("common.environment")}</dt>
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
