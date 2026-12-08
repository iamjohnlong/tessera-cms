import { Link } from "@tanstack/solid-router";
import { For, Show } from "solid-js";
import { useWorkspace } from "~/lib/workspace";
import { type AgendaItem, formatTime } from "./shared";

const MAX_PER_DAY = 3;

/** A month's grid in the viewer's time zone: Monday-first weeks covering the whole month. */
export function monthGrid(month: Date): { days: Date[]; from: number; to: number } {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(first);
  start.setDate(first.getDate() - ((first.getDay() + 6) % 7));
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const weeks = Math.ceil((((first.getDay() + 6) % 7) + last.getDate()) / 7);
  const days = Array.from({ length: weeks * 7 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return day;
  });
  const end = new Date(start);
  end.setDate(start.getDate() + weeks * 7);
  return { days, from: start.getTime(), to: end.getTime() };
}

const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

/** The dot colour of an item by how it went. */
const DOT: Record<AgendaItem["status"], string> = {
  pending: "bg-indigo-500",
  scheduled: "bg-indigo-500",
  running: "bg-amber-500",
  open: "bg-zinc-400",
  done: "bg-emerald-500",
  failed: "bg-red-500",
  partial: "bg-amber-500",
  cancelled: "bg-zinc-400",
};

const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: "short" });

/** A month grid whose days list the scheduled actions and releases due (or run) on them. */
export function MonthCalendar(props: { month: Date; items: AgendaItem[] }) {
  const workspace = useWorkspace();
  const grid = () => monthGrid(props.month);
  const byDay = () => {
    const days = new Map<string, AgendaItem[]>();
    for (const item of props.items) {
      const key = dayKey(new Date(item.runAt));
      days.set(key, [...(days.get(key) ?? []), item]);
    }
    return days;
  };
  const today = dayKey(new Date());
  const linkClass =
    "flex min-w-0 items-center gap-1.5 rounded px-1 py-0.5 text-[11px] leading-4 transition-colors hover:bg-canvas";

  return (
    <div class="overflow-x-auto">
      <div class="grid min-w-[42rem] grid-cols-7 border-line">
        <For each={grid().days.slice(0, 7)}>
          {(day) => (
            <div class="border-b border-line px-2 py-1.5 text-[11px] font-medium text-muted uppercase">
              {weekdayFormat.format(day)}
            </div>
          )}
        </For>
        <For each={grid().days}>
          {(day, index) => {
            const items = () => byDay().get(dayKey(day)) ?? [];
            const inMonth = day.getMonth() === props.month.getMonth();
            return (
              <section
                aria-label={day.toDateString()}
                class={`flex min-h-24 min-w-0 flex-col gap-0.5 border-line p-1 ${
                  index() % 7 === 6 ? "" : "border-r"
                } ${index() < grid().days.length - 7 ? "border-b" : ""} ${
                  inMonth ? "" : "bg-canvas/60"
                }`}
              >
                <span
                  class={`ml-auto flex size-6 items-center justify-center rounded-full text-xs tabular-nums ${
                    dayKey(day) === today
                      ? "bg-brand font-semibold text-white"
                      : inMonth
                        ? "text-ink"
                        : "text-muted/70"
                  }`}
                >
                  {day.getDate()}
                </span>
                <For each={items().slice(0, MAX_PER_DAY)}>
                  {(item) =>
                    item.kind === "release" ? (
                      <Link
                        to="/projects/$slug/releases/$releaseId"
                        params={{ slug: workspace().project.slug, releaseId: item.id }}
                        search={{ env: workspace().environment.apiId }}
                        class={linkClass}
                        title={`Release ${item.name}, ${item.status}`}
                      >
                        <span class={`size-1.5 shrink-0 rounded-full ${DOT[item.status]}`} />
                        <span class="shrink-0 text-muted tabular-nums">
                          {formatTime(item.runAt)}
                        </span>
                        <span class="truncate font-medium">{item.name}</span>
                      </Link>
                    ) : (
                      <Show
                        when={item.entry}
                        fallback={
                          <span class={`${linkClass} text-muted italic`}>
                            <span class={`size-1.5 shrink-0 rounded-full ${DOT[item.status]}`} />
                            Deleted entry
                          </span>
                        }
                      >
                        {(entry) => (
                          <Link
                            to="/projects/$slug/content/$modelApiId/$entryId"
                            params={{
                              slug: workspace().project.slug,
                              modelApiId: entry().modelApiId,
                              entryId: entry().id,
                            }}
                            search={{ env: workspace().environment.apiId }}
                            class={linkClass}
                            title={`${item.action === "publish" ? "Publish" : "Unpublish"} ${entry().title ?? "Untitled"}, ${item.status}`}
                          >
                            <span class={`size-1.5 shrink-0 rounded-full ${DOT[item.status]}`} />
                            <span class="shrink-0 text-muted tabular-nums">
                              {formatTime(item.runAt)}
                            </span>
                            <span class="truncate">
                              {item.action === "unpublish" ? "Unpublish " : ""}
                              {entry().title ?? "Untitled"}
                            </span>
                          </Link>
                        )}
                      </Show>
                    )
                  }
                </For>
                <Show when={items().length > MAX_PER_DAY}>
                  <span class="px-1 text-[11px] text-muted">
                    +{items().length - MAX_PER_DAY} more
                  </span>
                </Show>
              </section>
            );
          }}
        </For>
      </div>
    </div>
  );
}
