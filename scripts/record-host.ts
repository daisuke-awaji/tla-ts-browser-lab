// Records the JavaScript runtime snapshot that the browser needs to compile TypeScript.
// TLA-ts's public compile() can't run outside Node yet, so the browser loads this file instead.
import { writeFileSync } from "node:fs";
import { recordJsTlaHost } from "../node_modules/tla/src/typescript/spec/prepare";

const [directory, output] = process.argv.slice(2);
if (directory === undefined || output === undefined) {
  throw new Error("usage: record-host <ecmascript directory> <output json>");
}
writeFileSync(output, JSON.stringify(recordJsTlaHost(directory)));
