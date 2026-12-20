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

const waitForResult = async (target = page) => {
  await target
    .waitForFunction(() => {
    const summary = document.getElementById("summary");
    return summary !== null && summary.dataset.status !== undefined && !summary.classList.contains("running");
    }, null, { timeout: 120_000 })
    .catch(async (error) => {
      const engine = await target.textContent("#engine").catch(() => "?");
      const summary = await target.textContent("#summary").catch(() => "?");
      await target.screenshot({ path: `${OUT}/timeout.png`, fullPage: true }).catch(() => {});
      throw new Error(`no result: engine="${engine}" summary="${summary}" errors=${consoleErrors.join(" | ")}`, { cause: error });
    });
  return target.evaluate(() => ({
    status: document.getElementById("summary").dataset.status,
    text: document.getElementById("summary").textContent,
    steps: document.querySelectorAll(".timeline .step").length,
    nodes: document.querySelectorAll(".graph .node").length,
    pathEdges: document.querySelectorAll(".graph .edge.path").length,
    tlaLines: document.querySelectorAll("#program-code .line").length,
  }));
};

const startedAt = Date.now();
await page.goto(url);
const first = await waitForResult();
console.log(`first check (engine load included): ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
expect(first.status === "violated" && first.text.includes("noOversell"), `auto-run on load finds noOversell (${first.status})`);
await page.screenshot({ path: `${OUT}/01-inventory-bug.png`, fullPage: true });

for (const preset of presets) {
  for (const variant of ["bug", "fix"]) {
    await page.selectOption("#preset", preset.id);
    await page.click(`.variant button[data-variant="${variant}"]`);
    await page.evaluate(() => {
      delete document.getElementById("summary").dataset.status;
    });
    await page.click("#run");
    const result = await waitForResult();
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

// Graph and TLA+ tabs of the login bug, for the screenshots.
await page.selectOption("#preset", "login");
await page.click("#run");
await waitForResult();
await page.click('.tabs button[data-tab="graph"]');
await page.screenshot({ path: `${OUT}/02-login-graph.png`, fullPage: true });
await page.click('.tabs button[data-tab="tla"]');
await page.screenshot({ path: `${OUT}/03-login-tla.png`, fullPage: true });
await page.click('.tabs button[data-tab="trace"]');

// Share: two units of stock can't be oversold by two orders, so the edited bug program passes.
await page.selectOption("#preset", "inventory");
await page.click('.variant button[data-variant="bug"]');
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

// Edge cases typed into the editor.
const runCode = async (code) => {
  await page.fill("#code", code);
  await page.evaluate(() => {
    delete document.getElementById("summary").dataset.status;
  });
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
const afterStop = await runCode(await page.inputValue("#code"));
expect(afterStop.status === "violated", `a check after stopping works again (${afterStop.status})`);

// Narrow screens stack the panes.
await page.setViewportSize({ width: 390, height: 900 });
await page.screenshot({ path: `${OUT}/04-mobile.png`, fullPage: false });

expect(consoleErrors.length === 0, `no console errors${consoleErrors.length ? `: ${consoleErrors.join(" | ")}` : ""}`);
await browser.close();
await server?.close();
if (failures.length > 0) {
  console.error(`${failures.length} check(s) failed`);
  process.exit(1);
}
console.log("all e2e checks passed");
