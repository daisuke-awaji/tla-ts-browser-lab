import "./style.css";
import { createChecker } from "./checker/client";
import type { CheckLimits, CheckOutcome, OutcomeStatus, Phase } from "./checker/protocol";
import { buildHash, parseHash } from "./lib/share";
import { loadSaved, storeSaved } from "./lib/storage";
import { DEFAULT_PRESET_ID, findPreset, PRESETS, type Preset, type Variant } from "./presets";
import { renderCode, renderDiff } from "./ui/code-view";
import { byId, formatBytes, formatMs, h } from "./ui/dom";
import { createEditor } from "./ui/editor";
import { renderGraph } from "./ui/graph-view";
import { createStepStore } from "./ui/step-store";
import { renderTimeline } from "./ui/timeline";
import { renderTla } from "./ui/tla-view";

const LIMITS: CheckLimits = { graphStates: 300, storedValues: 5_000_000, heapObjects: 3_000_000 };
const TIMEOUT_MS = 60_000;
/** Below this width the page becomes a phone app: one view at a time and a dock at the bottom. */
const compactQuery = matchMedia("(max-width: 860px)");
const isCompact = () => compactQuery.matches;

const PHASE_TEXT: Record<Phase, string> = {
  loading: "検査エンジンを読み込んでいます",
  preparing: "実行環境を準備しています",
  compiling: "TypeScript を TLA+ に変換しています",
  checking: "到達できる状態をすべて探索しています",
  graphing: "状態グラフを作っています",
};

const SUMMARY_ICONS: Record<OutcomeStatus, string> = {
  passed: "✓",
  violated: "✕",
  thrown: "!",
  nothing: "i",
  limit: "…",
  stopped: "■",
  error: "!",
};

const STATUS_WORDS: Record<OutcomeStatus, string> = {
  passed: "違反なし",
  violated: "違反あり",
  thrown: "例外",
  nothing: "検査なし",
  limit: "上限",
  stopped: "中止",
  error: "エラー",
};

const elements = {
  body: document.body,
  engine: byId("engine"),
  presetButton: byId<HTMLButtonElement>("preset-button"),
  presetKicker: byId("preset-kicker"),
  presetTitle: byId("preset-title"),
  presetSheet: byId<HTMLDialogElement>("preset-sheet"),
  presetList: byId("preset-list"),
  helpButton: byId<HTMLButtonElement>("help-button"),
  helpSheet: byId<HTMLDialogElement>("help-sheet"),
  variantButtons: [...document.querySelectorAll<HTMLButtonElement>(".variant button")],
  lesson: byId("lesson"),
  lessonSummary: byId("lesson-summary"),
  lessonMore: byId<HTMLButtonElement>("lesson-more"),
  codeModeButtons: [...document.querySelectorAll<HTMLButtonElement>("[data-code-mode]")],
  fileName: byId("file-name"),
  edit: byId<HTMLButtonElement>("edit"),
  editDone: byId<HTMLButtonElement>("edit-done"),
  editRun: byId<HTMLButtonElement>("edit-run"),
  codeRead: byId("code-read"),
  codeDiff: byId("code-diff"),
  editor: byId("editor"),
  textarea: byId<HTMLTextAreaElement>("code"),
  keys: byId("editor").querySelector<HTMLElement>(".keys")!,
  run: byId<HTMLButtonElement>("run"),
  stop: byId<HTMLButtonElement>("stop"),
  reset: byId<HTMLButtonElement>("reset"),
  share: byId<HTMLButtonElement>("share"),
  viewButtons: [...document.querySelectorAll<HTMLButtonElement>(".dock [data-view]")],
  resultBadge: byId("result-badge"),
  toast: byId("toast"),
  summary: byId("summary"),
  stale: byId("stale"),
  staleRun: byId<HTMLButtonElement>("stale-run"),
  metrics: byId("metrics"),
  tabs: [...document.querySelectorAll<HTMLButtonElement>(".tabs button")],
  panels: { trace: byId("tab-trace"), graph: byId("tab-graph"), tla: byId("tab-tla") },
  results: byId("view-result"),
};

const saved = loadSaved();

const state = {
  preset: findPreset(DEFAULT_PRESET_ID) ?? PRESETS[0],
  variant: "bug" as Variant,
  /** Edited code by preset and variant; it is kept in localStorage too. */
  drafts: new Map(Object.entries(saved.drafts)),
  /** The code and subject of the last finished check. */
  checked: undefined as { source: string; subject: string } | undefined,
  /** The result of each unedited preset and variant, for the badges in the preset list. */
  statuses: new Map<string, OutcomeStatus>(),
  codeMode: "code" as "code" | "diff",
  isEditing: false,
  /** Lines to mark in the read-only code, after "コード全体で見る". */
  marked: undefined as { start: number; end: number } | undefined,
};

const subjectOf = (preset: Preset, variant: Variant) => `${preset.id}:${variant}`;
const isOriginal = () => editor.value === state.preset[state.variant].source;

const editor = createEditor(elements.textarea, byId("gutter"), () => void run());

// ---- toast ------------------------------------------------------------------------------------

let toastTimer: ReturnType<typeof setTimeout> | undefined;
const toast = (text: string) => {
  elements.toast.textContent = text;
  elements.toast.classList.add("shown");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => elements.toast.classList.remove("shown"), 2600);
};

// ---- engine status ----------------------------------------------------------------------------

const setEngine = (text: string, tone: "busy" | "ready" | "error") => {
  elements.engine.replaceChildren(h("span", { class: "engine-label" }, "検査エンジン："), h("span", { class: "engine-text" }, text));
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

// ---- views (phones show the code or the result, with the dock to switch) -----------------------

type View = "code" | "result";

const setView = (view: View) => {
  const isChanged = elements.body.dataset.view !== view;
  elements.body.dataset.view = view;
  for (const button of elements.viewButtons) button.setAttribute("aria-pressed", String(button.dataset.view === view));
  if (view === "code") renderCodeArea();
  if (isChanged && isCompact()) window.scrollTo({ top: 0 });
};
for (const button of elements.viewButtons) button.addEventListener("click", () => setView(button.dataset.view === "code" ? "code" : "result"));

// ---- sheets -----------------------------------------------------------------------------------

const openSheet = (sheet: HTMLDialogElement) => {
  if (!sheet.open) sheet.showModal();
};
for (const sheet of [elements.presetSheet, elements.helpSheet]) {
  // A tap on the dimmed backdrop closes the sheet.
  sheet.addEventListener("click", (event) => {
    if (event.target === sheet || (event.target as Element).closest("[data-close]")) sheet.close();
  });
}
elements.helpButton.addEventListener("click", () => openSheet(elements.helpSheet));
elements.presetButton.addEventListener("click", () => {
  renderPresetList();
  openSheet(elements.presetSheet);
  elements.presetList.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus();
});

const badge = (variant: Variant, status: OutcomeStatus | undefined) =>
  h(
    "span",
    { class: `badge ${status ?? "unknown"}` },
    variant === "bug" ? "バグあり" : "修正版",
    " ",
    status === undefined ? "未検査" : STATUS_WORDS[status],
  );

const renderPresetList = () => {
  elements.presetList.replaceChildren(
    ...PRESETS.map((preset, index) =>
      h(
        "li",
        {},
        h(
          "button",
          {
            type: "button",
            class: "preset-item",
            "data-preset": preset.id,
            "aria-current": String(preset.id === state.preset.id),
            onclick: () => {
              elements.presetSheet.close();
              showPreset(preset, "bug");
              void run();
            },
          },
          h("span", { class: "preset-index" }, String(index + 1)),
          h(
            "span",
            { class: "preset-body" },
            h("span", { class: "preset-name" }, preset.title),
            h("span", { class: "preset-summary" }, preset.summary),
            h(
              "span",
              { class: "preset-badges" },
              badge("bug", state.statuses.get(subjectOf(preset, "bug"))),
              badge("fix", state.statuses.get(subjectOf(preset, "fix"))),
            ),
          ),
        ),
      ),
    ),
  );
};

// ---- presets and code -------------------------------------------------------------------------

let isEditorFilled = false;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

const persist = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    storeSaved({ presetId: state.preset.id, variant: state.variant, drafts: Object.fromEntries(state.drafts) });
  }, 300);
};

const rememberDraft = () => {
  const key = subjectOf(state.preset, state.variant);
  if (isOriginal()) state.drafts.delete(key);
  else state.drafts.set(key, editor.value);
  persist();
};

const showPreset = (preset: Preset, variant: Variant, source?: string) => {
  if (isEditorFilled) rememberDraft();
  isEditorFilled = true;
  state.preset = preset;
  state.variant = variant;
  state.marked = undefined;
  const index = PRESETS.indexOf(preset);
  elements.presetKicker.textContent = `題材 ${index + 1}/${PRESETS.length}`;
  elements.presetTitle.textContent = preset.title;
  elements.presetButton.setAttribute("aria-label", `題材：${preset.title}。タップして題材を選ぶ`);
  for (const button of elements.variantButtons) button.setAttribute("aria-pressed", String(button.dataset.variant === variant));
  elements.lessonSummary.textContent = preset.summary;
  setLessonExpanded(false);
  editor.value = source ?? state.drafts.get(subjectOf(preset, variant)) ?? preset[variant].source;
  if (source !== undefined) rememberDraft();
  persist();
  onCodeChanged();
};

const setLessonExpanded = (isExpanded: boolean) => {
  elements.lesson.classList.toggle("expanded", isExpanded);
  elements.lessonMore.setAttribute("aria-expanded", String(isExpanded));
  elements.lessonMore.textContent = isExpanded ? "閉じる" : "続きを読む";
  requestAnimationFrame(() => {
    const summary = elements.lessonSummary;
    elements.lessonMore.hidden = !isExpanded && summary.scrollHeight <= summary.clientHeight + 1;
  });
};
elements.lessonMore.addEventListener("click", () => setLessonExpanded(!elements.lesson.classList.contains("expanded")));

for (const button of elements.variantButtons) {
  button.addEventListener("click", () => {
    showPreset(state.preset, button.dataset.variant === "fix" ? "fix" : "bug");
    void run();
  });
}

elements.reset.addEventListener("click", () => {
  if (isOriginal()) return toast("元のコードのままです");
  const previous = editor.value;
  editor.value = state.preset[state.variant].source;
  rememberDraft();
  onCodeChanged();
  // Undo by putting the edit back, in case the button was tapped by mistake.
  showUndo("元のコードに戻しました", () => {
    editor.value = previous;
    rememberDraft();
    onCodeChanged();
  });
});

const showUndo = (text: string, undo: () => void) => {
  elements.toast.replaceChildren(
    h("span", {}, text),
    h(
      "button",
      {
        type: "button",
        class: "toast-action",
        onclick: () => {
          undo();
          elements.toast.classList.remove("shown");
        },
      },
      "取り消す",
    ),
  );
  elements.toast.classList.add("shown");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => elements.toast.classList.remove("shown"), 5000);
};

elements.textarea.addEventListener("input", () => {
  rememberDraft();
  onCodeChanged();
});

const onCodeChanged = () => {
  const file = state.preset[state.variant].file;
  elements.fileName.textContent = isOriginal() ? file : `${file}（編集済み）`;
  elements.reset.disabled = isOriginal();
  markStale();
  if (!state.isEditing) renderCodeArea();
};

// ---- the code area: read (phones), edit, or the diff between the bug and the fix ---------------

const setCodeMode = (mode: "code" | "diff") => {
  state.codeMode = mode;
  for (const button of elements.codeModeButtons) button.setAttribute("aria-pressed", String(button.dataset.codeMode === mode));
  renderCodeArea();
};
for (const button of elements.codeModeButtons) button.addEventListener("click", () => setCodeMode(button.dataset.codeMode === "diff" ? "diff" : "code"));

const renderCodeArea = () => {
  const isDiff = state.codeMode === "diff";
  const isReading = !isDiff && isCompact() && !state.isEditing;
  elements.codeDiff.hidden = !isDiff;
  elements.codeRead.hidden = !isReading;
  elements.editor.hidden = isDiff || isReading;
  elements.edit.hidden = isDiff;
  if (isDiff) {
    const { bug, fix } = state.preset;
    const isBug = state.variant === "bug";
    elements.codeDiff.replaceChildren(
      renderDiff(isBug ? editor.value : bug.source, isBug ? fix.source : editor.value, {
        beforeLabel: isBug ? (isOriginal() ? bug.file : `${bug.file}（編集済み）`) : bug.file,
        afterLabel: isBug ? fix.file : isOriginal() ? fix.file : `${fix.file}（編集済み）`,
      }),
      h("p", { class: "muted small" }, "バグありから修正版で、どこを変えたかを示します。"),
    );
  } else if (isReading) {
    elements.codeRead.replaceChildren(renderCode(editor.value, { marked: state.marked, label: state.preset[state.variant].file }));
  }
};

const startEditing = (line?: number) => {
  setCodeMode("code");
  state.isEditing = true;
  elements.body.classList.add("editing");
  document.documentElement.classList.add("editing");
  renderCodeArea();
  updateVisualViewport();
  elements.textarea.focus({ preventScroll: true });
  if (line !== undefined) editor.goToLine(line);
};
const stopEditing = () => {
  if (!state.isEditing) return;
  state.isEditing = false;
  elements.body.classList.remove("editing");
  document.documentElement.classList.remove("editing");
  elements.textarea.blur();
  renderCodeArea();
};
elements.edit.addEventListener("click", () => {
  if (isCompact()) startEditing();
  else elements.textarea.focus();
});
elements.editDone.addEventListener("click", stopEditing);
elements.editRun.addEventListener("click", () => {
  stopEditing();
  void run();
});
// Tapping a line of the read-only code starts editing there.
elements.codeRead.addEventListener("click", (event) => {
  const row = (event.target as Element).closest<HTMLElement>("[data-line]");
  if (row === null || (getSelection()?.toString() ?? "") !== "") return;
  startEditing(Number(row.dataset.line));
});

// The editor on a phone fills the part of the screen above the keyboard.
const updateVisualViewport = () => {
  const viewport = window.visualViewport;
  const root = document.documentElement.style;
  root.setProperty("--vvh", `${viewport?.height ?? window.innerHeight}px`);
  root.setProperty("--vvtop", `${viewport?.offsetTop ?? 0}px`);
};
window.visualViewport?.addEventListener("resize", updateVisualViewport);
window.visualViewport?.addEventListener("scroll", updateVisualViewport);

// Symbol keys: keep the focus (and the keyboard) in the editor while tapping them.
elements.keys.addEventListener("mousedown", (event) => event.preventDefault());
elements.keys.addEventListener("click", (event) => {
  const key = (event.target as Element).closest<HTMLButtonElement>("button");
  if (key === null) return;
  const text = key.dataset.insert;
  if (text !== undefined) editor.insert(text, Number(key.dataset.caret ?? 0));
  else if (key.dataset.key === "indent") editor.indent();
  else if (key.dataset.key === "outdent") editor.outdent();
  else if (key.dataset.key === "undo") editor.undo();
  else if (key.dataset.key === "redo") editor.redo();
});

compactQuery.addEventListener("change", () => {
  if (!isCompact()) stopEditing();
  renderCodeArea();
});

const showCodeAt = (range: { start: number; end: number }) => {
  setCodeMode("code");
  state.marked = range;
  setView("code");
  if (isCompact()) {
    renderCodeArea();
    elements.codeRead.querySelector(`[data-line="${range.start}"]`)?.scrollIntoView({ block: "center" });
  } else {
    const lines = editor.value.split("\n");
    const offset = (line: number) => lines.slice(0, line - 1).reduce((sum, text) => sum + text.length + 1, 0);
    editor.goToLine(range.start);
    elements.textarea.focus({ preventScroll: true });
    elements.textarea.setSelectionRange(offset(range.start), offset(range.end + 1) - 1);
    elements.editor.scrollIntoView({ block: "nearest" });
  }
};

// ---- share ------------------------------------------------------------------------------------

elements.share.addEventListener("click", async () => {
  const hash = await buildHash({ presetId: state.preset.id, variant: state.variant, source: isOriginal() ? undefined : editor.value });
  history.replaceState(null, "", hash);
  const url = location.href;
  if (typeof navigator.share === "function" && isCompact()) {
    try {
      await navigator.share({ title: `TLA-ts ラボ：${state.preset.title}`, url });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast("URL をコピーしました");
  } catch {
    toast("アドレスバーの URL を共有してください");
  }
});

// ---- running a check --------------------------------------------------------------------------

let generation = 0;
let elapsedTimer: ReturnType<typeof setInterval> | undefined;
let startedAt = 0;
let lastPhase: { phase: Phase; loadedBytes?: number } = { phase: "compiling" };

const setRunning = (isRunning: boolean) => {
  elements.body.classList.toggle("running", isRunning);
  elements.run.disabled = isRunning;
  elements.stop.disabled = !isRunning;
  elements.editRun.disabled = isRunning;
  clearInterval(elapsedTimer);
  if (isRunning) elapsedTimer = setInterval(() => showRunning(lastPhase.phase, lastPhase.loadedBytes), 200);
};

const showRunning = (phase: Phase, loadedBytes?: number) => {
  if (!checker.isRunning && phase !== "compiling") return;
  lastPhase = { phase, loadedBytes };
  const seconds = ((performance.now() - startedAt) / 1000).toFixed(1);
  const bytes = phase === "loading" && loadedBytes ? `（${formatBytes(loadedBytes)}・初回だけ約 9 MB）` : "";
  elements.summary.className = "summary running";
  elements.summary.replaceChildren(
    h("p", { class: "summary-title" }, h("span", { class: "spinner", "aria-hidden": "true" }), `${PHASE_TEXT[phase]}${bytes}`),
    h("p", { class: "muted" }, `${seconds} 秒経過`),
  );
  elements.resultBadge.className = "result-badge running";
};

/** Runs the check of the code in the editor; a newer run replaces one that is still going. */
const run = async () => {
  const id = ++generation;
  const source = editor.value;
  const subject = subjectOf(state.preset, state.variant);
  const wasOriginal = isOriginal();
  rememberDraft();
  startedAt = performance.now();
  lastPhase = { phase: "compiling" };
  setRunning(true);
  showRunning("compiling");
  delete elements.summary.dataset.status;
  if (isCompact()) setView("result");
  const outcome = await checker.run({ source, fileName: state.preset[state.variant].file, limits: LIMITS, timeoutMs: TIMEOUT_MS });
  if (id !== generation) return;
  setRunning(false);
  state.checked = { source, subject };
  if (wasOriginal && outcome.status !== "stopped") state.statuses.set(subject, outcome.status);
  showOutcome(outcome, source, performance.now() - startedAt, wasOriginal);
  markStale();
};

elements.run.addEventListener("click", () => void run());
elements.staleRun.addEventListener("click", () => void run());
elements.stop.addEventListener("click", () => checker.stop());
document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && event.target !== elements.textarea) {
    event.preventDefault();
    void run();
  }
});

const markStale = () => {
  const isStale = state.checked !== undefined && state.checked.source !== editor.value;
  elements.results.classList.toggle("stale", isStale);
  elements.stale.hidden = !isStale;
  elements.resultBadge.classList.toggle("stale", isStale);
};

// ---- results ----------------------------------------------------------------------------------

const goToFix = () => {
  showPreset(state.preset, "fix");
  void run();
};
const goToNextPreset = () => {
  const next = PRESETS[(PRESETS.indexOf(state.preset) + 1) % PRESETS.length];
  showPreset(next, "bug");
  void run();
};
const showDiff = () => {
  setCodeMode("diff");
  setView("code");
  if (!isCompact()) elements.codeDiff.scrollIntoView({ block: "nearest" });
};

const showOutcome = (outcome: CheckOutcome, source: string, totalMs: number, wasOriginal: boolean) => {
  elements.summary.className = `summary ${outcome.status}`;
  elements.summary.dataset.status = outcome.status;
  elements.summary.dataset.subject = state.checked?.subject ?? "";
  const steps = outcome.trace.length - 1;
  const point = wasOriginal ? state.preset[state.variant].point : undefined;
  const actions: HTMLElement[] = [];
  if ((outcome.status === "violated" || outcome.status === "thrown") && state.variant === "bug" && wasOriginal) {
    actions.push(h("button", { type: "button", class: "chip-button primary", "data-action": "fix", onclick: goToFix }, "修正版で確かめる →"));
  }
  if (outcome.status === "passed" && state.variant === "fix" && wasOriginal) {
    actions.push(
      h("button", { type: "button", class: "chip-button", "data-action": "diff", onclick: showDiff }, "修正の差分を見る"),
      h("button", { type: "button", class: "chip-button primary", "data-action": "next", onclick: goToNextPreset }, "次の題材へ →"),
    );
  }
  if (outcome.status === "error" || outcome.status === "nothing") {
    actions.push(h("button", { type: "button", class: "chip-button", onclick: () => setView("code") }, "コードを見る"));
  }
  const lines: (Node | false | undefined)[] = [
    h(
      "p",
      { class: "summary-title" },
      h("span", { class: `icon ${outcome.status}`, "aria-hidden": "true" }, SUMMARY_ICONS[outcome.status]),
      h("span", {}, outcome.title),
    ),
    outcome.invariant !== undefined &&
      h(
        "p",
        { class: "summary-line" },
        "破れた不変条件 ",
        h("code", {}, outcome.invariant),
        steps > 0 && h("span", { class: "nowrap" }, ` · 初期状態から ${steps} 手`),
      ),
    outcome.status === "passed" &&
      h("p", { class: "summary-line" }, "確かめた不変条件 ", ...outcome.invariants.flatMap((name, index) => [index > 0 ? " " : "", h("code", {}, name)])),
    outcome.detail !== undefined && outcome.detail !== "" && h("pre", { class: "detail" }, outcome.detail),
    point !== undefined && h("p", { class: "summary-point" }, point),
    actions.length > 0 && h("div", { class: "summary-actions" }, ...actions),
  ];
  elements.summary.replaceChildren(...lines.filter((line): line is Node => line instanceof Node));

  // Phones show the first three; the rest are for people who want the details.
  const metrics: [string, string, boolean][] = [
    ["状態の数", outcome.distinctStates?.toLocaleString("ja-JP") ?? "—", false],
    ["探索の深さ", outcome.depth?.toLocaleString("ja-JP") ?? "—", false],
    ["合計時間", formatMs(totalMs), false],
    ["生成した状態", outcome.generatedStates?.toLocaleString("ja-JP") ?? "—", true],
    ["変換", formatMs(outcome.compileMs), true],
    ["検査", formatMs(outcome.checkMs), true],
  ];
  elements.metrics.replaceChildren(
    ...metrics.map(([name, value, isSecondary]) => h("div", { class: `metric${isSecondary ? " secondary" : ""}` }, h("dt", {}, name), h("dd", {}, value))),
  );

  const store = outcome.trace.length > 0 ? createStepStore(outcome.trace.length, 0) : undefined;
  elements.panels.trace.replaceChildren(renderTimeline(outcome, store, { source, onShowCode: showCodeAt }));
  elements.panels.graph.replaceChildren(renderGraph(outcome, store));
  elements.panels.tla.replaceChildren(renderTla(outcome, source));
  if (outcome.trace.length > 0) selectTab("trace");

  elements.resultBadge.className = `result-badge ${outcome.status}`;
  elements.resultBadge.textContent = SUMMARY_ICONS[outcome.status];
};

const selectTab = (name: string, shouldFocus = false) => {
  for (const tab of elements.tabs) {
    const isSelected = tab.dataset.tab === name;
    tab.setAttribute("aria-selected", String(isSelected));
    tab.tabIndex = isSelected ? 0 : -1;
    if (isSelected && shouldFocus) tab.focus();
  }
  for (const [key, panel] of Object.entries(elements.panels)) panel.hidden = key !== name;
};
elements.tabs.forEach((tab, index) => {
  tab.addEventListener("click", () => selectTab(tab.dataset.tab ?? "trace"));
  tab.addEventListener("keydown", (event) => {
    const offset = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (offset === 0) return;
    event.preventDefault();
    const next = elements.tabs[(index + offset + elements.tabs.length) % elements.tabs.length];
    selectTab(next.dataset.tab ?? "trace", true);
  });
});

// ---- start ------------------------------------------------------------------------------------

const start = async () => {
  let shared: Awaited<ReturnType<typeof parseHash>> = {};
  try {
    shared = await parseHash(location.hash);
  } catch {
    toast("共有 URL のコードを読めませんでした");
  }
  const preset = findPreset(shared.presetId) ?? findPreset(saved.presetId) ?? state.preset;
  const variant = shared.presetId !== undefined ? (shared.variant ?? "bug") : (saved.variant ?? "bug");
  showPreset(preset, variant, shared.source);
  if (shared.source !== undefined) toast("共有されたコードを開きました");
  setView("result");
  checker.warmup();
  await run();
};

void start();
