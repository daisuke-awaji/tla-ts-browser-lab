// The counterexample as a list of steps, each with the variables after it.
import type { CheckOutcome } from "../checker/protocol";
import { buildTimeline } from "../lib/trace";
import { h } from "./dom";

export const renderTimeline = (outcome: CheckOutcome) => {
  if (outcome.trace.length === 0) {
    if (outcome.status === "passed") {
      return h(
        "div",
        { class: "empty passed" },
        h("p", {}, `到達できる ${outcome.distinctStates?.toLocaleString("ja-JP") ?? "?"} 個の状態すべてで、次の不変条件が成り立ちました。`),
        h("ul", { class: "invariant-list" }, ...outcome.invariants.map((name) => h("li", {}, h("code", {}, name)))),
        h("p", { class: "muted" }, "「状態グラフ」タブで、探索した状態と遷移をすべて見られます。"),
      );
    }
    return h("div", { class: "empty" }, h("p", {}, "表示する手順はありません。"));
  }
  const steps = buildTimeline(outcome.trace);
  const last = steps.length - 1;
  const failure =
    outcome.status === "thrown"
      ? `ここで例外：${outcome.detail ?? ""}`
      : outcome.invariant !== undefined
        ? `ここで不変条件 ${outcome.invariant} が false になる`
        : outcome.title;
  return h(
    "ol",
    { class: "timeline", "aria-label": "反例の手順" },
    ...steps.map((step) =>
      h(
        "li",
        { class: `step${step.index === last ? " failing" : ""}${step.isInitial ? " initial" : ""}`, "data-step": step.index },
        h(
          "div",
          { class: "step-head" },
          h("span", { class: "step-number" }, String(step.index)),
          h("code", { class: "step-call" }, step.call),
          step.index === last && h("span", { class: "step-failure" }, failure),
        ),
        h(
          "dl",
          { class: "variables" },
          ...step.variables.flatMap((variable) => [
            h("dt", { class: variable.isChanged ? "changed" : "" }, variable.name),
            h("dd", { class: variable.isChanged ? "changed" : "", title: variable.isChanged ? "前の手順から変わった値" : "" }, variable.value),
          ]),
        ),
      ),
    ),
  );
};
