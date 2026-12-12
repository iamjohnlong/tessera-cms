import type { ModelKind, SchemaSnapshot } from "@tessera-cms/core";

/**
 * A layered (Sugiyama-style) layout of the schema graph, in plain TypeScript: models, components
 * and enumerations are nodes; references, component embeds and enum usage are edges.
 *
 * 1. Ranks: cycles are broken by reversing DFS back edges, then longest-path layering puts every
 *    target right of its source. Nodes with no incoming edge move next to their nearest target.
 * 2. Edges spanning several ranks get a dummy node per rank they cross, so they route around
 *    the nodes in between.
 * 3. Order within a rank: alternating barycenter sweeps to reduce crossings.
 * 4. Vertical position: each rank is placed as close as possible to the mean of its neighbours
 *    while keeping order and gaps (isotonic regression), over a few alternating passes.
 */

export type GraphNodeKind = ModelKind | "enumeration";
export type GraphEdgeKind = "reference" | "component" | "enum";

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  apiId: string;
  /** Fields of a model, values of an enumeration. */
  count: number;
  x: number;
  y: number;
}

export interface GraphPoint {
  x: number;
  y: number;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: GraphEdgeKind;
  /** The fields behind the edge: `author`, or `tags[]` for a list. */
  label: string;
  /** Route from the source's port to the target's port. */
  points: GraphPoint[];
  labelAt: GraphPoint;
  selfLoop: boolean;
  /** A two-way reference is behind the edge: the target has an inverse field (`author ⇄ posts[]`). */
  twoWay: boolean;
}

export interface GraphLayout {
  nodes: GraphNode[];
  edges: GraphEdge[];
  width: number;
  height: number;
}

export const NODE_WIDTH = 200;
export const NODE_HEIGHT = 58;
const DUMMY_HEIGHT = 26;
const RANK_GAP = 124;
const NODE_GAP = 26;
const PADDING = 48;
/** Minimum distance between the centres of two edge labels in one gap. */
const LABEL_SPACING = 22;
const KIND_ORDER: Record<GraphNodeKind, number> = {
  model: 0,
  singleton: 1,
  component: 2,
  enumeration: 3,
};

interface LayoutItem {
  id: string;
  height: number;
  rank: number;
  y: number;
  /** Neighbours in the previous and next rank (through dummies). */
  up: string[];
  down: string[];
}

export function layoutSchemaGraph(snapshot: SchemaSnapshot): GraphLayout {
  const nodes: GraphNode[] = [
    ...snapshot.models.map((model) => ({
      id: model.id,
      kind: model.kind,
      label: model.displayName,
      apiId: model.apiId,
      count: model.fields.length,
      x: 0,
      y: 0,
    })),
    ...snapshot.enumerations.map((enumeration) => ({
      id: enumeration.id,
      kind: "enumeration" as const,
      label: enumeration.displayName,
      apiId: enumeration.apiId,
      count: enumeration.values.length,
      x: 0,
      y: 0,
    })),
  ];
  if (nodes.length === 0) return { nodes, edges: [], width: 0, height: 0 };
  const nodeById = Object.fromEntries(nodes.map((node) => [node.id, node]));
  const nodeModels = Object.fromEntries(snapshot.models.map((model) => [model.id, model]));

  // One edge per (source, target, kind), labelled with every field behind it.
  const grouped: Record<
    string,
    { source: string; target: string; kind: GraphEdgeKind; fields: string[]; twoWay: boolean }
  > = {};
  const named = (field: { apiId: string; list: boolean }) =>
    field.list ? `${field.apiId}[]` : field.apiId;
  for (const model of snapshot.models) {
    for (const field of model.fields) {
      const config = field.config ?? {};
      // Two-way references: an inverse field isn't an edge of its own; it shows on its owning
      // field's edge, which then points both ways.
      if (config.inverseOf) continue;
      const targets: [GraphEdgeKind, string[]] | undefined =
        field.type === "reference" || field.type === "richText"
          ? ["reference", config.allowedModelIds ?? []]
          : field.type === "component"
            ? ["component", config.allowedComponentIds ?? []]
            : field.type === "enum" && config.enumerationId
              ? ["enum", [config.enumerationId]]
              : undefined;
      if (!targets) continue;
      const [kind, ids] = targets;
      for (const target of ids) {
        if (!nodeById[target]) continue;
        const key = `${model.id}>${target}>${kind}`;
        const inverse =
          field.type === "reference"
            ? nodeModels[target]?.fields.find(
                (other) =>
                  other.config?.inverseOf?.modelId === model.id &&
                  other.config.inverseOf.fieldId === field.id,
              )
            : undefined;
        grouped[key] ??= { source: model.id, target, kind, fields: [], twoWay: false };
        grouped[key].fields.push(inverse ? `${named(field)} ⇄ ${named(inverse)}` : named(field));
        if (inverse) grouped[key].twoWay = true;
      }
    }
  }
  const rawEdges = Object.entries(grouped).map(([id, edge]) => ({ id, ...edge }));

  // 1. Ranks. Self-loops don't take part; DFS back edges are reversed.
  const sortedNodes = [...nodes].sort(
    (a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.label.localeCompare(b.label),
  );
  const outgoing: Record<string, string[]> = {};
  for (const edge of rawEdges) {
    if (edge.source !== edge.target) {
      outgoing[edge.source] = [...(outgoing[edge.source] ?? []), edge.target];
    }
  }
  const reversed: Record<string, true> = {};
  const state: Record<string, "active" | "done"> = {};
  const visit = (id: string) => {
    state[id] = "active";
    for (const target of outgoing[id] ?? []) {
      if (state[target] === "active") reversed[`${id}>${target}`] = true;
      else if (!state[target]) visit(target);
    }
    state[id] = "done";
  };
  for (const node of sortedNodes) if (!state[node.id]) visit(node.id);

  // DAG edges (deduplicated), oriented from lower to higher rank.
  const dagEdges: { from: string; to: string }[] = [];
  const seenDag: Record<string, true> = {};
  for (const edge of rawEdges) {
    if (edge.source === edge.target) continue;
    const flip = reversed[`${edge.source}>${edge.target}`];
    const from = flip ? edge.target : edge.source;
    const to = flip ? edge.source : edge.target;
    if (seenDag[`${from}>${to}`]) continue;
    seenDag[`${from}>${to}`] = true;
    dagEdges.push({ from, to });
  }
  const rank: Record<string, number> = Object.fromEntries(nodes.map((node) => [node.id, 0]));
  const indegree: Record<string, number> = Object.fromEntries(nodes.map((node) => [node.id, 0]));
  for (const { to } of dagEdges) indegree[to] = (indegree[to] ?? 0) + 1;
  const queue = sortedNodes.filter((node) => indegree[node.id] === 0).map((node) => node.id);
  const topological: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift() as string;
    topological.push(id);
    for (const { from, to } of dagEdges) {
      if (from !== id) continue;
      rank[to] = Math.max(rank[to] ?? 0, (rank[id] ?? 0) + 1);
      indegree[to] = (indegree[to] ?? 0) - 1;
      if (indegree[to] === 0) queue.push(to);
    }
  }
  // Sources sit just left of their nearest target instead of all in the first rank.
  for (const id of [...topological].reverse()) {
    const hasIncoming = dagEdges.some((edge) => edge.to === id);
    const targets = dagEdges.filter((edge) => edge.from === id).map((edge) => rank[edge.to] ?? 0);
    if (!hasIncoming && targets.length > 0) rank[id] = Math.min(...targets) - 1;
  }

  // 2. Layout items: real nodes plus one dummy per rank a DAG edge crosses.
  const items: Record<string, LayoutItem> = {};
  for (const node of sortedNodes) {
    items[node.id] = {
      id: node.id,
      height: NODE_HEIGHT,
      rank: rank[node.id] ?? 0,
      y: 0,
      up: [],
      down: [],
    };
  }
  const chains: Record<string, string[]> = {};
  for (const { from, to } of dagEdges) {
    const chain = [from];
    for (let r = (rank[from] ?? 0) + 1; r < (rank[to] ?? 0); r++) {
      const id = `dummy:${from}>${to}:${r}`;
      items[id] = { id, height: DUMMY_HEIGHT, rank: r, y: 0, up: [], down: [] };
      chain.push(id);
    }
    chain.push(to);
    for (let i = 0; i + 1 < chain.length; i++) {
      const a = items[chain[i] as string] as LayoutItem;
      const b = items[chain[i + 1] as string] as LayoutItem;
      a.down.push(b.id);
      b.up.push(a.id);
    }
    chains[`${from}>${to}`] = chain;
  }
  const minRank = Math.min(0, ...Object.values(items).map((item) => item.rank));
  for (const item of Object.values(items)) item.rank -= minRank;
  const layers: LayoutItem[][] = Array.from(
    { length: Math.max(0, ...Object.values(items).map((item) => item.rank + 1)) },
    () => [],
  );
  for (const item of Object.values(items)) layers[item.rank]?.push(item);

  // 3. Order: barycenter sweeps down then up.
  const position: Record<string, number> = {};
  const index = (layer: LayoutItem[]) => {
    for (const [i, item] of layer.entries()) position[item.id] = i;
  };
  for (const layer of layers) index(layer as LayoutItem[]);
  for (let sweep = 0; sweep < 8; sweep++) {
    const down = sweep % 2 === 0;
    const order = down ? layers.slice(1) : layers.slice(0, -1).reverse();
    for (const layer of order as LayoutItem[][]) {
      const key = (item: LayoutItem) => {
        const neighbours = down ? item.up : item.down;
        if (neighbours.length === 0) return position[item.id] ?? 0;
        return neighbours.reduce((sum, id) => sum + (position[id] ?? 0), 0) / neighbours.length;
      };
      const keys = Object.fromEntries(layer.map((item) => [item.id, key(item)]));
      layer.sort((a, b) => (keys[a.id] ?? 0) - (keys[b.id] ?? 0));
      index(layer);
    }
  }

  // 4. Vertical positions: stacked and centred first, then pulled toward their neighbours.
  const tallest = Math.max(
    0,
    ...layers.map((layer) =>
      (layer as LayoutItem[]).reduce((sum, item) => sum + item.height + NODE_GAP, -NODE_GAP),
    ),
  );
  for (const layer of layers as LayoutItem[][]) {
    let y = (tallest - layer.reduce((sum, item) => sum + item.height + NODE_GAP, -NODE_GAP)) / 2;
    for (const item of layer) {
      item.y = y;
      y += item.height + NODE_GAP;
    }
  }
  const center = (id: string) => {
    const item = items[id] as LayoutItem;
    return item.y + item.height / 2;
  };
  for (let pass = 0; pass < 6; pass++) {
    const down = pass % 2 === 0;
    const order = down ? layers : [...layers].reverse();
    for (const layer of order as LayoutItem[][]) {
      const tops = pack(
        layer.map((item) => {
          const neighbours = [...item.up, ...item.down];
          const desired =
            neighbours.length > 0
              ? neighbours.reduce((sum, id) => sum + center(id), 0) / neighbours.length
              : item.y + item.height / 2;
          return desired - item.height / 2;
        }),
        layer.map((item) => item.height + NODE_GAP),
      );
      for (const [i, item] of layer.entries()) item.y = tops[i] ?? item.y;
    }
  }

  const xOf = (r: number) => r * (NODE_WIDTH + RANK_GAP);
  for (const node of nodes) {
    const item = items[node.id] as LayoutItem;
    node.x = xOf(item.rank);
    node.y = item.y;
  }

  // Edge routes: through the chain's dummies, from evenly spread ports on each node's side.
  const routes = rawEdges.map((edge) => {
    if (edge.source === edge.target) return { edge, via: [] as LayoutItem[], forward: true };
    const flip = reversed[`${edge.source}>${edge.target}`] === true;
    const chain = chains[flip ? `${edge.target}>${edge.source}` : `${edge.source}>${edge.target}`];
    const via = (chain ?? []).slice(1, -1).map((id) => items[id] as LayoutItem);
    return { edge, via: flip ? via.reverse() : via, forward: !flip };
  });
  // Ports per node side ("right" or "left"), ordered by where each edge heads, so edges don't cross
  // at the node.
  const ports: Record<string, { key: string; towardY: number }[]> = {};
  for (const { edge, via, forward } of routes) {
    if (edge.source === edge.target) continue;
    const firstVia = via[0];
    const lastVia = via[via.length - 1];
    const out = `${edge.source}:${forward ? "right" : "left"}`;
    const into = `${edge.target}:${forward ? "left" : "right"}`;
    ports[out] = [
      ...(ports[out] ?? []),
      {
        key: `${edge.id}:out`,
        towardY: firstVia ? firstVia.y + firstVia.height / 2 : center(edge.target),
      },
    ];
    ports[into] = [
      ...(ports[into] ?? []),
      {
        key: `${edge.id}:in`,
        towardY: lastVia ? lastVia.y + lastVia.height / 2 : center(edge.source),
      },
    ];
  }
  const portY: Record<string, number> = {};
  for (const [side, list] of Object.entries(ports)) {
    const item = items[side.slice(0, side.lastIndexOf(":"))] as LayoutItem;
    list.sort((a, b) => a.towardY - b.towardY);
    for (const [i, { key }] of list.entries()) {
      portY[key] = item.y + 12 + ((item.height - 24) * (i + 1)) / (list.length + 1);
    }
  }
  // Edges sharing a route (A → B and B → A) get their labels stacked instead of on top of each other.
  const labelsOnRoute: Record<string, number> = {};

  const edges: GraphEdge[] = routes.map(({ edge, via, forward }) => {
    const routeKey = [edge.source, edge.target].sort().join(">");
    const lane = labelsOnRoute[routeKey] ?? 0;
    labelsOnRoute[routeKey] = lane + 1;
    const dy = lane * 18;
    const source = items[edge.source] as LayoutItem;
    const label = edge.fields.join(", ");
    const { twoWay } = edge;
    const base = {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      kind: edge.kind,
      label,
      twoWay,
    };
    if (edge.source === edge.target) {
      const x = xOf(source.rank) + NODE_WIDTH;
      const top = source.y;
      return {
        ...base,
        selfLoop: true,
        points: [
          { x, y: top + 18 },
          { x: x - 36, y: top },
        ],
        labelAt: { x: x - 96, y: top - 13 },
      };
    }
    const target = items[edge.target] as LayoutItem;
    const sourceX = xOf(source.rank) + (forward ? NODE_WIDTH : 0);
    const targetX = xOf(target.rank) + (forward ? 0 : NODE_WIDTH);
    const points: GraphPoint[] = [
      { x: sourceX, y: portY[`${edge.id}:out`] ?? center(edge.source) },
    ];
    for (const item of via) {
      const y = item.y + item.height / 2 + dy;
      const left = xOf(item.rank);
      points.push(
        forward ? { x: left, y } : { x: left + NODE_WIDTH, y },
        forward ? { x: left + NODE_WIDTH, y } : { x: left, y },
      );
    }
    points.push({ x: targetX, y: portY[`${edge.id}:in`] ?? center(edge.target) });
    const middle = via[Math.floor((via.length - 1) / 2)];
    const first = points[0] as GraphPoint;
    const last = points[points.length - 1] as GraphPoint;
    const labelAt = middle
      ? { x: xOf(middle.rank) + NODE_WIDTH / 2, y: middle.y + middle.height / 2 + dy }
      : { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 + dy };
    return { ...base, selfLoop: false, points, labelAt };
  });

  // Labels in the same gap between ranks are spread apart so they don't overlap.
  const labelColumns: Record<number, GraphEdge[]> = {};
  for (const edge of edges) {
    const column = Math.round(edge.labelAt.x / 20);
    labelColumns[column] = [...(labelColumns[column] ?? []), edge];
  }
  for (const column of Object.values(labelColumns)) {
    column.sort((a, b) => a.labelAt.y - b.labelAt.y);
    const tops = pack(
      column.map((edge) => edge.labelAt.y),
      column.map(() => LABEL_SPACING),
    );
    for (const [i, edge] of column.entries()) {
      edge.labelAt = { x: edge.labelAt.x, y: tops[i] ?? edge.labelAt.y };
    }
  }

  // Normalize so the topmost node (or label, or self-loop) starts at the padding.
  const minY = Math.min(...nodes.map((node) => node.y - 40), ...edges.map((e) => e.labelAt.y - 20));
  const shift = PADDING - minY;
  for (const node of nodes) {
    node.x += PADDING;
    node.y += shift;
  }
  for (const edge of edges) {
    for (const point of edge.points) {
      point.x += PADDING;
      point.y += shift;
    }
    edge.labelAt = { x: edge.labelAt.x + PADDING, y: edge.labelAt.y + shift };
  }
  const width = Math.max(0, ...nodes.map((node) => node.x + NODE_WIDTH)) + PADDING;
  const height =
    Math.max(
      0,
      ...nodes.map((node) => node.y + NODE_HEIGHT),
      ...edges.map((e) => e.labelAt.y + 20),
    ) + PADDING;
  return { nodes, edges, width, height };
}

/**
 * Positions for items in a fixed order, each as close as possible (least squares) to its desired
 * position while staying at least `sizes[i]` below the previous one: isotonic regression by
 * pooling adjacent violators.
 */
function pack(desired: number[], sizes: number[]): number[] {
  const offsets: number[] = [];
  const blocks: { sum: number; count: number }[] = [];
  let offset = 0;
  for (const [i, value] of desired.entries()) {
    offsets.push(offset);
    blocks.push({ sum: value - offset, count: 1 });
    while (blocks.length > 1) {
      const last = blocks[blocks.length - 1] as { sum: number; count: number };
      const previous = blocks[blocks.length - 2] as { sum: number; count: number };
      if (previous.sum / previous.count <= last.sum / last.count) break;
      blocks.pop();
      previous.sum += last.sum;
      previous.count += last.count;
    }
    offset += sizes[i] ?? 0;
  }
  const positions: number[] = [];
  for (const block of blocks) {
    for (let n = 0; n < block.count; n++) {
      positions.push(block.sum / block.count + (offsets[positions.length] ?? 0));
    }
  }
  return positions;
}

/** An SVG path through the points, each hop a horizontal-tangent cubic curve. */
export function edgePath(edge: GraphEdge): string {
  const [first, ...rest] = edge.points;
  if (!first) return "";
  if (edge.selfLoop) {
    const end = rest[0] ?? first;
    return `M ${first.x} ${first.y} C ${first.x + 56} ${first.y}, ${end.x + 20} ${end.y - 56}, ${end.x} ${end.y}`;
  }
  let path = `M ${first.x} ${first.y}`;
  let previous = first;
  for (const point of rest) {
    const dx = (point.x - previous.x) / 2;
    path += ` C ${previous.x + dx} ${previous.y}, ${point.x - dx} ${point.y}, ${point.x} ${point.y}`;
    previous = point;
  }
  return path;
}
