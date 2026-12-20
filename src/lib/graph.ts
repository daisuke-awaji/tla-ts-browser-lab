// The explored state graph: its shape, a layered layout, and the counterexample path in it.
import type { Variable } from "./trace";

export interface GraphNode {
  id: string;
  /** The BFS depth at which TLC first reached the state, starting at 1 for initial states. */
  level: number;
  /** The variables joined as `name = value` lines, shared with the trace. */
  key: string;
  variables: readonly Variable[];
  isInitial: boolean;
}

export interface GraphEdge {
  from: string;
  to: string;
  call: string;
}

export interface StateGraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface Point {
  x: number;
  y: number;
}

export interface GraphLayout {
  width: number;
  height: number;
  positions: Map<string, Point>;
  /** The node ids in each layer, top to bottom; a layer holds the states at one depth. */
  layers: string[][];
  layerOf: Map<string, number>;
}

export interface LayoutOptions {
  /** The distance between two layers, top to bottom. */
  layerGap: number;
  /** The distance between two states in one layer, left to right. */
  siblingGap: number;
  margin: number;
}

const DEFAULT_LAYOUT: LayoutOptions = { layerGap: 90, siblingGap: 160, margin: 40 };

export const getEdgeKey = (edge: Pick<GraphEdge, "from" | "to" | "call">) =>
  `${edge.from}->${edge.to}:${edge.call}`;

/**
 * Puts each state in the layer of its depth from an initial state, top to bottom,
 * and orders a layer by where the states' parents sit so that edges cross less.
 */
export const layoutGraph = (graph: StateGraphData, options: Partial<LayoutOptions> = {}): GraphLayout => {
  const { layerGap, siblingGap, margin } = { ...DEFAULT_LAYOUT, ...options };
  const layerOf = getDepths(graph);
  const layers: string[][] = [];
  for (const node of graph.nodes) {
    const layer = layerOf.get(node.id) ?? 0;
    (layers[layer] ??= []).push(node.id);
  }
  for (let index = 0; index < layers.length; index++) layers[index] ??= [];
  const parents = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (edge.from === edge.to) continue;
    const list = parents.get(edge.to) ?? [];
    list.push(edge.from);
    parents.set(edge.to, list);
  }
  const slot = new Map<string, number>();
  layers.forEach((layer, layerIndex) => {
    if (layerIndex > 0) {
      const order = new Map(layer.map((id, index) => [id, index]));
      const center = (id: string) => {
        const slots = (parents.get(id) ?? [])
          .filter((parent) => (layerOf.get(parent) ?? 0) < layerIndex)
          .map((parent) => slot.get(parent))
          .filter((value) => value !== undefined);
        return slots.length === 0 ? Number.POSITIVE_INFINITY : slots.reduce((sum, value) => sum + value, 0) / slots.length;
      };
      layer.sort((a, b) => center(a) - center(b) || (order.get(a) ?? 0) - (order.get(b) ?? 0));
    }
    // A slot is a position on a shared axis, so a narrow layer sits centered under a wide one.
    layer.forEach((id, index) => slot.set(id, index - (layer.length - 1) / 2));
  });
  const widest = Math.max(1, ...layers.map((layer) => layer.length));
  const positions = new Map<string, Point>();
  const centerX = margin + ((widest - 1) * siblingGap) / 2;
  layers.forEach((layer, layerIndex) => {
    for (const id of layer) {
      positions.set(id, { x: centerX + (slot.get(id) ?? 0) * siblingGap, y: margin + layerIndex * layerGap });
    }
  });
  return {
    width: margin * 2 + (widest - 1) * siblingGap,
    height: margin * 2 + Math.max(0, layers.length - 1) * layerGap,
    positions,
    layers,
    layerOf,
  };
};

/** The shortest distance of each state from an initial state. */
const getDepths = (graph: StateGraphData) => {
  const depth = new Map<string, number>();
  const next = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const list = next.get(edge.from) ?? [];
    list.push(edge.to);
    next.set(edge.from, list);
  }
  const queue = graph.nodes.filter((node) => node.isInitial).map((node) => node.id);
  for (const id of queue) depth.set(id, 0);
  for (let index = 0; index < queue.length; index++) {
    const id = queue[index];
    for (const target of next.get(id) ?? []) {
      if (depth.has(target)) continue;
      depth.set(target, (depth.get(id) ?? 0) + 1);
      queue.push(target);
    }
  }
  // A state the search reached but this graph can't connect stays in the column of its TLC level.
  for (const node of graph.nodes) if (!depth.has(node.id)) depth.set(node.id, Math.max(0, node.level - 1));
  return depth;
};

/**
 * Finds the counterexample in the graph: the node of each trace state, matched by its variables,
 * and the edges between consecutive ones.
 */
export const findTracePath = (graph: StateGraphData, traceKeys: readonly string[]) => {
  const byKey = new Map<string, string>();
  for (const node of graph.nodes) if (!byKey.has(node.key)) byKey.set(node.key, node.id);
  const nodeIds: string[] = [];
  for (const key of traceKeys) {
    const id = byKey.get(key);
    if (id === undefined) break;
    nodeIds.push(id);
  }
  const edgeKeys = new Set<string>();
  for (let index = 1; index < nodeIds.length; index++) {
    const edge = graph.edges.find((found) => found.from === nodeIds[index - 1] && found.to === nodeIds[index]);
    if (edge !== undefined) edgeKeys.add(getEdgeKey(edge));
  }
  return { nodeIds, edgeKeys, isComplete: nodeIds.length === traceKeys.length };
};
