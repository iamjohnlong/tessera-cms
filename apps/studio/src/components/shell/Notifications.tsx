import { useQuery } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { Avatar, Button, EmptyState, Icon, RelativeTime, Skeleton } from "@tessera/ui";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/solid/popover";
import { createSignal, For, Loading, Show } from "solid-js";
import { api } from "~/lib/convex";

/** The bell: mentions and replies, live, each leading to its entry. */
export function NotificationsMenu() {
  const [open, setOpen] = createSignal(false);
  const unread = useQuery(() => convexQuery(api.notifications.unreadCount, {}));
  return (
    <Popover open={open()} onOpenChange={setOpen}>
      <PopoverTrigger
        data-variant="ghost"
        class="relative flex size-8 items-center justify-center rounded-md data-[open]:bg-zinc-100 data-[open]:text-ink dark:data-[open]:bg-white/10"
        aria-label="Notifications"
      >
        <Icon name="bell" class="size-4" />
        <Loading fallback={null}>
          <Show when={unread.data > 0}>
            <span class="absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] leading-none font-semibold text-white tabular-nums ring-2 ring-surface">
              {unread.data > 99 ? "99+" : unread.data}
            </span>
          </Show>
        </Loading>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        class="flex w-[23rem] max-w-[calc(100vw-1rem)] flex-col overflow-hidden p-0 shadow-xl"
      >
        <Show when={open()}>
          <NotificationList onDone={() => setOpen(false)} />
        </Show>
      </PopoverContent>
    </Popover>
  );
}

const ACTIONS = {
  mention: "mentioned you",
  reply: "replied to your comment",
  // Review workflows: an entry moved into a step you act on next.
  workflow: "moved an entry for you to act on",
  // AI budgets (convex/lib/aiBudgets.ts): 80% of the month's budget is used.
  aiBudget: "is almost used up",
  // Tasks (components/collaboration, convex/tasks.ts).
  taskAssigned: "assigned you a task",
  taskDue: "is due within a day",
  taskOverdue: "is overdue",
  taskCompleted: "completed your task",
  // Scheduled publishing and releases (convex/scheduling.ts, convex/releases.ts).
  publishFailed: "failed",
} as const;
const KIND_ICONS = {
  mention: "hash",
  reply: "messageSquare",
  workflow: "gitBranch",
  aiBudget: "sparkles",
  taskAssigned: "circleCheck",
  taskDue: "clock",
  taskOverdue: "clock",
  taskCompleted: "circleCheck",
  publishFailed: "calendar",
} as const;
/** Who a notification is from: its actor, or what it's about when nobody acted. */
const SUBJECTS: Partial<Record<keyof typeof ACTIONS, string>> = {
  aiBudget: "AI budget",
  taskDue: "A task",
  taskOverdue: "A task",
  publishFailed: "Scheduled publishing",
};

function NotificationList(props: { onDone: () => void }) {
  const navigate = useNavigate();
  const notifications = useQuery(() => convexQuery(api.notifications.list, {}));
  const markRead = useConvexMutation(api.notifications.markRead);
  return (
    <Loading
      fallback={
        <>
          <div class="flex h-12 items-center border-b border-line px-4">
            <PopoverTitle class="text-sm font-semibold">Notifications</PopoverTitle>
          </div>
          <div class="flex flex-col gap-4 p-4" role="status">
            <span class="sr-only">Loading notifications…</span>
            <For each={[0, 1, 2]}>
              {() => (
                <div class="flex gap-3">
                  <Skeleton class="size-7 rounded-full opacity-20" />
                  <div class="flex flex-1 flex-col gap-2">
                    <Skeleton class="h-3 w-2/3 opacity-20" />
                    <Skeleton class="h-2.5 w-full opacity-15" />
                  </div>
                </div>
              )}
            </For>
          </div>
        </>
      }
    >
      <div class="flex h-12 items-center gap-2 border-b border-line pr-2 pl-4">
        <PopoverTitle class="text-sm font-semibold">Notifications</PopoverTitle>
        <Show when={notifications.data.filter((item) => !item.read).length}>
          {(count) => (
            <span class="rounded-full bg-brand-soft px-1.5 text-[11px] leading-5 font-medium text-brand tabular-nums">
              {count()} new
            </span>
          )}
        </Show>
        <Show when={notifications.data.some((item) => !item.read)}>
          <Button variant="ghost" size="sm" class="ml-auto" onClick={() => void markRead({})}>
            <Icon name="check" class="size-3.5" />
            Mark all read
          </Button>
        </Show>
      </div>
      <Show
        when={notifications.data.length > 0}
        fallback={
          <EmptyState
            icon="inbox"
            title="You're all caught up"
            description="Mentions, replies, your tasks and entries waiting for you in a workflow show up here."
          />
        }
      >
        <ul class="flex max-h-[26rem] flex-col overflow-y-auto p-1.5" aria-label="Notifications">
          <For each={notifications.data} keyed={(item) => item._id}>
            {(item) => (
              <li>
                <button
                  type="button"
                  class={`flex w-full gap-3 rounded-lg px-2.5 py-2.5 text-left transition-colors hover:bg-zinc-100 dark:hover:bg-white/5 ${
                    item().read ? "" : "bg-brand-soft/60"
                  }`}
                  onClick={() => {
                    void markRead({ notificationId: item()._id });
                    props.onDone();
                    const current = item();
                    // Entry notifications lead to the entry; tasks without one to the Tasks
                    // page; failed releases to the Scheduled page; other project-wide ones (AI
                    // budget) to settings.
                    void ("entryId" in current
                      ? navigate({
                          to: "/projects/$slug/content/$modelApiId/$entryId",
                          params: {
                            slug: current.projectSlug,
                            modelApiId: current.modelApiId,
                            entryId: current.entryId,
                          },
                          search: { env: current.environmentApiId },
                        })
                      : current.taskId
                        ? navigate({
                            to: "/projects/$slug/tasks",
                            params: { slug: current.projectSlug },
                            search: { env: current.environmentApiId },
                          })
                        : current.kind === "publishFailed"
                          ? navigate({
                              to: "/projects/$slug/scheduled",
                              params: { slug: current.projectSlug },
                              search: { env: current.environmentApiId, filter: "failed" },
                            })
                          : navigate({
                              to: "/projects/$slug/settings",
                              params: { slug: current.projectSlug },
                              search: { env: current.environmentApiId, section: "ai" },
                            }));
                  }}
                >
                  <span class="relative mt-0.5">
                    <Avatar name={item().actor ?? SUBJECTS[item().kind] ?? "Someone"} size="md" />
                    <span class="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-surface text-muted ring-1 ring-line">
                      <Icon name={KIND_ICONS[item().kind]} class="size-2.5" />
                    </span>
                  </span>
                  <span class="flex min-w-0 flex-1 flex-col gap-1">
                    <span class="flex items-baseline gap-2 text-[0.8125rem] leading-snug">
                      <span class={`min-w-0 flex-1 ${item().read ? "text-muted" : ""}`}>
                        <span class="font-semibold text-ink">
                          {item().actor ?? SUBJECTS[item().kind] ?? "Someone"}
                        </span>{" "}
                        {ACTIONS[item().kind]}
                      </span>
                      <RelativeTime time={item().createdAt} class="shrink-0 text-xs text-muted" />
                    </span>
                    <span class="line-clamp-2 border-l-2 border-line pl-2 text-xs text-muted">
                      {item().excerpt}
                    </span>
                  </span>
                  <Show when={!item().read}>
                    <span class="mt-2 size-2 shrink-0 rounded-full bg-brand" aria-hidden="true" />
                    <span class="sr-only">Unread</span>
                  </Show>
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </Loading>
  );
}
