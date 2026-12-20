import { describe, expect, it } from "vitest";
import { findTracePath, getEdgeKey, layoutGraph, type StateGraphData } from "../src/lib/graph";
import { getStateKey, type Variable } from "../src/lib/trace";

const node = (id: string, level: number, count: number, isInitial = false) => {
  const variables: Variable[] = [["count", String(count)]];
  return { id, level, key: getStateKey(variables), variables, isInitial };
};

// a → b → d, a → c → d, d → a (a step back)
const graph: StateGraphData = {
  nodes: [node("a", 1, 0, true), node("b", 2, 1), node("c", 2, 2), node("d", 3, 3)],
  edges: [
    { from: "a", to: "b", call: "inc" },
    { from: "a", to: "c", call: "twice" },
    { from: "b", to: "d", call: "twice" },
    { from: "c", to: "d", call: "inc" },
    { from: "d", to: "a", call: "reset" },
  ],
};

describe("layoutGraph", () => {
  const layout = layoutGraph(graph, { layerGap: 100, siblingGap: 50, margin: 10 });
  it("puts each state in the layer of its shortest depth", () => {
    expect(layout.layers).toEqual([["a"], ["b", "c"], ["d"]]);
    expect(layout.layerOf.get("d")).toBe(2);
  });
  it("places layers top to bottom and centers narrow layers", () => {
    expect(layout.positions.get("a")).toEqual({ x: 35, y: 10 });
    expect(layout.positions.get("b")).toEqual({ x: 10, y: 110 });
    expect(layout.positions.get("c")).toEqual({ x: 60, y: 110 });
    expect(layout.positions.get("d")).toEqual({ x: 35, y: 210 });
    expect(layout.width).toBe(70);
    expect(layout.height).toBe(220);
  });
  it("orders a layer by the position of the parents", () => {
    // y's parent sits left of x's parent, so y comes first even though x was found first.
    const crossed: StateGraphData = {
      nodes: [node("r", 1, 0, true), node("p", 2, 1), node("q", 2, 2), node("x", 3, 3), node("y", 3, 4)],
      edges: [
        { from: "r", to: "p", call: "a" },
        { from: "r", to: "q", call: "b" },
        { from: "q", to: "x", call: "c" },
        { from: "p", to: "y", call: "d" },
      ],
    };
    expect(layoutGraph(crossed).layers[2]).toEqual(["y", "x"]);
  });
  it("keeps a state unreachable in the graph at its TLC level", () => {
    const loose: StateGraphData = { nodes: [node("a", 1, 0, true), node("z", 3, 9)], edges: [] };
    expect(layoutGraph(loose).layerOf.get("z")).toBe(2);
  });
});

describe("findTracePath", () => {
  it("matches trace states to nodes and the edges between them", () => {
    const path = findTracePath(graph, ["count = 0", "count = 2", "count = 3"]);
    expect(path.nodeIds).toEqual(["a", "c", "d"]);
    expect([...path.edgeKeys]).toEqual([getEdgeKey({ from: "a", to: "c", call: "twice" }), getEdgeKey({ from: "c", to: "d", call: "inc" })]);
    expect(path.isComplete).toBe(true);
  });
  it("stops at the first trace state missing from the graph", () => {
    const path = findTracePath(graph, ["count = 0", "count = 7", "count = 3"]);
    expect(path.nodeIds).toEqual(["a"]);
    expect(path.isComplete).toBe(false);
  });
});
