// Checks every preset with TLA-ts's public API in Node and compares it with programs/presets.json:
// a "bug" program must violate the named invariant, and a "fix" program must pass.
import { readFileSync } from "node:fs";
import { check, compile, formatValue } from "tla";

const presets = JSON.parse(readFileSync("programs/presets.json", "utf8"));
const LOCATION = / line \d+, col \d+ to line \d+, col \d+ of module \S+$/;
let failures = 0;

for (const preset of presets) {
  for (const variant of ["bug", "fix"]) {
    const { file, expect } = preset[variant];
    const source = readFileSync(`programs/${file}`, "utf8");
    const startedAt = performance.now();
    const spec = await compile({ source, fileName: file });
    const result = await check({ ...spec });
    const status =
      result.status === "success" ? "passed" : result.status === "invariant-violation" ? "violated" : result.status;
    const isExpected =
      status === expect.status && (expect.invariant === undefined || result.violation?.name === expect.invariant);
    const calls = (result.violation?.trace ?? []).slice(1).map((step) => step.label?.replace(LOCATION, "") ?? step.action);
    const ms = Math.round(performance.now() - startedAt);
    console.log(
      `${isExpected ? "ok  " : "FAIL"} ${file.padEnd(20)} ${status.padEnd(9)} ${String(result.violation?.name ?? "").padEnd(20)} states=${String(result.distinctStates).padEnd(4)} ${ms}ms`,
    );
    if (calls.length > 0) console.log(`       ${calls.join(" → ")}`);
    if (!isExpected) {
      failures += 1;
      console.log(`       expected ${JSON.stringify(expect)}`);
      const last = result.violation?.trace.at(-1)?.state ?? {};
      console.log(`       last state: ${Object.entries(last).map(([name, value]) => `${name} = ${formatValue(value)}`).join(", ")}`);
      if (result.failure) console.log(`       ${result.failure.message}`);
    }
  }
}
if (failures > 0) {
  console.error(`${failures} preset(s) did not match their expectation`);
  process.exit(1);
}
console.log("all presets match their expectations");
