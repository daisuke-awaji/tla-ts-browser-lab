// Pure helpers that turn TLA-ts results into what the timeline shows.

/** One variable as `name` and its value printed in TLA+ syntax. */
export type Variable = readonly [name: string, value: string];

export interface RawStep {
  /** The call that led to this state, such as `login(FALSE)`; undefined for the initial state. */
  call: string | undefined;
  variables: readonly Variable[];
}

export interface TimelineStep {
  index: number;
  /** The call in JavaScript syntax, such as `login(false)`, or "初期状態". */
  call: string;
  isInitial: boolean;
  variables: readonly {
    name: string;
    value: string;
    isChanged: boolean;
  }[];
}

const LOCATION = / line \d+, col \d+ to line \d+, col \d+ of module \S+$/;

/**
 * Reads the call from a TLC action label. TLA-ts labels a step like
 * `login(FALSE) line 775, col 22 to line 775, col 75 of module ProgramCode`.
 */
export const parseCallLabel = (label: string | undefined, action: string | undefined) => {
  if (label === undefined) return action;
  const call = label.replace(LOCATION, "").trim();
  return call === "" ? action : call;
};

const WORDS: Record<string, string> = {
  TRUE: "true",
  FALSE: "false",
  Null: "null",
  Undefined: "undefined",
};

/**
 * Rewrites a value printed in TLA+ into JavaScript-like text, outside string literals:
 * TRUE → true, Null → null, <<1, 2>> → [1, 2], [a |-> 1] → {a: 1}, [function |-> ""] → ƒ.
 */
export const toJavaScriptValue = (text: string) => {
  let result = "";
  let index = 0;
  const closers: string[] = [];
  while (index < text.length) {
    const rest = text.slice(index);
    const char = text[index];
    if (char === '"') {
      let end = index + 1;
      while (end < text.length && text[end] !== '"') end += text[end] === "\\" ? 2 : 1;
      result += text.slice(index, end + 1);
      index = end + 1;
      continue;
    }
    const closure = /^\[function \|-> "[^"]*"\]/.exec(rest);
    if (closure !== null) {
      result += "ƒ";
      index += closure[0].length;
      continue;
    }
    if (rest.startsWith("<<")) {
      result += "[";
      closers.push("]");
      index += 2;
      continue;
    }
    if (rest.startsWith(">>")) {
      result += closers.pop() ?? ">>";
      index += 2;
      continue;
    }
    if (char === "[") {
      const isRecord = /^\[\s*[A-Za-z_][A-Za-z0-9_]*\s*\|->/.test(rest);
      result += isRecord ? "{" : "[";
      closers.push(isRecord ? "}" : "]");
      index += 1;
      continue;
    }
    if (char === "]") {
      result += closers.pop() ?? "]";
      index += 1;
      continue;
    }
    if (rest.startsWith(" |-> ")) {
      result += ": ";
      index += 5;
      continue;
    }
    const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest)?.[0];
    if (word !== undefined) {
      const isBoundary = index === 0 || !/[A-Za-z0-9_]/.test(text[index - 1]);
      result += isBoundary && WORDS[word] !== undefined ? WORDS[word] : word;
      index += word.length;
      continue;
    }
    result += char;
    index += 1;
  }
  return result;
};

/** Builds the timeline and marks each variable whose value differs from the previous step. */
export const buildTimeline = (steps: readonly RawStep[]): TimelineStep[] =>
  steps.map((step, index) => {
    const previous = index === 0 ? undefined : new Map(steps[index - 1].variables);
    return {
      index,
      call: index === 0 || step.call === undefined ? "初期状態" : toJavaScriptValue(step.call),
      isInitial: index === 0,
      variables: step.variables.map(([name, value]) => ({
        name,
        value: toJavaScriptValue(value),
        isChanged: previous !== undefined && previous.get(name) !== value,
      })),
    };
  });

/** A key that identifies a state by its variables, shared by the trace and the state graph. */
export const getStateKey = (variables: readonly Variable[]) =>
  variables.map(([name, value]) => `${name} = ${value}`).join("\n");

/** Reads the invariant names from a TLC configuration (`INVARIANT a` or `INVARIANTS a b`). */
export const getInvariantNames = (config: string) => {
  const names: string[] = [];
  const lines = config.split("\n");
  for (let index = 0; index < lines.length; index++) {
    const match = /^INVARIANTS?\b(.*)$/.exec(lines[index].trim());
    if (match === null) continue;
    const rest = match[1].trim();
    if (rest !== "") {
      names.push(...rest.split(/\s+/));
      continue;
    }
    // A bare INVARIANTS section lists names on the following indented lines.
    while (index + 1 < lines.length && /^\s+\S/.test(lines[index + 1])) {
      names.push(...lines[++index].trim().split(/\s+/));
    }
  }
  return names;
};
