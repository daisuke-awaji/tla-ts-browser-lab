import { describe, expect, it } from "vitest";
import { countChanges, diffLines, toHunks } from "../src/lib/diff";

describe("diffLines", () => {
  it("marks equal texts as unchanged", () => {
    const lines = diffLines("a\nb\n", "a\nb\n");
    expect(lines.map((line) => line.kind)).toEqual(["same", "same"]);
    expect(lines[1]).toMatchObject({ oldLine: 2, newLine: 2 });
  });
  it("finds a replaced line with line numbers on both sides", () => {
    const lines = diffLines("a\nb\nc", "a\nB\nc");
    expect(lines).toEqual([
      { kind: "same", text: "a", oldLine: 1, newLine: 1 },
      { kind: "removed", text: "b", oldLine: 2 },
      { kind: "added", text: "B", newLine: 2 },
      { kind: "same", text: "c", oldLine: 3, newLine: 3 },
    ]);
  });
  it("finds inserted and deleted lines", () => {
    const lines = diffLines("a\nc", "a\nb\nc\nd");
    expect(countChanges(lines)).toEqual({ added: 2, removed: 0 });
    expect(diffLines("a\nb\nc", "c").filter((line) => line.kind === "removed").map((line) => line.text)).toEqual(["a", "b"]);
  });
  it("handles empty texts", () => {
    expect(countChanges(diffLines("", "x"))).toEqual({ added: 1, removed: 1 });
    expect(diffLines("", "")).toEqual([{ kind: "same", text: "", oldLine: 1, newLine: 1 }]);
  });
});

describe("toHunks", () => {
  it("folds long unchanged runs and keeps context around changes", () => {
    const before = Array.from({ length: 20 }, (_, index) => `line ${index + 1}`).join("\n");
    const after = before.replace("line 10", "LINE 10");
    const items = toHunks(diffLines(before, after), 2);
    expect(items[0]).toEqual({ kind: "skip", count: 7 });
    expect(items.filter((item) => item.kind === "same").map((item) => ("text" in item ? item.text : ""))).toEqual([
      "line 8",
      "line 9",
      "line 11",
      "line 12",
    ]);
    expect(items.at(-1)).toEqual({ kind: "skip", count: 8 });
  });
  it("folds everything when nothing changed", () => {
    expect(toHunks(diffLines("a\nb", "a\nb"))).toEqual([{ kind: "skip", count: 2 }]);
  });
});
