// The TLA+ that TLA-ts generated, with a jump list from each exported TypeScript name to its definition.
import type { CheckOutcome } from "../checker/protocol";
import { h } from "./dom";

const RUNTIME_CONSTANT = /^CONSTANTS? .*<-/;

/** The names a program exports, read from `export const name` and `export function name`. */
export const getExportedNames = (source: string) =>
  [...source.matchAll(/export\s+(?:const|let|function)\s+([A-Za-z_$][\w$]*)/g)].map((match) => match[1]);

const download = (fileName: string, text: string) => {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const link = h("a", { href: url, download: fileName });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const numbered = (text: string, id: string) =>
  h(
    "pre",
    { class: "code numbered", id },
    ...text.split("\n").map((line, index) => h("span", { class: "line", "data-line": index + 1 }, `${line}\n`)),
  );

export const renderTla = (outcome: CheckOutcome, source: string) => {
  const tla = outcome.tla;
  if (tla === undefined) return h("div", { class: "empty" }, h("p", {}, "変換結果はありません。"));
  const configLines = tla.config.split("\n");
  const shownConfig = configLines.filter((line) => !RUNTIME_CONSTANT.test(line.trim()));
  const hidden = configLines.length - shownConfig.length;
  const program = tla.programCode ?? "";
  const programLines = program.split("\n");
  const programView = numbered(program, "program-code");

  const jumps = getExportedNames(source).flatMap((name) => {
    const line = programLines.findIndex((text) => new RegExp(`^${name.replace("$", "\\$")}(\\(.*\\))? ==`).test(text));
    if (line === -1) return [];
    const isInvariant = outcome.invariants.includes(name);
    return [
      h(
        "button",
        {
          class: `jump${isInvariant ? " invariant" : ""}`,
          type: "button",
          onclick: () => {
            const target = programView.querySelector<HTMLElement>(`[data-line="${line + 1}"]`);
            programView.querySelectorAll(".line.hit").forEach((element) => element.classList.remove("hit"));
            target?.classList.add("hit");
            target?.scrollIntoView({ block: "center", behavior: "smooth" });
          },
        },
        h("code", {}, name),
        h("span", { class: "muted" }, isInvariant ? ` 不変条件 · ${line + 1} 行目` : ` 遷移 · ${line + 1} 行目`),
      ),
    ];
  });

  return h(
    "div",
    { class: "tla-view" },
    h(
      "p",
      { class: "muted small" },
      "TLA-ts は TypeScript を、JavaScript の意味論を TLA+ で書いた実行環境（JS.tla）の上で動く TLA+ モジュールに変換します。人が読むための仕様ではなく、機械が生成したコードです。",
    ),
    h("h3", {}, "TLC の設定（.cfg）"),
    h("pre", { class: "code" }, shownConfig.join("\n").trim()),
    hidden > 0 && h("p", { class: "muted small" }, `実行環境の定数の割り当て ${hidden} 行は省略しています。`),
    h(
      "div",
      { class: "tla-head" },
      h("h3", {}, `ProgramCode モジュール（${programLines.length.toLocaleString("ja-JP")} 行）`),
      h("button", { type: "button", class: "small-button", onclick: () => download("ProgramCode.tla", program) }, "ダウンロード"),
    ),
    jumps.length > 0 && h("div", { class: "jumps" }, h("span", { class: "muted small" }, "export した名前の定義へ移動："), ...jumps),
    programView,
  );
};
