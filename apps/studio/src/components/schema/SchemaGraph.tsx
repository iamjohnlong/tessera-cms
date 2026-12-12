import { useNavigate, useRouter } from "@tanstack/solid-router";
import { Card, EmptyState, Icon, IconButton, type IconName } from "@tessera-cms/ui";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { useWorkspace } from "~/lib/workspace";
import {
  edgePath,
  type GraphEdgeKind,
  type GraphNode,
  type GraphNodeKind,
  layoutSchemaGraph,
  NODE_HEIGHT,
  NODE_WIDTH,
} from "./graphLayout";
import { KIND_LABELS, KIND_META } from "./labels";

/** Each node kind's icon and colours: the icon tile's fill and the icon's colour. */
const NODE_STYLE: Record<
  GraphNodeKind,
  { icon: IconName; label: string; tile: string; tint: string }
> = {
  model: {
    icon: KIND_META.model.icon,
    label: KIND_LABELS.model,
    tile: "fill-indigo-50 dark:fill-indigo-500/15",
    tint: "text-indigo-600 dark:text-indigo-300",
  },
  singleton: {
    icon: KIND_META.singleton.icon,
    label: KIND_LABELS.singleton,
    tile: "fill-amber-50 dark:fill-amber-500/15",
    tint: "text-amber-600 dark:text-amber-300",
  },
  component: {
    icon: KIND_META.component.icon,
    label: KIND_LABELS.component,
    tile: "fill-sky-50 dark:fill-sky-500/15",
    tint: "text-sky-600 dark:text-sky-300",
  },
  enumeration: {
    icon: "list",
    get label() {
      return t("common.enumeration");
    },
    tile: "fill-emerald-50 dark:fill-emerald-500/15",
    tint: "text-emerald-600 dark:text-emerald-300",
  },
};

const EDGE_STYLE: Record<
  GraphEdgeKind,
  { label: string; stroke: string; marker: string; dash?: string }
> = {
  reference: {
    get label() {
      return t("schemaGraph.reference");
    },
    stroke: "stroke-indigo-500/70 dark:stroke-indigo-400/70",
    marker: "fill-indigo-500/80 dark:fill-indigo-400/80",
  },
  component: {
    get label() {
      return t("common.component");
    },
    stroke: "stroke-sky-500/70 dark:stroke-sky-400/70",
    marker: "fill-sky-500/80 dark:fill-sky-400/80",
    dash: "6 4",
  },
  enum: {
    get label() {
      return t("common.enumeration");
    },
    stroke: "stroke-emerald-500/70 dark:stroke-emerald-400/70",
    marker: "fill-emerald-500/80 dark:fill-emerald-400/80",
    dash: "2 4",
  },
};
const EDGE_KINDS: GraphEdgeKind[] = ["reference", "component", "enum"];

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 2.5;
const clampZoom = (k: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k));
const truncate = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/**
 * The schema as a graph (MOD-10): models, singletons, components and enumerations as nodes,
 * with an edge per reference, component embed and enum use, labelled with the fields (`[]` marks
 * a list). Drag to pan, wheel or the buttons to zoom; a node opens that model or enumeration.
 */
export function SchemaGraph(props: { selectedId?: string | undefined }) {
  const workspace = useWorkspace();
  const router = useRouter();
  const navigate = useNavigate({ from: "/projects/$slug/schema" });
  const layout = createMemo(() => layoutSchemaGraph(workspace().snapshot));
  const [view, setView] = createSignal({ x: 0, y: 0, k: 1 });
  const [hovered, setHovered] = createSignal<string | null>(null);
  let container: HTMLDivElement | undefined;
  let svg: SVGSVGElement | undefined;
  let pan: { pointerId: number; x: number; y: number } | null = null;

  const fit = () => {
    if (!container) return;
    const { width, height } = layout();
    const k = clampZoom(
      Math.min(1, (container.clientWidth - 32) / width, (container.clientHeight - 96) / height),
    );
    setView({
      x: (container.clientWidth - width * k) / 2,
      y: Math.max(48, (container.clientHeight - height * k) / 2),
      k,
    });
  };

  /** Zooms by `factor` keeping the point (mx, my) of the canvas where it is. */
  const zoomAt = (factor: number, mx: number, my: number) => {
    const { x, y, k } = view();
    const next = clampZoom(k * factor);
    setView({ x: mx - ((mx - x) / k) * next, y: my - ((my - y) / k) * next, k: next });
  };
  const zoomCenter = (factor: number) =>
    zoomAt(factor, (container?.clientWidth ?? 0) / 2, (container?.clientHeight ?? 0) / 2);

  onSettled(() => {
    fit();
    // Wheel zoom must cancel page scrolling, which needs a non-passive listener.
    const onWheel = (event: WheelEvent) => {
      if (!svg) return;
      event.preventDefault();
      const rect = svg.getBoundingClientRect();
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      zoomAt(
        Math.exp(-delta * (event.ctrlKey ? 0.01 : 0.0015)),
        event.clientX - rect.left,
        event.clientY - rect.top,
      );
    };
    svg?.addEventListener("wheel", onWheel, { passive: false });
    return () => svg?.removeEventListener("wheel", onWheel);
  });

  const nodeLocation = (node: GraphNode) => ({
    to: "/projects/$slug/schema" as const,
    params: { slug: workspace().project.slug },
    search: (prev: Record<string, unknown>) => ({
      ...prev,
      model: node.kind === "enumeration" ? undefined : node.id,
      enum: node.kind === "enumeration" ? node.id : undefined,
      view: undefined,
    }),
  });
  const connected = (id: string) => {
    const focus = hovered();
    if (!focus || focus === id) return true;
    return layout().edges.some(
      (edge) =>
        (edge.source === focus && edge.target === id) ||
        (edge.target === focus && edge.source === id),
    );
  };

  return (
    <Show
      when={layout().nodes.length > 0}
      fallback={
        <Card>
          <EmptyState
            icon="gitBranch"
            title={t("schemaGraph.nothingToGraphYet")}
            description={t("schemaGraph.modelsComponentsAndEnumerationsShowUp")}
          />
        </Card>
      }
    >
      <div
        ref={(element) => {
          container = element;
        }}
        class="relative h-[70svh] min-h-[24rem] overflow-hidden rounded-xl border border-line bg-surface shadow-xs lg:h-[calc(100svh-9.5rem)] lg:min-h-[28rem]"
      >
        <svg
          ref={(element) => {
            svg = element;
          }}
          class="absolute inset-0 size-full cursor-grab touch-none select-none active:cursor-grabbing"
          aria-labelledby="schema-graph-title"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            if (event.target instanceof Element && event.target.closest("a")) return;
            const { x, y } = view();
            pan = { pointerId: event.pointerId, x: event.clientX - x, y: event.clientY - y };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (pan?.pointerId !== event.pointerId) return;
            const start = pan;
            setView((current) => ({
              ...current,
              x: event.clientX - start.x,
              y: event.clientY - start.y,
            }));
          }}
          onPointerUp={() => {
            pan = null;
          }}
          onPointerCancel={() => {
            pan = null;
          }}
        >
          <title id="schema-graph-title">{t("schemaGraph.schemaGraph")}</title>
          <defs>
            <pattern
              id="schema-graph-dots"
              width={20 * view().k}
              height={20 * view().k}
              x={view().x}
              y={view().y}
              patternUnits="userSpaceOnUse"
            >
              <circle
                cx={view().k}
                cy={view().k}
                r={Math.max(0.6, view().k)}
                class="fill-zinc-300 dark:fill-zinc-700"
              />
            </pattern>
            <For each={EDGE_KINDS}>
              {(kind) => (
                <marker
                  id={`schema-graph-arrow-${kind}`}
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 9 5 L 0 9 z" class={EDGE_STYLE[kind].marker} />
                </marker>
              )}
            </For>
          </defs>
          <rect width="100%" height="100%" fill="url(#schema-graph-dots)" />
          <g transform={`translate(${view().x} ${view().y}) scale(${view().k})`}>
            <For each={layout().edges}>
              {(edge) => {
                const active = () =>
                  hovered() === null || hovered() === edge.source || hovered() === edge.target;
                const text = truncate(edge.label, 19);
                const width = text.length * 6.4 + 16;
                return (
                  <g class={`transition-opacity ${active() ? "opacity-100" : "opacity-15"}`}>
                    <title>{`${edge.label}: ${edge.twoWay ? t("schemaGraph.twoWayReference") : EDGE_STYLE[edge.kind].label.toLowerCase()}`}</title>
                    <path
                      d={edgePath(edge)}
                      fill="none"
                      stroke-width={hovered() !== null && active() ? 2 : 1.5}
                      stroke-dasharray={EDGE_STYLE[edge.kind].dash}
                      class={EDGE_STYLE[edge.kind].stroke}
                      marker-end={`url(#schema-graph-arrow-${edge.kind})`}
                      marker-start={
                        edge.twoWay ? `url(#schema-graph-arrow-${edge.kind})` : undefined
                      }
                    />
                    <g transform={`translate(${edge.labelAt.x} ${edge.labelAt.y})`}>
                      <rect
                        x={-width / 2}
                        y={-9}
                        width={width}
                        height={18}
                        rx={9}
                        class="fill-surface stroke-line"
                      />
                      <text
                        text-anchor="middle"
                        dominant-baseline="central"
                        class="fill-zinc-600 font-mono text-[10.5px] dark:fill-zinc-300"
                      >
                        {text}
                      </text>
                    </g>
                  </g>
                );
              }}
            </For>
            <For each={layout().nodes}>
              {(node) => {
                const style = NODE_STYLE[node.kind];
                const selected = () => props.selectedId === node.id;
                const location = () => nodeLocation(node);
                // The root is a <g> so the compiler creates the <a> in the SVG namespace.
                return (
                  <g
                    transform={`translate(${node.x} ${node.y})`}
                    class={`transition-opacity ${connected(node.id) ? "opacity-100" : "opacity-30"}`}
                  >
                    <a
                      href={router.buildLocation(location()).href}
                      class="group/node cursor-pointer outline-none"
                      aria-label={`${node.label}, ${style.label.toLowerCase()}`}
                      aria-current={selected() ? "true" : undefined}
                      onClick={(event) => {
                        event.preventDefault();
                        void navigate(location());
                      }}
                      onMouseEnter={() => setHovered(node.id)}
                      onMouseLeave={() => setHovered(null)}
                      onFocus={() => setHovered(node.id)}
                      onBlur={() => setHovered(null)}
                    >
                      <title>{`${node.label} (${node.apiId})`}</title>
                      <rect
                        width={NODE_WIDTH}
                        height={NODE_HEIGHT}
                        rx={10}
                        class={`fill-surface drop-shadow-xs transition-[stroke] group-hover/node:stroke-zinc-400 group-focus-visible/node:stroke-brand dark:group-hover/node:stroke-zinc-500 ${selected() ? "stroke-brand" : "stroke-line"}`}
                        stroke-width={selected() ? 2 : 1}
                      />
                      <rect x={12} y={13} width={32} height={32} rx={8} class={style.tile} />
                      <foreignObject x={20} y={21} width={16} height={16} class={style.tint}>
                        <Icon name={style.icon} class="size-4" />
                      </foreignObject>
                      <text x={56} y={27} class="fill-ink text-[13px] font-semibold">
                        {truncate(node.label, 18)}
                      </text>
                      <text x={56} y={44} class="fill-muted text-[11px]">
                        {style.label} ·{" "}
                        {node.kind === "enumeration"
                          ? t("schemaGraph.values", { count: node.count })
                          : t("schemaGraph.fields", { count: node.count })}
                      </text>
                    </a>
                  </g>
                );
              }}
            </For>
          </g>
        </svg>
        <div
          role="toolbar"
          aria-label={t("schemaGraph.zoom")}
          class="absolute top-3 end-3 flex items-center gap-0.5 rounded-lg border border-line bg-surface/90 p-0.5 shadow-xs backdrop-blur"
        >
          <IconButton
            variant="ghost"
            size="sm"
            icon="minus"
            label={t("schemaGraph.zoomOut")}
            onClick={() => zoomCenter(1 / 1.25)}
          />
          <span class="w-11 text-center text-xs text-muted tabular-nums">
            {Math.round(view().k * 100)}%
          </span>
          <IconButton
            variant="ghost"
            size="sm"
            icon="plus"
            label={t("schemaGraph.zoomIn")}
            onClick={() => zoomCenter(1.25)}
          />
          <span aria-hidden="true" class="mx-0.5 h-4 w-px bg-line" />
          <IconButton
            variant="ghost"
            size="sm"
            icon="maximize"
            label={t("schemaGraph.fitToScreen")}
            onClick={fit}
          />
        </div>
        <ul
          aria-label={t("schemaGraph.legend")}
          class="absolute bottom-3 start-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-line bg-surface/90 px-3 py-2 text-xs text-muted shadow-xs backdrop-blur"
        >
          <For each={EDGE_KINDS}>
            {(kind) => (
              <li class="flex items-center gap-1.5">
                <svg width="28" height="8" aria-hidden="true">
                  <line
                    x1="0"
                    y1="4"
                    x2="28"
                    y2="4"
                    stroke-width="2"
                    stroke-dasharray={EDGE_STYLE[kind].dash}
                    class={EDGE_STYLE[kind].stroke}
                  />
                </svg>
                {EDGE_STYLE[kind].label}
              </li>
            )}
          </For>
          <li class="flex items-center gap-1.5">
            <Trans
              message="schemaGraph.fieldAList"
              tags={{
                span: (children) => <span class="font-mono text-[11px] text-ink">{children}</span>,
              }}
            />
          </li>
          <li class="flex items-center gap-1.5">
            <Trans
              message="schemaGraph.aBTwoWay"
              tags={{
                span: (children) => <span class="font-mono text-[11px] text-ink">{children}</span>,
              }}
            />
          </li>
          <li class="hidden items-center gap-1.5 sm:flex">
            <Icon name="search" class="size-3.5" />
            {t("schemaGraph.scrollToZoomDragToPan")}
          </li>
        </ul>
      </div>
    </Show>
  );
}
