import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const TS_LIB_DIRECTORY = fileURLToPath(new URL("./node_modules/typescript-libs/lib", import.meta.url));
const TS_LIBS = "virtual:ts-libs";

// The TypeScript declaration files (lib.*.d.ts) that TLA-ts's compiler reads in the browser.
const tsLibs = (): Plugin => ({
  name: "ts-libs",
  resolveId: (id) => (id === TS_LIBS ? `\0${TS_LIBS}` : undefined),
  load: (id) => {
    if (id !== `\0${TS_LIBS}`) return undefined;
    const entries = readdirSync(TS_LIB_DIRECTORY)
      .filter((fileName) => /^lib\..*\.d\.ts$/.test(fileName))
      .sort()
      .map((fileName) => [fileName, readFileSync(`${TS_LIB_DIRECTORY}/${fileName}`, "utf8")]);
    return `export default new Map(${JSON.stringify(entries)});`;
  },
});

export default defineConfig({
  base: "./",
  plugins: [tsLibs()],
  resolve: {
    alias: {
      // TLA-ts ships its sources; the browser compiler lives in modules the package doesn't export.
      "tla-src": fileURLToPath(new URL("./node_modules/tla/src", import.meta.url)),
    },
  },
  worker: { format: "es", plugins: () => [tsLibs()] },
  build: { target: "esnext", chunkSizeWarningLimit: 20_000 },
  test: { include: ["tests/**/*.test.ts"] },
});
