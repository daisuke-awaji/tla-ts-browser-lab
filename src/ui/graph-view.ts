// Draws the explored state graph as SVG and marks the counterexample path in red.
// The graph pans and zooms with fingers or a mouse, and follows the step chosen in the timeline.
import type { CheckOutcome } from "../checker/protocol";
import { findTracePath, getEdgeKey, layoutGraph, type GraphNode, type Point } from "../lib/graph";
import { getStateKey, toJavaScriptValue } from "../lib/trace";
import { h, s } from "./dom";
import { attachPanZoom } from "./pan-zoom";
import type { StepStore } from "./step-store";

/** Up to this many states, each box lists its variables; above it, states are dots. */
const MOST_DETAILED_STATES = 40;
const MOST_EDGE_LABELS = 30;
const CHAR_WIDTH = 6.7;
const LINE_HEIGHT = 15;

export const renderGraph = (outcome: CheckOutcome, store?: StepStore) => {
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
    width: "100%",
    height: "100%",
    viewBox: `0 0 ${width} ${layout.height}`,
    "aria-label": `状態グラフ：${graph.nodes.length} 状態、${graph.edges.length} 遷移`,
  }) as SVGSVGElement;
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

  const details = h("div", { class: "state-details muted", "aria-live": "polite" }, "状態をタップすると、変数の値を表示します。");
  const groups = new Map<string, SVGElement>();
  const traceIndexOf = new Map(path.nodeIds.map((id, index) => [id, index] as const));
  const describe = (node: GraphNode) => {
    const index = traceIndexOf.get(node.id);
    const role = node.isInitial ? "初期状態" : node.id === failingId ? "不変条件が破れた状態" : "状態";
    details.replaceChildren(
      h("strong", {}, index !== undefined ? `${role}（反例の手順 ${index}）` : role),
      h("pre", {}, (lines.get(node.id) ?? []).join("\n")),
    );
    details.classList.remove("muted");
  };
  const nodeLayer = s("g", { class: "nodes" });
  for (const node of graph.nodes) {
    const point = layout.positions.get(node.id);
    if (point === undefined) continue;
    const { width, height } = sizes.get(node.id) ?? { width: 0, height: 0 };
    const classes = ["node", node.isInitial ? "initial" : "", onPath.has(node.id) ? "path" : "", node.id === failingId ? "failing" : ""]
      .filter(Boolean)
      .join(" ");
    const text = lines.get(node.id) ?? [];
    const group = s(
      "g",
      { class: classes, tabindex: 0, role: "button", "data-node": node.id, "aria-label": text.join("、") || "状態" },
      s("title", {}, text.join("\n")),
    );
    groups.set(node.id, group);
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
      const index = traceIndexOf.get(node.id);
      if (store !== undefined && index !== undefined) store.set(index);
      describe(node);
      nodeLayer.querySelectorAll(".node.selected").forEach((element) => element.classList.remove("selected"));
      group.classList.add("selected");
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
    store !== undefined && h("span", { class: "legend-item current" }, "表示中の手順"),
  );
  const count = h("p", { class: "muted small graph-count" }, `${graph.nodes.length} 状態 / ${graph.edges.length} 遷移（自分に戻る遷移は省略）`);
  const note =
    outcome.status === "passed"
      ? undefined
      : h("p", { class: "muted small" }, "違反が見つかった時点で探索を止めるため、ここに出るのはそこまでに探索した状態です。");

  const viewport = h("div", {
    class: "graph-viewport",
    tabindex: 0,
    role: "application",
    "aria-label": "状態グラフ。ドラッグで移動、ピンチか Ctrl+ホイールで拡大縮小。キーボードでは矢印で移動、+ と - で拡大縮小、0 で全体表示",
  });
  viewport.append(svg);
  const view = attachPanZoom(
    viewport,
    svg,
    { width, height: layout.height },
    {
      // Detailed graphs start zoomed in enough to read, at the step shown in the timeline.
      initialFocus: isDetailed
        ? () => layout.positions.get(path.nodeIds[store?.get() ?? 0] ?? graph.nodes.find((node) => node.isInitial)?.id ?? "")
        : undefined,
    },
  );
  const control = (label: string, text: string, action: () => void) =>
    h("button", { type: "button", class: "map-button", "aria-label": label, title: label, onclick: action }, text);
  const centerOnStep = (onlyIfHidden: boolean) => {
    const id = store === undefined ? undefined : path.nodeIds[store.get()];
    const point = id === undefined ? undefined : layout.positions.get(id);
    if (point !== undefined) view.centerOn(point.x, point.y, onlyIfHidden);
  };
  const controls = h(
    "div",
    { class: "map-controls" },
    control("拡大", "＋", () => view.zoomBy(1.4)),
    control("縮小", "－", () => view.zoomBy(1 / 1.4)),
    control("全体を表示", "⤢", () => view.fit()),
    store !== undefined && path.nodeIds.length > 0 && control("表示中の手順へ移動", "◎", () => centerOnStep(false)),
  );

  // The mini player above the graph moves through the counterexample, like the timeline does.
  let stepper: HTMLElement | undefined;
  if (store !== undefined && path.nodeIds.length > 0) {
    const label = h("span", { class: "graph-step-label", "aria-live": "polite" });
    const prev = h("button", { type: "button", class: "nav-button small", "aria-label": "前の手順", onclick: () => store.set(store.get() - 1) }, "‹");
    const next = h("button", { type: "button", class: "nav-button small", "aria-label": "次の手順", onclick: () => store.set(store.get() + 1) }, "›");
    stepper = h("div", { class: "graph-stepper" }, prev, label, next);
    const calls = outcome.trace.map((step, index) => (index === 0 ? "初期状態" : toJavaScriptValue(step.call ?? "")));
    const update = (index: number) => {
      label.replaceChildren(h("span", { class: "muted" }, `手順 ${index} / ${store.count - 1}`), " ", h("code", {}, calls[index] ?? ""));
      prev.disabled = index === 0;
      next.disabled = index === store.count - 1;
      nodeLayer.querySelectorAll(".node.current").forEach((element) => element.classList.remove("current"));
      const id = path.nodeIds[index];
      const node = id === undefined ? undefined : graph.nodes.find((found) => found.id === id);
      if (id !== undefined) groups.get(id)?.classList.add("current");
      if (node !== undefined) describe(node);
      if (viewport.isConnected) requestAnimationFrame(() => centerOnStep(true));
    };
    store.subscribe(update);
    update(store.get());
  }

  return h(
    "div",
    { class: "graph-view" },
    legend,
    stepper,
    h("div", { class: "graph-frame" }, viewport, controls),
    h("p", { class: "muted small graph-hint" }, "ドラッグで移動、ピンチで拡大縮小。状態をタップすると値を表示します。"),
    details,
    count,
    note,
  );
};
