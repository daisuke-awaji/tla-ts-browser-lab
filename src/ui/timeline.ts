// The counterexample, one step at a time: the call, what it changed (before → after), and the code it ran.
// Swipe, the arrow buttons or ←/→ move between steps; the list below jumps to any step.
import type { CheckOutcome } from "../checker/protocol";
import { findFunctionRange, getCallName } from "../lib/functions";
import { buildTimeline, type TimelineStep } from "../lib/trace";
import { renderCode } from "./code-view";
import { h } from "./dom";
import type { StepStore } from "./step-store";

const PLAY_INTERVAL_MS = 1400;

export interface TimelineOptions {
  source: string;
  /** Opens the code view at a line range. */
  onShowCode: (range: { start: number; end: number }) => void;
}

const failureText = (outcome: CheckOutcome) =>
  outcome.status === "thrown"
    ? `ここで例外：${outcome.detail ?? ""}`
    : outcome.invariant !== undefined
      ? `ここで不変条件 ${outcome.invariant} が false になります`
      : outcome.title;

const renderEmpty = (outcome: CheckOutcome) => {
  if (outcome.status === "passed") {
    return h(
      "div",
      { class: "empty passed" },
      h("p", {}, `到達できる ${outcome.distinctStates?.toLocaleString("ja-JP") ?? "?"} 個の状態すべてで、次の不変条件が成り立ちました。`),
      h("ul", { class: "invariant-list" }, ...outcome.invariants.map((name) => h("li", {}, h("code", {}, name)))),
      h("p", { class: "muted" }, "「状態グラフ」で、探索した状態と遷移をすべて見られます。"),
    );
  }
  return h("div", { class: "empty" }, h("p", {}, "表示する手順はありません。"));
};

const callLabel = (step: TimelineStep) => (step.isInitial ? "初期状態" : step.call.includes("(") ? step.call : `${step.call}()`);

export const renderTimeline = (outcome: CheckOutcome, store: StepStore | undefined, options: TimelineOptions) => {
  if (outcome.trace.length === 0 || store === undefined) return renderEmpty(outcome);
  const steps = buildTimeline(outcome.trace);
  const last = steps.length - 1;

  const counter = h("span", { class: "player-count", "aria-live": "polite" });
  const dots = h(
    "div",
    { class: "dots", role: "group", "aria-label": "手順を選ぶ" },
    ...steps.map((step) =>
      h("button", {
        type: "button",
        class: `dot${step.index === last ? " failing" : ""}`,
        "aria-label": `手順 ${step.index}：${callLabel(step)}`,
        onclick: () => store.set(step.index),
      }),
    ),
  );
  const play = h("button", { type: "button", class: "chip-button play", "aria-pressed": "false" }, "▶ 再生");
  const card = h("article", { class: "step-card", tabindex: 0, "aria-roledescription": "手順", "aria-label": "手順の詳細" });
  const prev = h("button", { type: "button", class: "nav-button prev", "aria-label": "前の手順" }, "‹ 前へ");
  const next = h("button", { type: "button", class: "nav-button next", "aria-label": "次の手順" }, "次へ ›");
  prev.addEventListener("click", () => store.set(store.get() - 1));
  next.addEventListener("click", () => store.set(store.get() + 1));

  const list = h(
    "ol",
    { class: "timeline", "aria-label": "すべての手順" },
    ...steps.map((step) => {
      const changed = step.variables.filter((variable) => variable.isChanged).map((variable) => `${variable.name} = ${variable.value}`);
      return h(
        "li",
        { class: `step${step.index === last ? " failing" : ""}${step.isInitial ? " initial" : ""}`, "data-step": step.index },
        h(
          "button",
          { type: "button", class: "step-row", onclick: () => store.set(step.index) },
          h("span", { class: "step-number" }, String(step.index)),
          h("code", { class: "step-call" }, callLabel(step)),
          h("span", { class: "step-changes" }, step.isInitial ? `${step.variables.length} 個の変数` : changed.length > 0 ? changed.join("、") : "変化なし"),
        ),
      );
    }),
  );

  const renderCard = (index: number) => {
    const step = steps[index];
    const previous = index > 0 ? new Map(steps[index - 1].variables.map((variable) => [variable.name, variable.value])) : undefined;
    const name = step.isInitial ? undefined : getCallName(step.call);
    const range = name === undefined ? undefined : findFunctionRange(options.source, name);
    const changedCount = step.variables.filter((variable) => variable.isChanged).length;
    card.classList.toggle("failing", index === last);
    const parts: (Node | false | undefined)[] = [
      h(
        "header",
        { class: "step-card-head" },
        h("span", { class: "step-number big" }, String(index)),
        h(
          "div",
          { class: "step-title" },
          h("span", { class: "step-kicker" }, step.isInitial ? "スタート" : `${index} 手目に呼ばれた関数`),
          h("code", { class: "step-call big" }, callLabel(step)),
        ),
      ),
      index === last && h("p", { class: "step-failure", role: "alert" }, failureText(outcome)),
      h(
        "table",
        { class: "vars" },
        h("caption", { class: "sr-only" }, "変数の値"),
        h(
          "tbody",
          {},
          ...step.variables.map((variable) =>
            h(
              "tr",
              { class: variable.isChanged ? "changed" : "" },
              h("th", { scope: "row" }, variable.name),
              h(
                "td",
                {},
                variable.isChanged && previous !== undefined
                  ? h(
                      "span",
                      { class: "change" },
                      h("del", { "aria-label": `前の値 ${previous.get(variable.name) ?? ""}` }, previous.get(variable.name) ?? ""),
                      h("span", { class: "arrow", "aria-hidden": "true" }, "→"),
                      h("ins", {}, variable.value),
                    )
                  : h("span", { class: "value" }, variable.value),
              ),
            ),
          ),
        ),
      ),
      !step.isInitial && h("p", { class: "muted small" }, changedCount > 0 ? `${changedCount} 個の変数が変わりました。` : "変数は変わりませんでした。"),
      range !== undefined &&
        h(
          "details",
          { class: "snippet", open: true },
          h("summary", {}, `${name} のコード`, h("span", { class: "muted" }, ` ${range.start}〜${range.end} 行目`)),
          renderCode(options.source, { range, label: `${name} のコード` }),
          h("button", { type: "button", class: "link-button", onclick: () => options.onShowCode(range) }, "コード全体で見る →"),
        ),
    ];
    card.replaceChildren(...parts.filter((part): part is Node => part instanceof Node));
    counter.replaceChildren("手順 ", h("strong", {}, String(index)), ` / ${last}`);
    dots.querySelectorAll(".dot").forEach((dot, dotIndex) => {
      dot.classList.toggle("done", dotIndex < index);
      dot.classList.toggle("current", dotIndex === index);
      dot.setAttribute("aria-current", String(dotIndex === index));
    });
    list.querySelectorAll(".step").forEach((item, itemIndex) => {
      item.classList.toggle("current", itemIndex === index);
      item.querySelector("button")?.setAttribute("aria-current", String(itemIndex === index));
    });
    prev.disabled = index === 0;
    next.disabled = index === last;
  };

  // Swipe left or right on the card to move a step; vertical scrolling stays with the page.
  let swipe: { x: number; y: number; id: number } | undefined;
  card.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse") return;
    swipe = { x: event.clientX, y: event.clientY, id: event.pointerId };
  });
  card.addEventListener("pointerup", (event) => {
    if (swipe === undefined || swipe.id !== event.pointerId) return;
    const dx = event.clientX - swipe.x;
    const dy = event.clientY - swipe.y;
    swipe = undefined;
    if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    stopPlaying();
    store.set(store.get() + (dx < 0 ? 1 : -1));
  });
  card.addEventListener("pointercancel", () => (swipe = undefined));

  const player = h(
    "div",
    { class: "player", tabindex: -1 },
    h("div", { class: "player-head" }, counter, dots, play),
    card,
    h("div", { class: "player-nav" }, prev, next),
  );
  player.addEventListener("keydown", (event) => {
    if (event.target instanceof HTMLButtonElement && event.target.closest(".timeline")) return;
    if (event.key === "ArrowRight") store.set(store.get() + 1);
    else if (event.key === "ArrowLeft") store.set(store.get() - 1);
    else return;
    event.preventDefault();
  });

  let timer: ReturnType<typeof setInterval> | undefined;
  const stopPlaying = () => {
    clearInterval(timer);
    timer = undefined;
    play.textContent = "▶ 再生";
    play.setAttribute("aria-pressed", "false");
  };
  play.addEventListener("click", () => {
    if (timer !== undefined) return stopPlaying();
    if (store.get() === last) store.set(0);
    play.textContent = "❚❚ 停止";
    play.setAttribute("aria-pressed", "true");
    timer = setInterval(() => {
      if (!player.isConnected || store.get() >= last) return stopPlaying();
      store.set(store.get() + 1);
    }, PLAY_INTERVAL_MS);
  });
  prev.addEventListener("click", stopPlaying);
  next.addEventListener("click", stopPlaying);

  store.subscribe(renderCard);
  renderCard(store.get());
  return h("div", { class: "trace-view" }, player, h("h3", { class: "section-title" }, "すべての手順"), list);
};
