// Draws the explored state graph as SVG and marks the counterexample path in red.
import type { CheckOutcome } from "../checker/protocol";
import { findTracePath, getEdgeKey, layoutGraph, type GraphNode, type Point } from "../lib/graph";
import { getStateKey, toJavaScriptValue } from "../lib/trace";
import { h, s } from "./dom";

/** Up to this many states, each box lists its variables; above it, states are dots. */
const MOST_DETAILED_STATES = 40;
const MOST_EDGE_LABELS = 30;
const CHAR_WIDTH = 6.7;
const LINE_HEIGHT = 15;

export const renderGraph = (outcome: CheckOutcome) => {
  const graph = outcome.graph;
  if (graph === undefined || graph.nodes.length === 0) {
    return h("div", { class: "empty" }, h("p", {}, outcome.graphNote ?? "状態グラフはありません。"));
  }
  const isDetailed = graph.nodes.length <= MOST_DETAILED_STATES;
  const lines = new Map(
    graph.nodes.map((node) => [node.id, node.variables.map(([name, value]) => `${name} = ${toJavaScriptValue(value)}`)]),
  );
  const size = (node: GraphNode) => {
    if (!isDetailed) return { width: 18, height: 18 };
    const text = lines.get(node.id) ?? [];
    return {
      width: Math.min(260, Math.max(60, ...text.map((line) => line.length * CHAR_WIDTH))) + 16,
      height: text.length * LINE_HEIGHT + 12,
    };
  };
  const sizes = new Map(graph.nodes.map((node) => [node.id, size(node)]));
  const widest = Math.max(...[...sizes.values()].map((value) => value.width));
  const tallest = Math.max(...[...sizes.values()].map((value) => value.height));
  const layout = layoutGraph(graph, {
    siblingGap: widest + (isDetailed ? 84 : 16),
    layerGap: tallest + (isDetailed ? 56 : 30),
    margin: Math.max(widest, tallest) / 2 + 40,
  });
  const path = findTracePath(graph, outcome.trace.map((step) => getStateKey(step.variables)));
  const onPath = new Set(path.nodeIds);
  const failingId = outcome.status === "passed" ? undefined : path.nodeIds.at(-1);

  // Room on the right for the edges that curve back to an earlier layer.
  const width = layout.width + 110;
  const svg = s("svg", {
    class: "graph",
    width,
    height: layout.height,
    viewBox: `0 0 ${width} ${layout.height}`,
    role: "img",
    "aria-label": `状態グラフ：${graph.nodes.length} 状態、${graph.edges.length} 遷移`,
  });
  svg.append(
    s(
      "defs",
      {},
      ...["normal", "path"].map((kind) =>
        s(
          "marker",
          {
            id: `arrow-${kind}`,
            viewBox: "0 0 10 10",
            refX: 9,
            refY: 5,
            markerUnits: "userSpaceOnUse",
            markerWidth: kind === "path" ? 11 : 9,
            markerHeight: kind === "path" ? 11 : 9,
            orient: "auto-start-reverse",
          },
          s("path", { d: "M 0 0 L 10 5 L 0 10 z", class: `arrow ${kind}` }),
        ),
      ),
    ),
  );

  const box = (id: string) => {
    const point = layout.positions.get(id) ?? { x: 0, y: 0 };
    const { width, height } = sizes.get(id) ?? { width: 0, height: 0 };
    return { ...point, width, height };
  };
  const edgeLayer = s("g", { class: "edges" });
  const labelLayer = s("g", { class: "edge-labels" });
  const pathEdges: SVGElement[] = [];
  for (const edge of graph.edges) {
    if (!layout.positions.has(edge.from) || !layout.positions.has(edge.to)) continue;
    const from = box(edge.from);
    const to = box(edge.to);
    const isPath = path.edgeKeys.has(getEdgeKey(edge));
    let d: string;
    let middle: Point & { isCentered?: boolean };
    const fromLayer = layout.layerOf.get(edge.from) ?? 0;
    const toLayer = layout.layerOf.get(edge.to) ?? 0;
    if (toLayer === fromLayer) {
      // Within one layer, a straight arrow between the facing sides.
      const direction = to.x > from.x ? 1 : -1;
      const start: Point = { x: from.x + (direction * from.width) / 2, y: from.y };
      const end: Point = { x: to.x - (direction * to.width) / 2, y: to.y };
      d = `M ${start.x} ${start.y} L ${end.x} ${end.y}`;
      middle = { x: (start.x + end.x) / 2, y: start.y - 9, isCentered: true };
    } else if (toLayer > fromLayer) {
      const start: Point = { x: from.x, y: from.y + from.height / 2 };
      const end: Point = { x: to.x, y: to.y - to.height / 2 };
      const bend = (end.y - start.y) / 2;
      d = `M ${start.x} ${start.y} C ${start.x} ${start.y + bend}, ${end.x} ${end.y - bend}, ${end.x} ${end.y}`;
      middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    } else {
      // A step back to an earlier layer curves out to the right of both states.
      const start: Point = { x: from.x + from.width / 2, y: from.y };
      const end: Point = { x: to.x + to.width / 2, y: to.y };
      const reach = Math.max(start.x, end.x) + 36 + Math.abs(start.y - end.y) / 6;
      d = `M ${start.x} ${start.y} C ${reach} ${start.y}, ${reach} ${end.y}, ${end.x} ${end.y}`;
      middle = { x: reach - 10, y: (start.y + end.y) / 2 };
    }
    const call = toJavaScriptValue(edge.call);
    const line = s("path", { d, class: `edge${isPath ? " path" : ""}`, "marker-end": `url(#arrow-${isPath ? "path" : "normal"})` }, s("title", {}, call));
    if (isPath) pathEdges.push(line);
    else edgeLayer.append(line);
    if (graph.edges.length <= MOST_EDGE_LABELS || isPath) {
      const label = middle.isCentered
        ? { x: middle.x, y: middle.y, "text-anchor": "middle" }
        : { x: middle.x + 4, y: middle.y + 3 };
      labelLayer.append(s("text", { ...label, class: `edge-label${isPath ? " path" : ""}` }, call));
    }
  }
  // Red edges go on top so the counterexample stays visible where edges cross.
  edgeLayer.append(...pathEdges);
  svg.append(edgeLayer);

  const details = h("div", { class: "state-details muted" }, "状態をクリックすると、変数の値を表示します。");
  const nodeLayer = s("g", { class: "nodes" });
  for (const node of graph.nodes) {
    const point = layout.positions.get(node.id);
    if (point === undefined) continue;
    const { width, height } = sizes.get(node.id) ?? { width: 0, height: 0 };
    const classes = ["node", node.isInitial ? "initial" : "", onPath.has(node.id) ? "path" : "", node.id === failingId ? "failing" : ""]
      .filter(Boolean)
      .join(" ");
    const text = lines.get(node.id) ?? [];
    const group = s("g", { class: classes, tabindex: 0, "data-node": node.id }, s("title", {}, text.join("\n")));
    group.append(s("rect", { x: point.x - width / 2, y: point.y - height / 2, width, height, rx: isDetailed ? 8 : 9 }));
    if (node.isInitial) {
      group.append(s("text", { x: point.x - width / 2, y: point.y - height / 2 - 6, class: "node-badge" }, "初期状態"));
    }
    if (isDetailed) {
      text.forEach((content, index) => {
        group.append(
          s("text", { x: point.x - width / 2 + 8, y: point.y - height / 2 + 6 + LINE_HEIGHT * (index + 0.8), class: "node-text" }, content),
        );
      });
    }
    const show = () => {
      details.replaceChildren(
        h("strong", {}, node.isInitial ? "初期状態" : node.id === failingId ? "不変条件が破れた状態" : "状態"),
        h("pre", {}, text.join("\n")),
      );
      details.classList.remove("muted");
    };
    group.addEventListener("click", show);
    group.addEventListener("keydown", (event) => {
      if ((event as KeyboardEvent).key === "Enter") show();
    });
    nodeLayer.append(group);
  }
  svg.append(nodeLayer, labelLayer);

  const legend = h(
    "div",
    { class: "legend" },
    h("span", { class: "legend-item initial" }, "初期状態"),
    outcome.status !== "passed" && h("span", { class: "legend-item path" }, "反例の経路"),
    outcome.status !== "passed" && h("span", { class: "legend-item failing" }, "破れた状態"),
    h("span", { class: "muted" }, `${graph.nodes.length} 状態 / ${graph.edges.length} 遷移（自分に戻る遷移は省略）`),
  );
  const note =
    outcome.status === "passed"
      ? undefined
      : h("p", { class: "muted small" }, "違反が見つかった時点で探索を止めるため、ここに出るのはそこまでに探索した状態です。");
  return h("div", { class: "graph-view" }, legend, note, h("div", { class: "graph-scroll" }, svg), details);
};
