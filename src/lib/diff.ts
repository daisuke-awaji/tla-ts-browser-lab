// A line diff (longest common subsequence) between two programs, and its hunks with a little context.

export interface DiffLine {
  kind: "same" | "added" | "removed";
  text: string;
  /** The line number in the old text; undefined for an added line. */
  oldLine?: number;
  /** The line number in the new text; undefined for a removed line. */
  newLine?: number;
}

export type DiffItem = DiffLine | { kind: "skip"; count: number };

/** Above this many line pairs, the diff gives up on matching and shows the texts as replaced. */
const MOST_CELLS = 4_000_000;

const splitLines = (text: string) => {
  const lines = text.split("\n");
  if (lines.length > 1 && lines.at(-1) === "") lines.pop();
  return lines;
};

export const diffLines = (before: string, after: string): DiffLine[] => {
  const a = splitLines(before);
  const b = splitLines(after);
  const n = a.length;
  const m = b.length;
  const result: DiffLine[] = [];
  if (n * m > MOST_CELLS) {
    a.forEach((text, index) => result.push({ kind: "removed", text, oldLine: index + 1 }));
    b.forEach((text, index) => result.push({ kind: "added", text, newLine: index + 1 }));
    return result;
  }
  // common[i][j] is the length of the longest common subsequence of a[i..] and b[j..].
  const common = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      common[i][j] = a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      result.push({ kind: "same", text: a[i], oldLine: i + 1, newLine: j + 1 });
      i++;
      j++;
    } else if (common[i + 1][j] >= common[i][j + 1]) {
      result.push({ kind: "removed", text: a[i], oldLine: i + 1 });
      i++;
    } else {
      result.push({ kind: "added", text: b[j], newLine: j + 1 });
      j++;
    }
  }
  for (; i < n; i++) result.push({ kind: "removed", text: a[i], oldLine: i + 1 });
  for (; j < m; j++) result.push({ kind: "added", text: b[j], newLine: j + 1 });
  return result;
};

/** Keeps `context` unchanged lines around each change and folds longer unchanged runs into a skip. */
export const toHunks = (lines: readonly DiffLine[], context = 2): DiffItem[] => {
  const isNearChange = lines.map(() => false);
  lines.forEach((line, index) => {
    if (line.kind === "same") return;
    for (let near = Math.max(0, index - context); near <= Math.min(lines.length - 1, index + context); near++) isNearChange[near] = true;
  });
  const items: DiffItem[] = [];
  let skipped = 0;
  lines.forEach((line, index) => {
    if (isNearChange[index]) {
      if (skipped > 0) items.push({ kind: "skip", count: skipped });
      skipped = 0;
      items.push(line);
    } else {
      skipped++;
    }
  });
  if (skipped > 0) items.push({ kind: "skip", count: skipped });
  return items;
};

export const countChanges = (lines: readonly DiffLine[]) => ({
  added: lines.filter((line) => line.kind === "added").length,
  removed: lines.filter((line) => line.kind === "removed").length,
});
