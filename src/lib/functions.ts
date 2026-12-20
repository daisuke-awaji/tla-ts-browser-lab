// Finds the lines of an exported function, so a step of the counterexample can show the code it ran.

/** The function name at the start of a call such as `login(false)`. */
export const getCallName = (call: string) => /^\s*([A-Za-z_$][\w$]*)/.exec(call)?.[1];

const escapeName = (name: string) => name.replace(/\$/g, "\\$");

const lineOf = (source: string, offset: number) => {
  let line = 1;
  for (let index = 0; index < offset && index < source.length; index++) if (source[index] === "\n") line++;
  return line;
};

/** Skips a string or comment starting at `index` and returns the index after it, or undefined if there is none. */
const skipLiteral = (source: string, index: number) => {
  const char = source[index];
  const next = source[index + 1];
  if (char === "/" && next === "/") {
    const end = source.indexOf("\n", index);
    return end === -1 ? source.length : end;
  }
  if (char === "/" && next === "*") {
    const end = source.indexOf("*/", index + 2);
    return end === -1 ? source.length : end + 2;
  }
  if (char === '"' || char === "'" || char === "`") {
    let end = index + 1;
    while (end < source.length && source[end] !== char) {
      if (source[end] === "\n" && char !== "`") break;
      end += source[end] === "\\" ? 2 : 1;
    }
    return end + 1;
  }
  return undefined;
};

const DECLARATION_START = /^\s*(export\s+|let\s|const\s|var\s|function\s|type\s|interface\s|class\s)/;

/**
 * The first and last line (1-based) of `export const name = ...`, `export let name = ...`
 * or `export function name(...) {...}`.
 */
export const findFunctionRange = (source: string, name: string): { start: number; end: number } | undefined => {
  const declaration = new RegExp(`(^|\\n)[ \\t]*export\\s+(?:async\\s+)?(const|let|function)\\s+${escapeName(name)}(?![\\w$])`).exec(source);
  if (declaration === null) return undefined;
  const begin = declaration.index + declaration[1].length;
  const isFunction = declaration[2] === "function";
  let depth = 0;
  let hasOpened = false;
  let index = begin;
  while (index < source.length) {
    const skipped = skipLiteral(source, index);
    if (skipped !== undefined) {
      index = skipped;
      continue;
    }
    const char = source[index];
    if (char === "(" || char === "{" || char === "[") {
      depth++;
      if (char === "{") hasOpened = true;
    } else if (char === ")" || char === "}" || char === "]") {
      depth--;
      if (depth === 0 && char === "}" && isFunction && hasOpened) return { start: lineOf(source, begin), end: lineOf(source, index) };
    } else if (char === ";" && depth === 0) {
      return { start: lineOf(source, begin), end: lineOf(source, index) };
    } else if (char === "\n" && depth === 0 && index > begin) {
      // Without a semicolon, the declaration ends where the next one starts.
      const rest = source.slice(index + 1);
      const nextLine = rest.split("\n").find((line) => line.trim() !== "");
      if (nextLine === undefined || DECLARATION_START.test(nextLine)) return { start: lineOf(source, begin), end: lineOf(source, index - 1) };
    }
    index++;
  }
  return { start: lineOf(source, begin), end: lineOf(source, source.length) };
};
