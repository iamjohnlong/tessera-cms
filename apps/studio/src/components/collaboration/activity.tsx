import { useQuery } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { convexQuery } from "@tessera/convex-solid";
import type { ModelDef } from "@tessera/core";
import {
  Button,
  Card,
  EmptyState,
  Icon,
  IconButton,
  type IconName,
  RelativeTime,
  Skeleton,
} from "@tessera/ui";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { createSignal, For, Loading, Show } from "solid-js";
import { Sheet } from "~/components/environments/Sheet";
import { api, type Id } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";

/**
 * The activity feed (COL-06, docs/COLLABORATION.md): a readable timeline of an entry, a model
 * or the project's environment, from `activity.list`. Used by the entry sidebar's Activity tab,
 * the content list's Activity sheet, the dashboard and the Activity page.
 */

export type ActivityScope = FunctionArgs<typeof api.activity.list>["scope"];
type ActivityItem = FunctionReturnType<typeof api.activity.list>["items"][number];

const KIND_ICONS: Record<ActivityItem["kind"], IconName> = {
  create: "plus",
  edit: "pencil",
  publish: "upload",
  unpublish: "arrowDown",
  delete: "trash",
  restore: "history",
  workflow: "gitBranch",
  schedule: "calendar",
  agent: "sparkles",
  comment: "messageSquare",
  task: "circleCheck",
  move: "layers",
};
const KIND_TONES: Partial<Record<ActivityItem["kind"], string>> = {
  publish:
    "bg-emerald-50 text-emerald-600 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/25",
  delete:
    "bg-red-50 text-red-600 ring-red-200 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/25",
  task: "bg-brand-soft text-brand ring-indigo-200 dark:ring-indigo-500/25",
  agent:
    "bg-violet-50 text-violet-600 ring-violet-200 dark:bg-violet-500/10 dark:text-violet-400 dark:ring-violet-500/25",
};

/** Rows of a timeline: icon, who did what (on which entry), an excerpt, and when. */
function ActivityRows(props: { items: ActivityItem[]; showEntry: boolean }) {
  const workspace = useWorkspace();
  return (
    <ol class="m-0 flex list-none flex-col p-0">
      <For each={props.items} keyed={(item) => item.id}>
        {(item, index) => (
          <li class="relative flex gap-3 px-5 py-2.5">
            <Show when={index() < props.items.length - 1}>
              <span
                aria-hidden="true"
                class="absolute top-9 bottom-0 left-[2.0625rem] w-px bg-line"
              />
            </Show>
            <span
              aria-hidden="true"
              class={`relative flex size-6 shrink-0 items-center justify-center rounded-full ring-1 ${
                KIND_TONES[item().kind] ?? "bg-canvas text-muted ring-line"
              }`}
            >
              <Icon name={KIND_ICONS[item().kind]} class="size-3" />
            </span>
            <div class="flex min-w-0 flex-1 flex-col gap-1 pt-0.5">
              <p class="m-0 text-[0.8125rem] leading-snug text-muted">
                <span class="font-medium text-ink">{item().actor.name}</span>
                {item().summary.startsWith("'") ? "" : " "}
                {item().summary}
                <Show when={props.showEntry && item().entry}>
                  {(entry) => (
                    <>
                      {" · "}
                      <Show
                        when={!entry().deleted && entry().modelApiId}
                        fallback={<span class="italic">{entry().title ?? "Deleted entry"}</span>}
                      >
                        <Link
                          to="/projects/$slug/content/$modelApiId/$entryId"
                          params={{
                            slug: workspace().project.slug,
                            modelApiId: entry().modelApiId,
                            entryId: entry().id,
                          }}
                          search={{ env: workspace().environment.apiId }}
                          class={`font-medium text-ink hover:underline ${entry().title ? "" : "italic"}`}
                        >
                          {entry().title ?? "Untitled"}
                        </Link>
                      </Show>
                      <span class="text-xs"> in {entry().modelName}</span>
                    </>
                  )}
                </Show>
              </p>
              <Show when={item().excerpt}>
                <p class="m-0 line-clamp-2 border-l-2 border-line pl-2 text-xs text-muted">
                  {item().excerpt}
                </p>
              </Show>
              <RelativeTime time={item().at} class="text-xs text-muted" />
            </div>
          </li>
        )}
      </For>
    </ol>
  );
}

/** A timeline with "Show more"; `limit` rows first, 30 more per click. */
export function ActivityFeed(props: {
  scope: ActivityScope;
  limit?: number;
  showEntry: boolean;
  more?: boolean;
  emptyDescription: string;
}) {
  const workspace = useWorkspace();
  const [limit, setLimit] = createSignal(props.limit ?? 30);
  const feed = useQuery(() =>
    convexQuery(api.activity.list, {
      environmentId: workspace().environment._id,
      scope: props.scope,
      limit: limit(),
    }),
  );
  return (
    <Loading
      fallback={
        <div class="flex flex-col gap-3 p-5">
          <Skeleton class="h-8" />
          <Skeleton class="h-8" />
          <Skeleton class="h-8" />
        </div>
      }
    >
      <Show
        when={feed.data.items.length > 0}
        fallback={
          <EmptyState icon="history" title="No activity yet" description={props.emptyDescription} />
        }
      >
        <ActivityRows items={feed.data.items} showEntry={props.showEntry} />
        <Show when={props.more !== false && feed.data.more && limit() < 200}>
          <div class="border-t border-line px-3 py-1.5">
            <Button variant="ghost" size="sm" onClick={() => setLimit(Math.min(limit() + 30, 200))}>
              <Icon name="chevronDown" class="size-3.5" />
              Show more
            </Button>
          </div>
        </Show>
      </Show>
    </Loading>
  );
}

/** The entry sidebar's Activity tab. */
export function EntryActivity(props: { entryId: Id<"entries"> }) {
  return (
    <div class="-mx-1 overflow-hidden rounded-xl border border-line bg-surface shadow-xs">
      <ActivityFeed
        scope={{ kind: "entry", entryId: props.entryId }}
        limit={20}
        showEntry={false}
        emptyDescription="Edits, publishes, comments and tasks on this entry show up here."
      />
    </div>
  );
}

/** The content list's Activity button: a sheet with the model's timeline. */
export function ModelActivityButton(props: { model: ModelDef }) {
  const [open, setOpen] = createSignal(false);
  return (
    <>
      <IconButton
        icon="history"
        label={`${props.model.displayName} activity`}
        onClick={() => setOpen(true)}
      />
      <Sheet
        title={`${props.model.displayName} activity`}
        description="What people did to this model's entries, newest first."
        open={open()}
        onOpenChange={setOpen}
      >
        <Show when={open()}>
          <div class="-mx-6 -my-5">
            <ActivityFeed
              scope={{ kind: "model", modelApiId: props.model.apiId }}
              showEntry
              emptyDescription="Edits, publishes, comments and tasks on its entries show up here."
            />
          </div>
        </Show>
      </Sheet>
    </>
  );
}

/** The dashboard's Recent activity: the latest few rows of the project's feed. */
export function RecentActivityCard() {
  const workspace = useWorkspace();
  return (
    <Card
      title="Recent activity"
      description="What your team did lately."
      flush
      actions={
        <Button
          size="sm"
          variant="ghost"
          render={(attributes) => (
            <Link
              {...attributes}
              to="/projects/$slug/activity"
              params={{ slug: workspace().project.slug }}
              search={{ env: workspace().environment.apiId }}
            />
          )}
        >
          View all
          <Icon name="arrowRight" class="size-3.5" />
        </Button>
      }
    >
      <ActivityFeed
        scope={{ kind: "environment" }}
        limit={8}
        more={false}
        showEntry
        emptyDescription="Edits, publishes, comments and tasks show up here as they happen."
      />
    </Card>
  );
}
