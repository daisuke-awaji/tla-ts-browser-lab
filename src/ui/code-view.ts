// Read-only code with line numbers and colors, and the line diff between two programs.
import { countChanges, diffLines, toHunks } from "../lib/diff";
import { tokenizeLines, type Token } from "../lib/highlight";
import { h } from "./dom";

const renderTokens = (tokens: readonly Token[]) =>
  tokens.map((token) => (token.kind === "plain" ? token.text : h("span", { class: `tok-${token.kind}` }, token.text)));

export interface CodeOptions {
  /** Lines to show, 1-based and inclusive; all lines when omitted. */
  range?: { start: number; end: number };
  /** Lines to mark, 1-based and inclusive. */
  marked?: { start: number; end: number };
  label?: string;
}

/** Code as rows of line number and text. Long lines wrap, so nothing scrolls sideways on a phone. */
export const renderCode = (source: string, options: CodeOptions = {}) => {
  const lines = tokenizeLines(source);
  const start = options.range?.start ?? 1;
  const end = Math.min(options.range?.end ?? lines.length, lines.length);
  const rows = [];
  for (let line = start; line <= end; line++) {
    const isMarked = options.marked !== undefined && line >= options.marked.start && line <= options.marked.end;
    rows.push(
      h(
        "div",
        { class: `row${isMarked ? " marked" : ""}`, "data-line": line },
        h("span", { class: "ln", "aria-hidden": "true" }, String(line)),
        h("span", { class: "lc" }, ...renderTokens(lines[line - 1] ?? [])),
      ),
    );
  }
  return h("div", { class: "code-lines", role: "group", "aria-label": options.label ?? "コード" }, ...rows);
};

export interface DiffOptions {
  beforeLabel: string;
  afterLabel: string;
}

/** The changed lines with two lines of context; unchanged runs fold into a "n 行は同じ" row. */
export const renderDiff = (before: string, after: string, options: DiffOptions) => {
  const lines = diffLines(before, after);
  const { added, removed } = countChanges(lines);
  const head = h(
    "div",
    { class: "diff-head" },
    h("span", { class: "diff-files" }, h("span", { class: "diff-old" }, options.beforeLabel), " → ", h("span", { class: "diff-new" }, options.afterLabel)),
    h("span", { class: "diff-count" }, h("span", { class: "plus" }, `+${added}`), " ", h("span", { class: "minus" }, `−${removed}`)),
  );
  if (added === 0 && removed === 0) {
    return h("div", { class: "diff" }, head, h("p", { class: "empty-note" }, "違いはありません。"));
  }
  const rows = toHunks(lines, 2).map((item) => {
    if (item.kind === "skip") return h("div", { class: "row skip" }, h("span", { class: "ln" }, "⋯"), h("span", { class: "lc" }, `${item.count} 行は同じ`));
    const sign = item.kind === "added" ? "+" : item.kind === "removed" ? "−" : " ";
    const number = item.kind === "removed" ? item.oldLine : item.newLine;
    return h(
      "div",
      { class: `row ${item.kind}` },
      h("span", { class: "ln", "aria-hidden": "true" }, String(number ?? "")),
      h(
        "span",
        { class: "lc" },
        h("span", { class: "sign", "aria-label": item.kind === "added" ? "追加" : item.kind === "removed" ? "削除" : undefined }, sign),
        ...renderTokens(tokenizeLines(item.text)[0] ?? []),
      ),
    );
  });
  return h("div", { class: "diff" }, head, h("div", { class: "code-lines diff-lines", role: "group", "aria-label": "差分" }, ...rows));
};
