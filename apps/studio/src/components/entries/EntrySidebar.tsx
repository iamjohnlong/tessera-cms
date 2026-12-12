import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera-cms/convex-solid";
import type { ModelDef } from "@tessera-cms/core";
import {
  Avatar,
  Badge,
  Card,
  IconButton,
  RelativeTime,
  Skeleton,
  StatusBadge,
} from "@tessera-cms/ui";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/solid/tabs";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { EntrySuggestionsCard } from "~/components/agents/EntrySuggestionsCard";
import { EntryAppPanels } from "~/components/apps/EntryApps";
import { BrandCard } from "~/components/brand/EntryBrand";
import { EntryActivity } from "~/components/collaboration/activity";
import { EntryTasksCard } from "~/components/collaboration/tasks";
import { HierarchyCard } from "~/components/hierarchy/HierarchyParts";
import { EntryScheduleCard } from "~/components/publishing/EntryPublishing";
import { EntryStageRows } from "~/components/stages/EntryStages";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api, type Id } from "~/lib/convex";
import { entryStatus } from "~/lib/status";
import { useWorkspace } from "~/lib/workspace";
import { AgentChangeUndo } from "./AgentChangeUndo";
import { CommentsPanel, OpenCommentCount } from "./CommentsPanel";
import type { EntryView } from "./EntryEditor";
import { LocaleStatusList } from "./LocalePublishing";
import { VariantsCard } from "./Variants";
import { VersionCompare } from "./VersionCompare";

/** "*" is the backend's document for the fields that aren't localized. */
const localeLabel = (locale: string) => (locale === "*" ? t("entrySidebar.sharedFields") : locale);

const TAB_CLASS =
  "-mb-px inline-flex items-center gap-1.5 border-0 border-b-2 border-transparent bg-transparent px-0.5 pb-2.5 text-[0.8125rem] font-medium text-muted transition-colors hover:text-ink aria-selected:border-brand aria-selected:text-ink";

/** The side column's tabs; the Activity tab is the entry's timeline (COL-06). */
export type EntryPanel = "comments" | "activity" | "history";

/**
 * The entry page's side column: the entry's details, then its comments, activity and history in
 * tabs. `field` narrows the comments to one field; the page sets it from a field's comment button.
 */
export function EntrySidebar(props: {
  entry: EntryView;
  model: ModelDef;
  panel: EntryPanel;
  onPanelChange: (panel: EntryPanel) => void;
  field: string | null;
  onFieldChange: (field: string | null) => void;
}) {
  // History: a clicked revision opens Compare versions with it selected.
  const [comparePick, setComparePick] = createSignal<string>();
  return (
    <aside
      class="flex w-full shrink-0 flex-col gap-5 @4xl/editor:w-80"
      aria-label={t("entrySidebar.detailsCommentsAndHistory")}
    >
      <EntryDetails entry={props.entry} model={props.model} />
      {/* Hierarchies: parent and path (components/hierarchy). */}
      <Show when={props.model.hierarchical}>
        <HierarchyCard entry={props.entry} model={props.model} />
      </Show>
      {/* Variants: how many the entry has, and their status (Variants.tsx, docs/VARIANTS.md). */}
      <Show when={props.model.variants}>
        <VariantsCard entryId={props.entry.id} locale={props.entry.locale} />
      </Show>
      {/* Pending scheduled publishes and releases (components/publishing). */}
      <EntryScheduleCard entryId={props.entry.id} />
      {/* AI agents' suggestions waiting for this entry (components/agents). */}
      <EntrySuggestionsCard entryId={props.entry.id} />
      {/* Brand kit issues, quick fixes and "Check with AI" (components/brand). */}
      <BrandCard />
      {/* Apps' sidebar panels (components/apps, docs/APPS.md). */}
      <EntryAppPanels model={props.model} />
      {/* Tasks on this entry (components/collaboration, docs/COLLABORATION.md). */}
      <EntryTasksCard entryId={props.entry.id} model={props.model} />
      <Tabs<EntryPanel>
        value={props.panel}
        onValueChange={(value) => value && props.onPanelChange(value)}
      >
        <TabsList
          aria-label={t("entrySidebar.commentsActivityAndHistory")}
          class="flex gap-5 border-b border-line"
        >
          <TabsTab value="comments" class={TAB_CLASS}>
            <Trans
              message="entrySidebar.comments"
              values={{ openCommentCount: <OpenCommentCount entryId={props.entry.id} /> }}
            />
          </TabsTab>
          <TabsTab value="activity" class={TAB_CLASS}>
            {t("common.activity")}
          </TabsTab>
          <TabsTab value="history" class={TAB_CLASS}>
            {t("common.history")}
          </TabsTab>
        </TabsList>
        <TabsPanel value="comments" class="pt-4">
          <CommentsPanel
            entryId={props.entry.id}
            model={props.model}
            field={props.field}
            onFieldChange={props.onFieldChange}
          />
        </TabsPanel>
        <TabsPanel value="activity" class="pt-4">
          <EntryActivity entryId={props.entry.id} />
        </TabsPanel>
        <TabsPanel value="history" class="flex flex-col gap-5 pt-4">
          <VersionCompare
            entry={props.entry}
            model={props.model}
            pick={comparePick()}
            onPickChange={setComparePick}
          />
          <EntryHistory entryId={props.entry.id} onOpenRevision={setComparePick} />
        </TabsPanel>
      </Tabs>
    </aside>
  );
}

/**
 * The side column while the entry's details load: the same cards and tabs with their own labels,
 * so the form beside it doesn't move when the column fills in.
 */
export function EntrySidebarSkeleton() {
  const workspace = useWorkspace();
  const detail = (label: string, bar: string) => (
    <>
      <dt class="text-muted">{label}</dt>
      <dd class="m-0 flex h-5 items-center">
        <Skeleton class={`h-3.5 ${bar}`} />
      </dd>
    </>
  );
  return (
    <aside class="flex w-full shrink-0 flex-col gap-5 @4xl/editor:w-80" aria-hidden="true">
      <Card title={t("common.details")}>
        <dl class="m-0 grid grid-cols-[minmax(5rem,max-content)_minmax(0,1fr)] items-center gap-x-3 gap-y-3 text-[0.8125rem]">
          {detail(t("common.status"), "w-14 rounded-full")}
          {detail(t("common.created"), "w-24")}
          {detail(t("common.updated"), "w-24")}
          {detail(t("common.published"), "w-20")}
          <dt class="self-start pt-0.5 text-muted">{t("common.locales")}</dt>
          <dd class="m-0 flex min-w-0 flex-col gap-1.5">
            <For each={workspace().environment.locales}>
              {(locale) => (
                <span class="flex min-w-0 items-center gap-2">
                  <span class="min-w-0 flex-1 truncate">{locale.displayName}</span>
                  <Skeleton class="h-5 w-14 rounded-md" />
                </span>
              )}
            </For>
          </dd>
          {detail("ID", "w-full")}
        </dl>
      </Card>
      <Card title={t("common.tasks")} flush actions={<Skeleton class="h-7 w-20" />}>
        <div class="flex flex-col px-5 py-4">
          <Skeleton class="my-px h-3.5 w-4/5" />
          <Skeleton class="my-px h-3.5 w-1/2" />
        </div>
      </Card>
      <div class="flex gap-5 border-b border-line">
        <span class={`${TAB_CLASS} border-brand text-ink`}>
          {t("entrySidebar.comments", { openCommentCount: "" })}
        </span>
        <span class={TAB_CLASS}>{t("common.activity")}</span>
        <span class={TAB_CLASS}>{t("common.history")}</span>
      </div>
      <Skeleton class="h-24 w-full rounded-lg" />
    </aside>
  );
}

/** The entry's status, times, locales and id. */
function EntryDetails(props: { entry: EntryView; model: ModelDef }) {
  return (
    <Card title={t("common.details")}>
      <dl class="m-0 grid grid-cols-[minmax(5rem,max-content)_minmax(0,1fr)] items-center gap-x-3 gap-y-3 text-[0.8125rem]">
        <dt class="text-muted">{t("common.status")}</dt>
        <dd class="m-0">
          <StatusBadge status={entryStatus(props.entry)} />
        </dd>
        <dt class="text-muted">{t("common.created")}</dt>
        <dd class="m-0">
          <RelativeTime time={props.entry.createdAt} />
        </dd>
        <dt class="text-muted">{t("common.updated")}</dt>
        <dd class="m-0">
          <RelativeTime time={props.entry.updatedAt} />
        </dd>
        <dt class="text-muted">{t("common.published")}</dt>
        <dd class="m-0">
          <Show
            when={props.entry.publishedAt}
            fallback={<span class="text-muted">{t("common.never")}</span>}
          >
            {(time) => <RelativeTime time={time()} />}
          </Show>
        </dd>
        {/* Stages: presence in each custom stage (components/stages). */}
        <EntryStageRows entryId={props.entry.id} documentInStages={props.entry.documentInStages} />
        <dt class="self-start pt-0.5 text-muted">{t("common.locales")}</dt>
        <dd class="m-0 min-w-0">
          {/* Per-locale status only means something when the model has localized fields. */}
          <Show
            when={props.model.fields.some((field) => field.localized)}
            fallback={<span class="text-muted">{t("entrySidebar.modelNotLocalized")}</span>}
          >
            <LocaleStatusList entryId={props.entry.id} />
          </Show>
        </dd>
        <dt class="text-muted">ID</dt>
        <dd class="m-0 flex min-w-0 items-center gap-1">
          <code class="min-w-0 truncate font-mono text-xs text-muted" title={props.entry.id}>
            {props.entry.id}
          </code>
          <IconButton
            icon="copy"
            variant="ghost"
            size="sm"
            label={t("entrySidebar.copyEntryId")}
            onClick={() =>
              void navigator.clipboard
                .writeText(props.entry.id)
                .then(() => toast(t("entrySidebar.entryIdCopied"), { description: props.entry.id }))
            }
          />
        </dd>
      </dl>
    </Card>
  );
}

/** Published versions by revision, then who changed the draft and when. */
export function EntryHistory(props: {
  entryId: Id<"entries">;
  /** Opens Compare versions with this version key selected. */
  onOpenRevision?: (key: string) => void;
}) {
  const workspace = useWorkspace();
  const versions = useQuery(() => convexQuery(api.entries.versions, { entryId: props.entryId }));
  // One row per publish: its documents (shared fields and each locale) share a revision.
  const revisions = () => {
    const rows: { revision: number; stage: string; locales: string[]; createdAt: number }[] = [];
    for (const version of versions.data) {
      const row = rows.find(
        (candidate) => candidate.revision === version.revision && candidate.stage === version.stage,
      );
      if (row) row.locales.push(version.locale);
      else rows.push({ ...version, locales: [version.locale] });
    }
    return rows;
  };
  const stageName = (apiId: string) =>
    workspace().environment.stages.find((stage) => stage.apiId === apiId)?.displayName ?? apiId;

  return (
    <section aria-label={t("common.versions")} class="flex flex-col gap-6">
      <div class="flex flex-col gap-3">
        <h3 class="m-0 text-xs font-medium text-muted">{t("entrySidebar.publishedVersions")}</h3>
        <Loading fallback={<Skeleton class="h-12" />}>
          <Show
            when={revisions().length > 0}
            fallback={
              <p class="m-0 text-xs text-muted">{t("entrySidebar.eachPublishAddsAVersionHere")}</p>
            }
          >
            <ol class="m-0 flex list-none flex-col p-0">
              <For each={revisions()}>
                {(row, index) => (
                  <li class="relative flex gap-3 pb-4 last:pb-0">
                    <Show when={index() < revisions().length - 1}>
                      <span
                        aria-hidden="true"
                        class="absolute top-4 bottom-0 start-[4.5px] w-px bg-line"
                      />
                    </Show>
                    <span
                      aria-hidden="true"
                      class={`relative mt-1.5 size-2.5 shrink-0 rounded-full ring-4 ring-surface ${
                        index() === 0 ? "bg-emerald-500" : "bg-zinc-300 dark:bg-zinc-600"
                      }`}
                    />
                    <button
                      type="button"
                      disabled={!props.onOpenRevision}
                      title={t("versionCompare.compareVersions")}
                      onClick={() => props.onOpenRevision?.(`rev:${row.stage}:${row.revision}`)}
                      class="-mx-1.5 -my-1 flex min-w-0 cursor-pointer flex-col gap-0.5 rounded-md px-1.5 py-1 text-start hover:bg-canvas focus-visible:outline-2 focus-visible:outline-[var(--ui-ring-border)] disabled:cursor-default disabled:hover:bg-transparent"
                    >
                      <span class="flex items-center gap-2 text-[0.8125rem] font-medium">
                        <Trans
                          message="entrySidebar.revision"
                          values={{ revision: row.revision, stage: stageName(row.stage) }}
                          tags={{
                            badge: (children) => (
                              <Badge tone={row.stage === "PUBLISHED" ? "success" : "neutral"}>
                                {children}
                              </Badge>
                            ),
                          }}
                        />
                      </span>
                      <span class="text-xs text-muted">
                        {row.locales.map(localeLabel).join(", ")} ·{" "}
                        <RelativeTime time={row.createdAt} />
                      </span>
                    </button>
                  </li>
                )}
              </For>
            </ol>
          </Show>
        </Loading>
      </div>
      <div class="flex flex-col gap-3">
        <h3 class="m-0 text-xs font-medium text-muted">{t("entrySidebar.draftHistory")}</h3>
        <Loading fallback={<Skeleton class="h-12" />}>
          <DraftHistory entryId={props.entryId} />
        </Loading>
      </div>
    </section>
  );
}

/** Who changed the draft and when: one snapshot per author per 5 minutes of editing. */
function DraftHistory(props: { entryId: Id<"entries"> }) {
  const history = useQuery(() => convexQuery(api.entries.draftHistory, { entryId: props.entryId }));
  const [showAll, setShowAll] = createSignal(false);
  const shown = () => (showAll() ? history.data : history.data.slice(0, 8));
  return (
    <Show
      when={history.data.length > 0}
      fallback={<p class="m-0 text-xs text-muted">{t("entrySidebar.savedDraftsAppearHere")}</p>}
    >
      <ul class="m-0 flex list-none flex-col gap-3 p-0" aria-label={t("entrySidebar.draftHistory")}>
        <For each={shown()}>
          {(row) => {
            const author = () =>
              row.byToken ? t("common.apiToken") : (row.author ?? t("common.unknownUser"));
            const minutes = () => Math.round((row.updatedAt - row.createdAt) / 60_000);
            return (
              <li class="flex items-start gap-2.5">
                <Avatar name={author()} size="sm" />
                <div class="flex min-w-0 flex-col">
                  <span class="text-[0.8125rem] font-medium">{author()}</span>
                  <span class="text-xs text-muted">
                    <Trans
                      message="entrySidebar.edited"
                      values={{
                        locale: row.locale,
                        relativeTime: <RelativeTime time={row.createdAt} />,
                        value:
                          minutes() >= 1 ? t("entrySidebar.forMin", { minutes: minutes() }) : "",
                      }}
                    />
                  </span>
                  {/* AI-10: an agent's change, with Undo (AgentChangeUndo.tsx). */}
                  <Show when={row.agent}>
                    {(agent) => <AgentChangeUndo changeId={row._id} agent={agent()} />}
                  </Show>
                </div>
              </li>
            );
          }}
        </For>
      </ul>
      <Show when={history.data.length > 8}>
        <button
          type="button"
          class="self-start text-xs font-medium text-brand hover:underline"
          onClick={() => setShowAll(!showAll())}
        >
          {showAll()
            ? t("entrySidebar.showFewer")
            : t("entrySidebar.showAll", { count: history.data.length })}
        </button>
      </Show>
    </Show>
  );
}
