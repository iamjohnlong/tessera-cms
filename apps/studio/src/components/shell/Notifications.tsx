import { useQuery } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { Button, Icon } from "@tessera/ui";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/solid/popover";
import { createSignal, For, Loading, Show } from "solid-js";
import { Spinner } from "~/components/Spinner";
import { api } from "~/lib/convex";

/** The bell: mentions and replies, live, each leading to its entry. */
export function NotificationsMenu() {
  const [open, setOpen] = createSignal(false);
  const unread = useQuery(() => convexQuery(api.notifications.unreadCount, {}));
  return (
    <Popover open={open()} onOpenChange={setOpen}>
      <PopoverTrigger
        class="relative flex size-8 items-center justify-center rounded-md text-muted hover:bg-slate-100 dark:hover:bg-slate-800"
        aria-label="Notifications"
      >
        <Icon name="bell" />
        <Loading fallback={null}>
          <Show when={unread.data > 0}>
            <span class="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] leading-4 font-semibold text-white">
              {unread.data > 99 ? "99+" : unread.data}
            </span>
          </Show>
        </Loading>
      </PopoverTrigger>
      <PopoverContent class="flex w-96 flex-col gap-2 p-3">
        <Show when={open()}>
          <NotificationList onDone={() => setOpen(false)} />
        </Show>
      </PopoverContent>
    </Popover>
  );
}

const ACTIONS = { mention: "mentioned you", reply: "replied" } as const;

function NotificationList(props: { onDone: () => void }) {
  const navigate = useNavigate();
  const notifications = useQuery(() => convexQuery(api.notifications.list, {}));
  const markRead = useConvexMutation(api.notifications.markRead);
  return (
    <>
      <div class="flex items-center justify-between">
        <PopoverTitle class="text-sm font-semibold">Notifications</PopoverTitle>
        <Button variant="outline" onClick={() => void markRead({})}>
          Mark all read
        </Button>
      </div>
      <Loading fallback={<Spinner />}>
        <Show
          when={notifications.data.length > 0}
          fallback={<p class="py-4 text-center text-sm text-muted">Nothing yet.</p>}
        >
          <ul class="flex max-h-96 flex-col overflow-y-auto" aria-label="Notifications">
            <For each={notifications.data} keyed={(item) => item._id}>
              {(item) => (
                <li>
                  <button
                    type="button"
                    class="flex w-full flex-col gap-0.5 rounded-md px-2 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                    onClick={() => {
                      void markRead({ notificationId: item()._id });
                      props.onDone();
                      void navigate({
                        to: "/projects/$slug/content/$modelApiId/$entryId",
                        params: {
                          slug: item().projectSlug,
                          modelApiId: item().modelApiId,
                          entryId: item().entryId,
                        },
                        search: { env: item().environmentApiId },
                      });
                    }}
                  >
                    <span class="flex items-center gap-2 text-sm">
                      <Show when={!item().read}>
                        <span class="size-2 rounded-full bg-red-600" aria-hidden="true" />
                        <span class="sr-only">Unread:</span>
                      </Show>
                      <span class={item().read ? "text-muted" : "font-medium"}>
                        {item().actor ?? "Someone"} {ACTIONS[item().kind]}
                      </span>
                      <span class="ml-auto text-xs text-muted">
                        {new Date(item().createdAt).toLocaleString([], {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </span>
                    </span>
                    <span class="line-clamp-2 text-xs text-muted">{item().excerpt}</span>
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Loading>
    </>
  );
}
