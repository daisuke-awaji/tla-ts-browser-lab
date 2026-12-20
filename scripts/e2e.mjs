// Opens the built app in headless Chromium and checks every preset through the UI,
// then round-trips an edited program through a share URL.
//   npm run build && npm run e2e                 → tests dist/ with `vite preview`
//   E2E_URL=https://.../ npm run e2e             → tests a deployed site
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { preview } from "vite";

const presets = JSON.parse(readFileSync("programs/presets.json", "utf8"));
const OUT = ".e2e";
mkdirSync(OUT, { recursive: true });

// Any installed Playwright headless shell, for machines whose browser build differs from playwright-core's.
const findPlaywrightShells = () => {
  const root = "/opt/ms-playwright";
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter((name) => name.startsWith("chromium_headless_shell-"))
    .flatMap((name) =>
      readdirSync(`${root}/${name}`)
        .filter((dir) => dir.startsWith("chrome-headless-shell-"))
        .map((dir) => `${root}/${name}/${dir}/chrome-headless-shell`),
    );
};

const findChrome = () =>
  [
    process.env.CHROME_PATH,
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    ...findPlaywrightShells(),
  ].find((path) => path !== undefined && existsSync(path));

let server;
let url = process.env.E2E_URL;
if (url === undefined) {
  server = await preview({ preview: { host: "127.0.0.1", port: 4174, strictPort: true }, logLevel: "warn" });
  url = server.resolvedUrls.local[0];
}

const executablePath = findChrome();
const browser = await chromium.launch(executablePath === undefined ? {} : { executablePath });
const failures = [];
const expect = (condition, message) => {
  if (!condition) failures.push(message);
  console.log(`${condition ? "ok  " : "FAIL"} ${message}`);
};

const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const consoleErrors = [];
page.on("pageerror", (error) => consoleErrors.push(error.message));
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text());
});

const waitForResult = async (target = page, subject) => {
  await target
    .waitForFunction(
      (subject) => {
        const summary = document.getElementById("summary");
        return (
          summary !== null &&
          summary.dataset.status !== undefined &&
          !document.body.classList.contains("running") &&
          (subject === undefined || summary.dataset.subject === subject)
        );
      },
      subject,
      { timeout: 120_000 },
    )
    .catch(async (error) => {
      const engine = await target.textContent("#engine").catch(() => "?");
      const summary = await target.textContent("#summary").catch(() => "?");
      await target.screenshot({ path: `${OUT}/timeout.png`, fullPage: true }).catch(() => {});
      throw new Error(`no result: engine="${engine}" summary="${summary}" errors=${consoleErrors.join(" | ")}`, { cause: error });
    });
  return target.evaluate(() => ({
    status: document.getElementById("summary").dataset.status,
    subject: document.getElementById("summary").dataset.subject,
    text: document.getElementById("summary").textContent,
    steps: document.querySelectorAll(".timeline .step").length,
    nodes: document.querySelectorAll(".graph .node").length,
    pathEdges: document.querySelectorAll(".graph .edge.path").length,
    tlaLines: document.querySelectorAll("#program-code .line").length,
  }));
};

/** Picks a preset from the sheet; that checks its bug variant. */
const choosePreset = async (target, id, { tap = false } = {}) => {
  await (tap ? target.tap("#preset-button") : target.click("#preset-button"));
  await target.waitForSelector("#preset-sheet[open]");
  await (tap ? target.tap(`[data-preset="${id}"]`) : target.click(`[data-preset="${id}"]`));
  return waitForResult(target, `${id}:bug`);
};
const chooseVariant = async (target, id, variant, { tap = false } = {}) => {
  const selector = `.variant button[data-variant="${variant}"]`;
  await (tap ? target.tap(selector) : target.click(selector));
  return waitForResult(target, `${id}:${variant}`);
};

const startedAt = Date.now();
await page.goto(url);
const first = await waitForResult();
console.log(`first check (engine load included): ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
expect(first.status === "violated" && first.text.includes("noOversell"), `auto-run on load finds noOversell (${first.status})`);
await page.screenshot({ path: `${OUT}/01-inventory-bug.png` });

for (const preset of presets) {
  await choosePreset(page, preset.id);
  for (const variant of ["bug", "fix"]) {
    const result = await chooseVariant(page, preset.id, variant);
    const { expect: expected } = preset[variant];
    const name = `${preset.id}.${variant}`;
    if (expected.status === "violated") {
      expect(result.status === "violated" && result.text.includes(expected.invariant), `${name}: violates ${expected.invariant}`);
      expect(result.steps >= 2, `${name}: timeline has ${result.steps} steps`);
      expect(result.pathEdges >= 1, `${name}: graph marks ${result.pathEdges} counterexample edges`);
    } else {
      expect(result.status === "passed", `${name}: passes (${result.status})`);
    }
    expect(result.nodes >= 1, `${name}: graph has ${result.nodes} states`);
    expect(result.tlaLines > 100, `${name}: generated TLA+ has ${result.tlaLines} lines`);
  }
}
const badges = await page.evaluate(() => {
  document.getElementById("preset-button").click();
  const text = document.getElementById("preset-list").textContent;
  document.getElementById("preset-sheet").close();
  return text;
});
expect(!badges.includes("未検査"), "the preset list shows a result for every preset and variant");

// Graph and TLA+ tabs of the login bug, for the screenshots.
await choosePreset(page, "login");
await page.click('.tabs button[data-tab="graph"]');
await page.screenshot({ path: `${OUT}/02-login-graph.png` });
await page.click('.tabs button[data-tab="tla"]');
await page.screenshot({ path: `${OUT}/03-login-tla.png` });
await page.click('.tabs button[data-tab="trace"]');

// The call-to-action moves from the bug to the fix, then on to the next preset.
await page.click('[data-action="fix"]');
const afterCta = await waitForResult(page, "login:fix");
expect(afterCta.status === "passed", `"修正版で確かめる" checks the fix (${afterCta.status})`);
await page.click('[data-action="next"]');
const nextPreset = await waitForResult();
expect(nextPreset.subject === "search:bug", `"次の題材へ" checks the next preset (${nextPreset.subject})`);

// Share: two units of stock can't be oversold by two orders, so the edited bug program passes.
await choosePreset(page, "inventory");
await page.fill("#code", (await page.inputValue("#code")).replace("const STOCK = 1;", "const STOCK = 2;"));
await page.click("#share");
await page.waitForFunction(() => location.hash.includes("code="), null, { timeout: 10_000 });
const shared = page.url();
expect(shared.includes("code=z."), "share URL carries the compressed code");
const other = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await other.goto(shared);
const sharedResult = await waitForResult(other);
expect((await other.inputValue("#code")).includes("const STOCK = 2;"), "shared page opens the edited code");
expect(sharedResult.status === "passed", `shared program with STOCK = 2 passes (${sharedResult.status})`);
await other.close();

// Edge cases typed into the editor.
const runCode = async (code) => {
  await page.fill("#code", code);
  await page.click("#run");
  return waitForResult();
};
const syntax = await runCode("let x = ;\nexport const ok = () => true;");
expect(syntax.status === "error", `a syntax error is reported as an error (${syntax.status})`);
const nothing = await runCode("let c = 0;\nexport const inc = () => {\n  if (c < 2) c += 1;\n};");
expect(nothing.status === "nothing", `a program without invariants says there is nothing to check (${nothing.status})`);
const thrown = await runCode(
  'const items: number[] = [];\nexport const add = () => {\n  if (items.length < 2) items.push(1);\n};\nexport const firstIsSet = () => items[0].toFixed(0) !== "";',
);
expect(thrown.status === "thrown" && thrown.text.includes("toFixed"), `an exception in an invariant is found with its message (${thrown.status})`);
const endless = await runCode("let c = 0;\nexport const inc = () => {\n  c += 1;\n};\nexport const ok = () => c >= 0;");
expect(endless.status === "limit", `an unbounded counter is refused as endless (${endless.status})`);

// Two counters up to 3000 make millions of states; the stop button ends the check and the next one still works.
await page.fill(
  "#code",
  "let a = 0;\nlet b = 0;\nexport const incA = () => {\n  if (a < 3000) a += 1;\n};\nexport const incB = () => {\n  if (b < 3000) b += 1;\n};\nexport const ok = () => a >= 0;",
);
await page.click("#run");
await page.waitForTimeout(1500);
await page.click("#stop");
const stopped = await waitForResult();
expect(stopped.status === "stopped", `the stop button stops an endless check (${stopped.status})`);
await page.click("#reset");
expect(await page.isVisible(".toast .toast-action"), "resetting the code offers to undo it");
const afterStop = await runCode(await page.inputValue("#code"));
expect(afterStop.status === "violated", `a check after stopping works again (${afterStop.status})`);

// ---- a phone (iPhone 13 size, touch) ----------------------------------------------------------
const phoneContext = await browser.newContext({ viewport: { width: 390, height: 664 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const phone = await phoneContext.newPage();
phone.on("pageerror", (error) => consoleErrors.push(`phone: ${error.message}`));
phone.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(`phone: ${message.text()}`);
});
const noOverflow = async (label) => {
  const [scrollWidth, innerWidth] = await phone.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scrollWidth <= innerWidth, `phone ${label}: nothing scrolls sideways (${scrollWidth}px in ${innerWidth}px)`);
};
await phone.goto(url);
const phoneFirst = await waitForResult(phone);
expect(phoneFirst.status === "violated", `phone: the first check runs on load (${phoneFirst.status})`);
expect((await phone.getAttribute("body", "data-view")) === "result" && !(await phone.isVisible("#view-code")), "phone: one view at a time, starting with the result");
await noOverflow("result");
const targets = await phone.evaluate(() =>
  ["#run", '.dock [data-view="code"]', '.dock [data-view="result"]', "#preset-button", "#share", "#help-button", ".player-nav .next"].map((selector) => {
    const rect = document.querySelector(selector).getBoundingClientRect();
    return [selector, Math.round(rect.width), Math.round(rect.height)];
  }),
);
for (const [selector, width, height] of targets) expect(width >= 44 && height >= 44, `phone: ${selector} is at least 44px (${width}×${height})`);
await phone.screenshot({ path: `${OUT}/05-mobile-result.png` });

// The step player: buttons and a swipe move through the counterexample.
const stepOf = () => phone.textContent(".player-count strong");
await phone.tap(".player-nav .next");
expect((await stepOf()) === "1", "phone: 次へ moves to step 1");
await phone.evaluate(() => {
  const card = document.querySelector(".step-card");
  const options = { bubbles: true, pointerId: 7, pointerType: "touch", isPrimary: true };
  const box = card.getBoundingClientRect();
  card.dispatchEvent(new PointerEvent("pointerdown", { ...options, clientX: box.right - 30, clientY: box.top + 60 }));
  card.dispatchEvent(new PointerEvent("pointerup", { ...options, clientX: box.left + 40, clientY: box.top + 66 }));
});
expect((await stepOf()) === "2", "phone: a swipe to the left moves to step 2");
expect((await phone.textContent(".step-card")).includes("のコード"), "phone: a step shows the code of the function it called");
await phone.tap(".timeline .step:last-child .step-row");
expect((await phone.isVisible(".step-card .step-failure")), "phone: the last step says which invariant broke");
await phone.evaluate(() => document.querySelector(".player").scrollIntoView({ block: "start" }));
await phone.screenshot({ path: `${OUT}/06-mobile-step.png` });

// The graph follows the step and zooms with its buttons.
await phone.tap('.tabs button[data-tab="graph"]');
await phone.waitForTimeout(200);
expect((await phone.$$(".graph .node.current")).length === 1, "phone: the graph marks the state of the current step");
const viewBox = () => phone.getAttribute(".graph", "viewBox");
const before = await viewBox();
await phone.tap('.map-button[aria-label="拡大"]');
expect((await viewBox()) !== before, "phone: the zoom button zooms the graph");
await phone.tap('.map-button[aria-label="全体を表示"]');
await phone.tap(".graph-stepper .nav-button[aria-label=\"前の手順\"]");
expect((await stepOf()) !== String(phoneFirst.steps - 1), "phone: the graph's buttons move the shared step");
await noOverflow("graph");
await phone.evaluate(() => window.scrollTo(0, document.querySelector(".tabs").getBoundingClientRect().top + window.scrollY));
await phone.screenshot({ path: `${OUT}/07-mobile-graph.png` });
await phone.tap('.tabs button[data-tab="tla"]');
await noOverflow("TLA+");

// The code: read, diff, then edit with the symbol keys; edits survive a reload.
await phone.tap('.dock [data-view="code"]');
expect(await phone.isVisible("#code-read .code-lines"), "phone: the code opens to read, with line numbers and colors");
expect(!(await phone.isVisible("#code")), "phone: the textarea stays out of the way until 編集");
await noOverflow("code");
await phone.tap('[data-code-mode="diff"]');
expect((await phone.$$(".diff-lines .row.added")).length >= 1, "phone: the diff shows the lines the fix adds");
await phone.screenshot({ path: `${OUT}/08-mobile-diff.png` });
await phone.tap('[data-code-mode="code"]');
await phone.tap("#edit");
expect(await phone.evaluate(() => document.body.classList.contains("editing")), "phone: 編集 opens the full-screen editor");
expect((await phone.evaluate(() => parseFloat(getComputedStyle(document.getElementById("code")).fontSize))) >= 16, "phone: the editor uses 16px text, so iOS does not zoom");
await phone.evaluate(() => {
  const code = document.getElementById("code");
  code.focus();
  code.setSelectionRange(0, 0);
});
await phone.tap('.keys [data-insert="{}"]');
const typed = await phone.evaluate(() => {
  const code = document.getElementById("code");
  return { start: code.value.slice(0, 2), caret: code.selectionStart };
});
expect(typed.start === "{}" && typed.caret === 1, `phone: the { } key types a pair with the caret inside (${JSON.stringify(typed)})`);
await phone.screenshot({ path: `${OUT}/09-mobile-edit.png` });
await phone.tap("#edit-done");
await phone.waitForTimeout(400);
await phone.reload();
await waitForResult(phone);
await phone.tap('.dock [data-view="code"]');
expect((await phone.textContent("#code-read")).startsWith("1{}"), "phone: the edit is still there after a reload");
expect((await phone.textContent("#file-name")).includes("編集済み"), "phone: the file name says it was edited");
await phone.tap("#reset");
expect(!(await phone.textContent("#code-read")).startsWith("1{}"), "phone: 元に戻す restores the original code");

// The preset sheet, then the fix.
await choosePreset(phone, "order", { tap: true });
expect(!(await phone.isVisible("#preset-sheet")), "phone: choosing a preset closes the sheet");
await phone.tap("#preset-button");
await phone.waitForSelector("#preset-sheet[open]");
await phone.waitForTimeout(300);
await phone.screenshot({ path: `${OUT}/10-mobile-sheet.png` });
await phone.tap('#preset-sheet [data-close]');
const phoneFix = await chooseVariant(phone, "order", "fix", { tap: true });
expect(phoneFix.status === "passed", `phone: the fix of the order preset passes (${phoneFix.status})`);

// Share falls back to copying when the share sheet is missing.
await phone.tap("#share");
await phone.waitForFunction(() => location.hash.includes("preset=order"), null, { timeout: 10_000 });
expect(true, "phone: 共有 puts the preset in the URL");

// Sideways and in dark mode, nothing scrolls sideways either.
await phone.setViewportSize({ width: 844, height: 390 });
await noOverflow("landscape");
await phone.screenshot({ path: `${OUT}/11-mobile-landscape.png` });
await phoneContext.close();
const dark = await browser.newPage({ viewport: { width: 390, height: 664 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: "dark" });
await dark.goto(url);
await waitForResult(dark);
await dark.screenshot({ path: `${OUT}/12-mobile-dark.png` });
await dark.close();

expect(consoleErrors.length === 0, `no console errors${consoleErrors.length ? `: ${consoleErrors.join(" | ")}` : ""}`);
await browser.close();
await server?.close();
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed`);
  process.exit(1);
}
console.log("all e2e checks passed");
