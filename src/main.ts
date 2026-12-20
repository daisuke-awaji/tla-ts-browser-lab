import "./style.css";
import { createChecker } from "./checker/client";
import type { CheckLimits, CheckOutcome, Phase } from "./checker/protocol";
import { buildHash, parseHash } from "./lib/share";
import { DEFAULT_PRESET_ID, findPreset, PRESETS, type Preset, type Variant } from "./presets";
import { byId, formatBytes, formatMs, h } from "./ui/dom";
import { createEditor } from "./ui/editor";
import { renderGraph } from "./ui/graph-view";
import { renderTla } from "./ui/tla-view";
import { renderTimeline } from "./ui/timeline";

const LIMITS: CheckLimits = { graphStates: 300, storedValues: 5_000_000, heapObjects: 3_000_000 };
const TIMEOUT_MS = 60_000;

const PHASE_TEXT: Record<Phase, string> = {
  loading: "検査エンジンの実行環境を読み込んでいます",
  preparing: "実行環境を準備しています",
  compiling: "TypeScript を TLA+ に変換しています",
  checking: "到達できる状態をすべて探索しています",
  graphing: "状態グラフを作っています",
};

const elements = {
  engine: byId("engine"),
  preset: byId<HTMLSelectElement>("preset"),
  variantButtons: [...document.querySelectorAll<HTMLButtonElement>(".variant button")],
  lessonTitle: byId("lesson-title"),
  lessonSummary: byId("lesson-summary"),
  lessonPoint: byId("lesson-point"),
  run: byId<HTMLButtonElement>("run"),
  stop: byId<HTMLButtonElement>("stop"),
  reset: byId<HTMLButtonElement>("reset"),
  share: byId<HTMLButtonElement>("share"),
  toast: byId("toast"),
  summary: byId("summary"),
  metrics: byId("metrics"),
  tabs: [...document.querySelectorAll<HTMLButtonElement>(".tabs button")],
  panels: { trace: byId("tab-trace"), graph: byId("tab-graph"), tla: byId("tab-tla") },
  results: document.querySelector<HTMLElement>(".pane.right")!,
};

const state = {
  preset: findPreset(DEFAULT_PRESET_ID) ?? PRESETS[0],
  variant: "bug" as Variant,
  /** The edited code of each preset and variant, kept while the page is open. */
  drafts: new Map<string, string>(),
  checkedSource: undefined as string | undefined,
};

const draftKey = (preset: Preset, variant: Variant) => `${preset.id}:${variant}`;

const editor = createEditor(byId<HTMLTextAreaElement>("code"), byId("gutter"), () => void run());

// ---- engine status ----------------------------------------------------------------------------

const setEngine = (text: string, tone: "busy" | "ready" | "error") => {
  elements.engine.textContent = `検査エンジン：${text}`;
  elements.engine.dataset.tone = tone;
};

const checker = createChecker({
  onPhase: (phase, loadedBytes) => {
    if (phase === "loading") setEngine(`読み込み中 ${formatBytes(loadedBytes ?? 0)}`, "busy");
    else if (phase === "preparing") setEngine("準備中", "busy");
    if (checker.isRunning) showRunning(phase, loadedBytes);
  },
  onReady: (hostMs) => setEngine(`準備完了（${formatMs(hostMs)}）`, "ready"),
  onUnloaded: (message) => setEngine(message, "error"),
});

// ---- presets and editor -----------------------------------------------------------------------

for (const preset of PRESETS) elements.preset.append(h("option", { value: preset.id }, preset.title));

let isEditorFilled = false;

const showPreset = (preset: Preset, variant: Variant, source?: string) => {
  if (isEditorFilled) {
    const key = draftKey(state.preset, state.variant);
    if (editor.value === state.preset[state.variant].source) state.drafts.delete(key);
    else state.drafts.set(key, editor.value);
  }
  isEditorFilled = true;
  state.preset = preset;
  state.variant = variant;
  elements.preset.value = preset.id;
  for (const button of elements.variantButtons) button.setAttribute("aria-pressed", String(button.dataset.variant === variant));
  elements.lessonTitle.textContent = `${preset.title} — ${variant === "bug" ? "バグあり" : "修正版"}`;
  elements.lessonSummary.textContent = preset.summary;
  elements.lessonPoint.textContent = preset[variant].point;
  editor.value = source ?? state.drafts.get(draftKey(preset, variant)) ?? preset[variant].source;
  markStale();
};

elements.preset.addEventListener("change", () => {
  const preset = findPreset(elements.preset.value);
  if (preset !== undefined) showPreset(preset, "bug");
});
for (const button of elements.variantButtons) {
  button.addEventListener("click", () => showPreset(state.preset, button.dataset.variant === "fix" ? "fix" : "bug"));
}
elements.reset.addEventListener("click", () => {
  editor.value = state.preset[state.variant].source;
  state.drafts.delete(draftKey(state.preset, state.variant));
  markStale();
});
byId("code").addEventListener("input", () => markStale());

const markStale = () => {
  const isStale = state.checkedSource !== undefined && state.checkedSource !== editor.value;
  elements.results.classList.toggle("stale", isStale);
};

// ---- share ------------------------------------------------------------------------------------

let toastTimer: ReturnType<typeof setTimeout> | undefined;
const toast = (text: string) => {
  elements.toast.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (elements.toast.textContent = ""), 3000);
};

elements.share.addEventListener("click", async () => {
  const isOriginal = editor.value === state.preset[state.variant].source;
  const hash = await buildHash({
    presetId: state.preset.id,
    variant: state.variant,
    source: isOriginal ? undefined : editor.value,
  });
  history.replaceState(null, "", hash);
  try {
    await navigator.clipboard.writeText(location.href);
    toast("URL をコピーしました");
  } catch {
    toast("アドレスバーの URL を共有してください");
  }
});

// ---- running a check --------------------------------------------------------------------------

let elapsedTimer: ReturnType<typeof setInterval> | undefined;
let startedAt = 0;
let lastPhase: { phase: Phase; loadedBytes?: number } = { phase: "compiling" };

const showRunning = (phase: Phase, loadedBytes?: number) => {
  lastPhase = { phase, loadedBytes };
  const seconds = ((performance.now() - startedAt) / 1000).toFixed(1);
  const bytes = phase === "loading" && loadedBytes ? `（${formatBytes(loadedBytes)}、初回のみ）` : "";
  elements.summary.className = "summary running";
  elements.summary.replaceChildren(
    h("p", { class: "summary-title" }, h("span", { class: "spinner", "aria-hidden": "true" }), `${PHASE_TEXT[phase]}${bytes}`),
    h("p", { class: "muted" }, `${seconds} 秒経過`),
  );
};

const run = async () => {
  if (checker.isRunning) return;
  const source = editor.value;
  elements.run.disabled = true;
  elements.stop.disabled = false;
  startedAt = performance.now();
  showRunning("compiling");
  elapsedTimer = setInterval(() => showRunning(lastPhase.phase, lastPhase.loadedBytes), 200);
  const outcome = await checker.run({ source, fileName: state.preset[state.variant].file, limits: LIMITS, timeoutMs: TIMEOUT_MS });
  clearInterval(elapsedTimer);
  elements.run.disabled = false;
  elements.stop.disabled = true;
  state.checkedSource = source;
  showOutcome(outcome, source, performance.now() - startedAt);
  markStale();
};

elements.run.addEventListener("click", () => void run());
elements.stop.addEventListener("click", () => checker.stop());

// ---- results ----------------------------------------------------------------------------------

const SUMMARY_ICONS: Record<CheckOutcome["status"], string> = {
  passed: "✅",
  violated: "❌",
  thrown: "💥",
  nothing: "ℹ️",
  limit: "⏱️",
  stopped: "⏹️",
  error: "⚠️",
};

const showOutcome = (outcome: CheckOutcome, source: string, totalMs: number) => {
  elements.summary.className = `summary ${outcome.status}`;
  elements.summary.dataset.status = outcome.status;
  const steps = outcome.trace.length - 1;
  const lines = [
    h("p", { class: "summary-title" }, h("span", { class: "icon", "aria-hidden": "true" }, SUMMARY_ICONS[outcome.status]), outcome.title),
    outcome.invariant !== undefined &&
      h("p", {}, "破れた不変条件：", h("code", {}, outcome.invariant), steps > 0 ? `（初期状態から ${steps} 手）` : ""),
    outcome.status === "passed" &&
      h("p", {}, "確かめた不変条件：", ...outcome.invariants.flatMap((name, index) => [index > 0 ? "、" : "", h("code", {}, name)])),
    outcome.detail !== undefined && outcome.detail !== "" && h("pre", { class: "detail" }, outcome.detail),
  ];
  elements.summary.replaceChildren(...lines.filter((line) => line !== false));
  const metrics: [string, string][] = [
    ["状態の数", outcome.distinctStates?.toLocaleString("ja-JP") ?? "—"],
    ["生成した状態", outcome.generatedStates?.toLocaleString("ja-JP") ?? "—"],
    ["探索の深さ", outcome.depth?.toLocaleString("ja-JP") ?? "—"],
    ["変換", formatMs(outcome.compileMs)],
    ["検査", formatMs(outcome.checkMs)],
    ["合計", formatMs(totalMs)],
  ];
  elements.metrics.replaceChildren(...metrics.flatMap(([name, value]) => [h("dt", {}, name), h("dd", {}, value)]));
  elements.panels.trace.replaceChildren(renderTimeline(outcome));
  elements.panels.graph.replaceChildren(renderGraph(outcome));
  elements.panels.tla.replaceChildren(renderTla(outcome, source));
  if (outcome.trace.length > 0) selectTab("trace");
};

const selectTab = (name: string) => {
  for (const tab of elements.tabs) tab.setAttribute("aria-selected", String(tab.dataset.tab === name));
  for (const [key, panel] of Object.entries(elements.panels)) panel.hidden = key !== name;
};
for (const tab of elements.tabs) tab.addEventListener("click", () => selectTab(tab.dataset.tab ?? "trace"));

// ---- start ------------------------------------------------------------------------------------

const start = async () => {
  let shared: Awaited<ReturnType<typeof parseHash>> = {};
  try {
    shared = await parseHash(location.hash);
  } catch {
    toast("共有 URL のコードを読めませんでした");
  }
  const preset = findPreset(shared.presetId) ?? state.preset;
  showPreset(preset, shared.variant ?? "bug", shared.source);
  if (shared.source !== undefined) toast("共有されたコードを開きました");
  checker.warmup();
  await run();
};

void start();
