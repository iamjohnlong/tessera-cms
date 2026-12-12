import { Link } from "@tanstack/solid-router";
import { Skeleton } from "@tessera-cms/ui";
import { For, Show } from "solid-js";
import { dateFormatter, formatDate, t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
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

const weekdayFormat = () => dateFormatter({ weekday: "short" });
const dayHeadingFormat = () =>
  dateFormatter({
    weekday: "short",
    month: "short",
    day: "numeric",
  });

/** One scheduled action or release on the calendar: a link to it, with its time and outcome dot. */
function CalendarItem(props: { item: AgendaItem; class: string }) {
  const workspace = useWorkspace();
  return (
    <Show
      when={props.item.kind === "release" ? props.item : undefined}
      fallback={
        <Show
          when={props.item.kind === "schedule" ? props.item.entry : undefined}
          fallback={
            <span class={`${props.class} text-muted italic`}>
              <Trans
                message="calendar.deletedEntry"
                values={{
                  span: <span class={`size-1.5 shrink-0 rounded-full ${DOT[props.item.status]}`} />,
                }}
              />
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
              class={props.class}
              title={`${props.item.kind === "schedule" && props.item.action === "unpublish" ? t("common.unpublish") : t("common.publish")} ${entry().title ?? t("common.untitled")}, ${props.item.status}`}
            >
              <span class={`size-1.5 shrink-0 rounded-full ${DOT[props.item.status]}`} />
              <span class="shrink-0 text-muted tabular-nums">{formatTime(props.item.runAt)}</span>
              <span class="truncate">
                {props.item.kind === "schedule" && props.item.action === "unpublish"
                  ? t("calendar.unpublish")
                  : ""}
                {entry().title ?? t("common.untitled")}
              </span>
            </Link>
          )}
        </Show>
      }
    >
      {(release) => (
        <Link
          to="/projects/$slug/releases/$releaseId"
          params={{ slug: workspace().project.slug, releaseId: release().id }}
          search={{ env: workspace().environment.apiId }}
          class={props.class}
          title={t("calendar.release", { name: release().name, status: release().status })}
        >
          <span class={`size-1.5 shrink-0 rounded-full ${DOT[release().status]}`} />
          <span class="shrink-0 text-muted tabular-nums">{formatTime(release().runAt)}</span>
          <span class="truncate font-medium">{release().name}</span>
        </Link>
      )}
    </Show>
  );
}

/**
 * A month grid whose days list the scheduled actions and releases due (or run) on them. Where
 * the card is narrower than the full grid, it shows a compact month (day numbers with dots) and
 * the month's busy days as a list, so nothing scrolls sideways. `loading` holds the list's place
 * while the items load.
 */
export function MonthCalendar(props: { month: Date; items: AgendaItem[]; loading?: boolean }) {
  const grid = () => monthGrid(props.month);
  const byDay = () => {
    const days = new Map<string, AgendaItem[]>();
    for (const item of props.items) {
      const key = dayKey(new Date(item.runAt));
      days.set(key, [...(days.get(key) ?? []), item]);
    }
    return days;
  };
  const busyDays = () =>
    grid().days.filter(
      (day) => day.getMonth() === props.month.getMonth() && byDay().has(dayKey(day)),
    );
  const today = dayKey(new Date());
  const dayNumberClass = (day: Date) =>
    `flex size-6 items-center justify-center rounded-full text-xs tabular-nums ${
      dayKey(day) === today
        ? "bg-brand font-semibold text-white"
        : day.getMonth() === props.month.getMonth()
          ? "text-ink"
          : "text-muted/70"
    }`;

  return (
    <div class="@container">
      <div class="hidden grid-cols-7 @2xl:grid">
        <For each={grid().days.slice(0, 7)}>
          {(day) => (
            <div class="border-b border-line px-2 py-1.5 text-[11px] font-medium text-muted uppercase">
              {weekdayFormat().format(day)}
            </div>
          )}
        </For>
        <For each={grid().days}>
          {(day, index) => {
            const items = () => byDay().get(dayKey(day)) ?? [];
            return (
              <section
                aria-label={formatDate(day, { dateStyle: "full" })}
                class={`flex min-h-24 min-w-0 flex-col gap-0.5 border-line p-1 ${
                  index() % 7 === 6 ? "" : "border-e"
                } ${index() < grid().days.length - 7 ? "border-b" : ""} ${
                  day.getMonth() === props.month.getMonth() ? "" : "bg-canvas/60"
                }`}
              >
                <span class={`ms-auto ${dayNumberClass(day)}`}>{day.getDate()}</span>
                <For each={items().slice(0, MAX_PER_DAY)}>
                  {(item) => (
                    <CalendarItem
                      item={item}
                      class="flex min-w-0 items-center gap-1.5 rounded px-1 py-0.5 text-[11px] leading-4 transition-colors hover:bg-canvas"
                    />
                  )}
                </For>
                <Show when={items().length > MAX_PER_DAY}>
                  <span class="px-1 text-[11px] text-muted">
                    {t("calendar.more", { value: items().length - MAX_PER_DAY })}
                  </span>
                </Show>
              </section>
            );
          }}
        </For>
      </div>
      <div class="@2xl:hidden">
        <div class="grid grid-cols-7 gap-y-1 border-b border-line px-2 py-2">
          <For each={grid().days.slice(0, 7)}>
            {(day) => (
              <div class="pb-1 text-center text-[11px] font-medium text-muted uppercase">
                {weekdayFormat().format(day)}
              </div>
            )}
          </For>
          <For each={grid().days}>
            {(day) => (
              <div
                class="flex flex-col items-center gap-0.5 py-0.5"
                title={
                  byDay().has(dayKey(day))
                    ? t("calendar.scheduled", {
                        date: formatDate(day, { dateStyle: "full" }),
                        count: byDay().get(dayKey(day))?.length,
                      })
                    : undefined
                }
              >
                <span class={dayNumberClass(day)}>{day.getDate()}</span>
                <span
                  class={`size-1 rounded-full ${
                    byDay().has(dayKey(day))
                      ? DOT[byDay().get(dayKey(day))?.[0]?.status ?? "pending"]
                      : "bg-transparent"
                  }`}
                />
              </div>
            )}
          </For>
        </div>
        <Show
          when={busyDays().length > 0}
          fallback={
            <Show
              when={!props.loading}
              fallback={
                <div class="flex h-[4.25rem] items-center justify-center px-4">
                  <Skeleton class="h-3.5 w-44" />
                </div>
              }
            >
              <p class="px-4 py-6 text-center text-[0.8125rem] text-muted">
                {t("calendar.nothingScheduledThisMonth")}
              </p>
            </Show>
          }
        >
          <ul class="divide-y divide-line">
            <For each={busyDays()}>
              {(day) => (
                <li class="flex flex-col gap-0.5 px-3 py-2.5">
                  <span
                    class={`px-1 text-xs font-medium ${dayKey(day) === today ? "text-brand" : "text-muted"}`}
                  >
                    {dayHeadingFormat().format(day)}
                  </span>
                  <For each={byDay().get(dayKey(day)) ?? []}>
                    {(item) => (
                      <CalendarItem
                        item={item}
                        class="flex min-w-0 items-center gap-2 rounded-md px-1 py-1 text-[0.8125rem] transition-colors hover:bg-canvas"
                      />
                    )}
                  </For>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </div>
    </div>
  );
}
