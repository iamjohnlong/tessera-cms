import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import { locale, t } from "~/i18n";

/**
 * Small SVG charts for the usage dashboard: stacked daily bars and daily lines. The plot is an
 * SVG stretched to its box; labels are HTML around it, so they stay crisp at any width. Each day
 * has a native tooltip with its values.
 */

/** Series colours: SVG fill and stroke, and the legend's dot. */
export const SERIES_COLORS = [
  { fill: "fill-indigo-500", stroke: "stroke-indigo-500", dot: "bg-indigo-500" },
  { fill: "fill-sky-400", stroke: "stroke-sky-400", dot: "bg-sky-400" },
  { fill: "fill-emerald-500", stroke: "stroke-emerald-500", dot: "bg-emerald-500" },
  { fill: "fill-amber-400", stroke: "stroke-amber-400", dot: "bg-amber-400" },
  { fill: "fill-rose-400", stroke: "stroke-rose-400", dot: "bg-rose-400" },
  { fill: "fill-violet-400", stroke: "stroke-violet-400", dot: "bg-violet-400" },
  { fill: "fill-zinc-400", stroke: "stroke-zinc-400", dot: "bg-zinc-400" },
] as const;

export interface ChartSeries {
  key: string;
  label: string;
  values: (number | null)[];
}

/** The most series a chart draws; the rest are summed into "Other". */
const MAX_SERIES = 6;

/** Keeps the largest series and folds the others into one, so colours stay distinct. */
export function topSeries(series: ChartSeries[]): ChartSeries[] {
  if (series.length <= MAX_SERIES) return series;
  const rest = series.slice(MAX_SERIES - 1);
  return [
    ...series.slice(0, MAX_SERIES - 1),
    {
      key: "__other",
      label: t("charts.more", { count: rest.length }),
      values:
        rest[0]?.values.map((_, day) =>
          rest.reduce((sum, item) => sum + (item.values[day] ?? 0), 0),
        ) ?? [],
    },
  ];
}

const WIDTH = 600;
const HEIGHT = 160;

/** `2026-12-09` → `Dec 9`. */
const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(locale(), {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

/**
 * A rounded axis maximum: 1, 2 or 5 times a power of ten, at least `value`. `binary` rounds in
 * units of 1024 first, so byte axes read 50 KB, 100 KB rather than 49 KB, 98 KB.
 */
function niceMax(value: number, binary = false): number {
  if (value <= 0) return 1;
  const unit = binary ? 1024 ** Math.max(0, Math.floor(Math.log(value) / Math.log(1024))) : 1;
  const scaled = value / unit;
  const power = 10 ** Math.floor(Math.log10(scaled));
  const step = [1, 2, 5, 10].find((factor) => factor * power >= scaled) ?? 10;
  return step * power * unit;
}

function Frame(props: {
  label: string;
  days: string[];
  max: number;
  format: (value: number) => string;
  children: JSX.Element;
}) {
  return (
    <div class="flex min-w-0 flex-col gap-1.5">
      <div class="flex min-w-0 gap-2">
        <div
          class="flex h-40 w-12 shrink-0 flex-col justify-between text-end text-[11px] text-muted tabular-nums"
          aria-hidden="true"
        >
          <span class="-mt-1.5">{props.format(props.max)}</span>
          <span>{props.format(props.max / 2)}</span>
          <span class="-mb-1.5">0</span>
        </div>
        {/* `w-full` makes the plot's min-content width zero: without it the viewBox's 600px
            intrinsic width stretches narrow cards (and the page) sideways. */}
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          class="h-40 w-full min-w-0 flex-1 overflow-visible"
          role="img"
          aria-label={props.label}
        >
          <For each={[0, 0.5, 1]}>
            {(share) => (
              <line
                x1="0"
                x2={WIDTH}
                y1={HEIGHT * share}
                y2={HEIGHT * share}
                class="stroke-zinc-200 dark:stroke-white/10"
                stroke-dasharray={share === 1 ? undefined : "3 4"}
                vector-effect="non-scaling-stroke"
              />
            )}
          </For>
          {props.children}
        </svg>
      </div>
      <div class="ms-14 flex justify-between text-[11px] text-muted" aria-hidden="true">
        <span>{props.days[0] ? dayLabel(props.days[0]) : ""}</span>
        <Show when={props.days.length > 2}>
          <span>{dayLabel(props.days[Math.floor(props.days.length / 2)] ?? "")}</span>
        </Show>
        <span>{props.days.length > 1 ? dayLabel(props.days.at(-1) ?? "") : ""}</span>
      </div>
    </div>
  );
}

/** Each series' colour, name and `summary` of its values (a total, or the latest). */
function Legend(props: {
  series: ChartSeries[];
  format: (value: number) => string;
  summary: (values: (number | null)[]) => number;
}) {
  return (
    <ul class="flex flex-wrap gap-x-4 gap-y-1.5 text-xs" aria-label={t("charts.legend")}>
      <For each={props.series}>
        {(item, index) => (
          <li class="flex min-w-0 items-center gap-1.5">
            <span
              class={`size-2 shrink-0 rounded-full ${SERIES_COLORS[index() % SERIES_COLORS.length]?.dot}`}
              aria-hidden="true"
            />
            <span class="truncate text-muted">{item.label}</span>
            <span class="font-medium tabular-nums">{props.format(props.summary(item.values))}</span>
          </li>
        )}
      </For>
    </ul>
  );
}

/** Stacked bars per day, one colour per series, with a legend of totals. */
export function BarChart(props: {
  label: string;
  days: string[];
  series: ChartSeries[];
  format: (value: number) => string;
  /** The values are bytes: round the axis in 1024s. */
  binary?: boolean;
}) {
  const shown = () => topSeries(props.series);
  const totals = () =>
    props.days.map((_, day) => shown().reduce((sum, item) => sum + (item.values[day] ?? 0), 0));
  const max = () => niceMax(Math.max(0, ...totals()), props.binary);
  const slot = () => WIDTH / Math.max(1, props.days.length);
  return (
    <div class="flex flex-col gap-3">
      <Frame label={props.label} days={props.days} max={max()} format={props.format}>
        <For each={props.days}>
          {(day, index) => {
            const stacks = () => {
              let base = 0;
              return shown().map((item, position) => {
                const height = ((item.values[index()] ?? 0) / max()) * HEIGHT;
                base += height;
                return { y: HEIGHT - base, height, color: position };
              });
            };
            return (
              <g class="opacity-90 transition-opacity hover:opacity-100">
                <title>
                  {`${dayLabel(day)}: ${
                    shown()
                      .map((item) => `${item.label} ${props.format(item.values[index()] ?? 0)}`)
                      .join(", ") || t("charts.nothing")
                  }`}
                </title>
                {/* The whole column answers hover, even where it has no bar. */}
                <rect
                  x={index() * slot()}
                  width={slot()}
                  y="0"
                  height={HEIGHT}
                  class="fill-transparent hover:fill-zinc-500/5"
                />
                <For each={stacks()}>
                  {(stack) => (
                    <rect
                      x={index() * slot() + slot() * 0.18}
                      width={slot() * 0.64}
                      y={stack.y}
                      height={stack.height}
                      class={SERIES_COLORS[stack.color % SERIES_COLORS.length]?.fill}
                    />
                  )}
                </For>
              </g>
            );
          }}
        </For>
      </Frame>
      <Legend
        series={shown()}
        format={props.format}
        summary={(values) => values.reduce<number>((sum, value) => sum + (value ?? 0), 0)}
      />
    </div>
  );
}

/** A line per series over the days; days without a value leave a gap. */
export function LineChart(props: {
  label: string;
  days: string[];
  series: ChartSeries[];
  format: (value: number) => string;
  /** The values are bytes: round the axis in 1024s. */
  binary?: boolean;
}) {
  const shown = () => topSeries(props.series);
  const max = () =>
    niceMax(
      Math.max(0, ...shown().flatMap((item) => item.values.map((value) => value ?? 0))),
      props.binary,
    );
  const x = (day: number) =>
    props.days.length > 1 ? (day / (props.days.length - 1)) * WIDTH : WIDTH / 2;
  const y = (value: number) => HEIGHT - (value / max()) * HEIGHT;
  /** Runs of consecutive days with a value, as polyline point lists. */
  const runs = (values: (number | null)[]) => {
    const result: { day: number; value: number }[][] = [[]];
    values.forEach((value, day) => {
      if (value === null) result.push([]);
      else result.at(-1)?.push({ day, value });
    });
    return result.filter((run) => run.length > 0);
  };
  return (
    <div class="flex flex-col gap-3">
      <Frame label={props.label} days={props.days} max={max()} format={props.format}>
        <For each={shown()}>
          {(item, position) => {
            const color = () => SERIES_COLORS[position() % SERIES_COLORS.length];
            return (
              <For each={runs(item.values)}>
                {(run) => (
                  <g class={color()?.stroke}>
                    <polyline
                      points={run.map((point) => `${x(point.day)},${y(point.value)}`).join(" ")}
                      fill="none"
                      stroke-width="2"
                      stroke-linejoin="round"
                      vector-effect="non-scaling-stroke"
                    />
                    {/* Each day's value as a dot: a zero-length round-capped line stays round. */}
                    <For each={run}>
                      {(point) => (
                        <line
                          x1={x(point.day)}
                          x2={x(point.day)}
                          y1={y(point.value)}
                          y2={y(point.value)}
                          stroke-width="7"
                          stroke-linecap="round"
                          vector-effect="non-scaling-stroke"
                        >
                          <title>{`${item.label}, ${dayLabel(props.days[point.day] ?? "")}: ${props.format(point.value)}`}</title>
                        </line>
                      )}
                    </For>
                  </g>
                )}
              </For>
            );
          }}
        </For>
      </Frame>
      <Legend
        series={shown()}
        format={props.format}
        summary={(values) => values.findLast((value) => value !== null) ?? 0}
      />
    </div>
  );
}
