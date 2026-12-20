// Builds public/js-tla-host.json. TLA-ts records the host only on Node 26,
// so on another Node version this re-runs the recorder through `npx node@26`.
import { spawnSync } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import { build } from "esbuild";

const REQUIRED_MAJOR = "26";
const BUNDLE = ".cache/record-host.mjs";
const OUTPUT = "public/js-tla-host.json";

mkdirSync(".cache", { recursive: true });
mkdirSync("public", { recursive: true });
await build({
  entryPoints: ["scripts/record-host.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  outfile: BUNDLE,
  logLevel: "warning",
});

const args = ["--stack-size=4000", BUNDLE, "node_modules/tla/ecmascript", OUTPUT];
const major = process.versions.node.split(".")[0];
const [command, commandArgs] =
  major === REQUIRED_MAJOR ? [process.execPath, args] : ["npx", ["-y", `node@${REQUIRED_MAJOR}`, ...args]];
if (major !== REQUIRED_MAJOR) console.log(`Node ${major} detected; recording with node@${REQUIRED_MAJOR} via npx`);

const result = spawnSync(command, commandArgs, { stdio: "inherit" });
if (result.status !== 0) process.exit(result.status ?? 1);
console.log(`wrote ${OUTPUT} (${(statSync(OUTPUT).size / 2 ** 20).toFixed(1)} MiB)`);
