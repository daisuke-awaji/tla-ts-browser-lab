/// <reference lib="webworker" />
// Compiles TypeScript to TLA+ and model checks it, all inside this worker.
import { isStackOverflow, TlaHeapBudgetError, TlaStackOverflowError, TlaStoreLimitError } from "tla-src/errors";
import { check, formatValue, TlaError, type CheckResult, type GraphState, type TraceStep } from "tla-src/index";
import { createLibrary } from "tla-src/typescript/program";
import { compileJsTla } from "tla-src/typescript/spec/api";
import { prepareHostRuntime } from "tla-src/typescript/spec/prepare";
import libraries from "virtual:ts-libs";
import type { GraphEdge, GraphNode, StateGraphData } from "../lib/graph";
import { getInvariantNames, getStateKey, parseCallLabel, type RawStep, type Variable } from "../lib/trace";
import type { CheckLimits, CheckOutcome, Phase, WorkerRequest, WorkerResponse } from "./protocol";

declare const self: DedicatedWorkerGlobalScope;

const post = (message: WorkerResponse) => self.postMessage(message);
const progress = (id: number | undefined, phase: Phase, loadedBytes?: number) =>
  post({ kind: "progress", id, phase, loadedBytes });

class LoadError extends Error {}

/** Streams js-tla-host.json so the page can show how much has arrived. */
const fetchHost = async () => {
  const response = await fetch(new URL(/* @vite-ignore */ "../js-tla-host.json", import.meta.url));
  if (!response.ok || response.body === null) throw new LoadError(`HTTP ${response.status}`);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  let reportedAt = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    if (loaded - reportedAt > 512 * 1024) {
      reportedAt = loaded;
      progress(undefined, "loading", loaded);
    }
  }
  progress(undefined, "preparing", loaded);
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
};

let engine: Promise<{ runtime: unknown; library: unknown }> | undefined;
const getEngine = () =>
  (engine ??= (async () => {
    const startedAt = performance.now();
    progress(undefined, "loading", 0);
    const host = await fetchHost().catch((error: unknown) => {
      throw new LoadError(`検査エンジンの実行環境を読み込めませんでした（${String(error)}）`);
    });
    const loaded = { runtime: prepareHostRuntime(host), library: createLibrary(libraries) };
    post({ kind: "ready", hostMs: performance.now() - startedAt });
    return loaded;
  })());

// TLA-ts reports a JavaScript exception, and its own refusals, as a failed Assert with the message.
const THROWN = /The first argument of Assert evaluated to FALSE; the second argument was:\n?\s*"(.*)"$/s;
const REFUSED = /^tla-ts can't /;

const toVariables = (state: Record<string, unknown>): Variable[] =>
  Object.entries(state).map(([name, value]) => [name, formatValue(value)] as const);

const toSteps = (trace: readonly TraceStep[] | undefined): RawStep[] =>
  (trace ?? []).map((step, index) => ({
    call: index === 0 ? undefined : parseCallLabel(step.label, step.action),
    variables: toVariables(step.state),
  }));

/** Collects the explored states and steps through TLA-ts's stateGraph hook. */
const createGraphCollector = (limit: number) => {
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  let isOverLimit = false;
  const addNode = (state: GraphState, isInitial: boolean) => {
    const id = state.fingerprint.toString();
    if (nodes.has(id)) return id;
    if (nodes.size >= limit) {
      isOverLimit = true;
      return undefined;
    }
    const variables = toVariables(state.getAlias() ?? state.getRecord());
    nodes.set(id, { id, level: state.level, key: getStateKey(variables), variables, isInitial });
    return id;
  };
  return {
    stateGraph: {
      addInitialState: (state: GraphState) => {
        addNode(state, true);
      },
      addStep: (state: GraphState, successor: GraphState, action: { name: string; label: string } | undefined) => {
        const from = addNode(state, false);
        const to = addNode(successor, false);
        if (from === undefined || to === undefined || from === to) return;
        const call = parseCallLabel(action?.label, action?.name) ?? "";
        edges.set(`${from}->${to}:${call}`, { from, to, call });
      },
    },
    getGraph: (): StateGraphData | undefined =>
      isOverLimit ? undefined : { nodes: [...nodes.values()], edges: [...edges.values()] },
  };
};

const getMessage = (error: unknown) =>
  isStackOverflow(error) || error instanceof TlaStackOverflowError
    ? "スタックが足りなくなりました。再帰が深すぎるか、状態が大きすぎます。"
    : error instanceof Error
      ? error.message
      : String(error);

const STATUS_TITLES: Record<CheckResult["status"], string> = {
  success: "違反は見つかりませんでした",
  error: "検査中にエラーが起きました",
  "assumption-violation": "前提（ASSUME）が成り立ちません",
  "invariant-violation": "不変条件が破れる手順が見つかりました",
  "property-violation": "性質が破れる手順が見つかりました",
  "liveness-violation": "進行性が破れる手順が見つかりました",
  "postcondition-violation": "事後条件が成り立ちません",
  "periodic-violation": "周期的な検査が失敗しました",
  deadlock: "デッドロックに達しました",
};

const runCheck = async (id: number, source: string, fileName: string, limits: CheckLimits): Promise<CheckOutcome> => {
  const { runtime, library } = await getEngine();
  progress(id, "compiling");
  const compileStartedAt = performance.now();
  let spec;
  try {
    spec = compileJsTla({ source, fileName, files: new Map() }, runtime, { library });
  } catch (error) {
    return { status: "error", title: "TypeScript を TLA+ に変換できませんでした", detail: getMessage(error), invariants: [], trace: [] };
  }
  const compileMs = performance.now() - compileStartedAt;
  const invariants = getInvariantNames(spec.config);
  const tla = { main: spec.source, config: spec.config, programCode: spec.loadModule("ProgramCode") };
  const budgets = { maxStoredValues: limits.storedValues, maxHeapObjects: limits.heapObjects };

  progress(id, "checking");
  const checkStartedAt = performance.now();
  let result: CheckResult;
  try {
    result = await check({ ...spec, ...budgets, workers: 1 });
  } catch (error) {
    const isLimit = error instanceof TlaStoreLimitError || error instanceof TlaHeapBudgetError;
    return {
      status: isLimit ? "limit" : "error",
      title: isLimit ? "状態が多すぎるため、検査を打ち切りました" : "検査中にエラーが起きました",
      detail: getMessage(error),
      invariants,
      compileMs,
      checkMs: performance.now() - checkStartedAt,
      trace: [],
      tla,
    };
  }
  const checkMs = performance.now() - checkStartedAt;

  // A second, cheap run collects the graph, only when the first one found few enough states.
  let graph: StateGraphData | undefined;
  let graphNote: string | undefined;
  if (result.distinctStates <= limits.graphStates) {
    progress(id, "graphing");
    const collector = createGraphCollector(limits.graphStates);
    try {
      await check({ ...spec, ...budgets, workers: 1, stateGraph: collector.stateGraph });
      graph = collector.getGraph();
    } catch (error) {
      graphNote = `状態グラフを作れませんでした：${getMessage(error)}`;
    }
  } else {
    graphNote = `状態が ${result.distinctStates.toLocaleString("ja-JP")} 個あり、描画の上限（${limits.graphStates} 個）を超えたため省略しました。`;
  }

  const thrown = THROWN.exec(result.failure?.message ?? "")?.[1];
  const base = {
    invariants,
    distinctStates: result.distinctStates,
    generatedStates: result.generatedStates,
    depth: result.depth,
    compileMs,
    checkMs,
    graph,
    graphNote,
    tla,
  };
  if (result.status === "success") {
    if (spec.exportCounts === undefined) {
      return { ...base, status: "nothing", title: "呼び出す関数がありません", detail: "関数を export すると、検査器がそれを任意の順番で呼びます。", trace: [] };
    }
    if (invariants.length === 0) {
      return {
        ...base,
        status: "nothing",
        title: "確かめる不変条件がありません",
        detail: "引数なしで boolean を返す関数を export すると、それが不変条件になります。例: export const ok = () => count >= 0;",
        trace: [],
      };
    }
    return { ...base, status: "passed", title: STATUS_TITLES.success, trace: [] };
  }
  if (result.status === "error") {
    if (thrown !== undefined && REFUSED.test(thrown)) {
      return {
        ...base,
        status: "limit",
        title: "状態が終わりなく増えるため、検査できません",
        detail: `値が増え続ける変数があり、到達できる状態が無限にあります。回数や値に上限を付けてください。\n\n${thrown}`,
        trace: [],
      };
    }
    return {
      ...base,
      status: thrown === undefined ? "error" : "thrown",
      title: thrown === undefined ? STATUS_TITLES.error : "プログラムが例外を投げる手順が見つかりました",
      detail: thrown === undefined ? result.failure?.message : thrown.replaceAll(/\\(["\\])/g, "$1"),
      trace: toSteps(result.failure?.trace),
    };
  }
  return {
    ...base,
    status: "violated",
    title: STATUS_TITLES[result.status],
    invariant: result.violation?.name,
    detail: result.violation?.message,
    trace: toSteps(result.violation?.trace),
  };
};

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  try {
    if (request.kind === "warmup") {
      await getEngine();
      return;
    }
    const outcome = await runCheck(request.id, request.source, request.fileName, request.limits);
    post({ kind: "outcome", id: request.id, outcome });
  } catch (error) {
    if (error instanceof LoadError) {
      engine = undefined;
      post({ kind: "unloaded", message: error.message });
      return;
    }
    if (request.kind === "check") {
      const title = error instanceof TlaError ? "検査中にエラーが起きました" : "検査器が失敗しました";
      post({ kind: "outcome", id: request.id, outcome: { status: "error", title, detail: getMessage(error), invariants: [], trace: [] } });
    }
  }
};
