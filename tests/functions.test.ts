import { describe, expect, it } from "vitest";
import { findFunctionRange, getCallName } from "../src/lib/functions";
import { PRESETS } from "../src/presets";

const sourceOf = (id: string, variant: "bug" | "fix" = "bug") => {
  const preset = PRESETS.find((found) => found.id === id);
  if (preset === undefined) throw new Error(id);
  return preset[variant].source;
};

describe("getCallName", () => {
  it("reads the function name of a call", () => {
    expect(getCallName("login(false)")).toBe("login");
    expect(getCallName("aRead")).toBe("aRead");
    expect(getCallName("初期状態")).toBeUndefined();
  });
});

describe("findFunctionRange", () => {
  const inventory = sourceOf("inventory");
  it("finds an arrow function with a block body", () => {
    const range = findFunctionRange(inventory, "aWrite");
    const lines = inventory.split("\n");
    expect(lines[(range?.start ?? 0) - 1]).toMatch(/^export const aWrite/);
    expect(lines[(range?.end ?? 0) - 1]).toBe("};");
    expect((range?.end ?? 0) - (range?.start ?? 0)).toBe(5);
  });
  it("finds a one-line invariant", () => {
    const range = findFunctionRange(inventory, "noOversell");
    expect(range?.start).toBe(range?.end);
    expect(inventory.split("\n")[(range?.start ?? 0) - 1]).toMatch(/noOversell = \(\) => sold <= STOCK;/);
  });
  it("finds a function with typed parameters and nested blocks", () => {
    const login = sourceOf("login");
    const range = findFunctionRange(login, "login");
    const lines = login.split("\n");
    expect(lines[(range?.start ?? 0) - 1]).toMatch(/^export const login = \(passwordOk: boolean\)/);
    expect(lines[(range?.end ?? 0) - 1]).toBe("};");
  });
  it("ignores braces in strings and comments", () => {
    const source = 'export const f = () => {\n  const s = "}"; // }\n  /* } */\n  return s;\n};\nexport const g = () => 1;';
    expect(findFunctionRange(source, "f")).toEqual({ start: 1, end: 5 });
    expect(findFunctionRange(source, "g")).toEqual({ start: 6, end: 6 });
  });
  it("finds a function declaration and one without semicolons", () => {
    const source = "let a = 0\nexport function inc() {\n  a += 1\n}\nexport const ok = () => a >= 0\n";
    expect(findFunctionRange(source, "inc")).toEqual({ start: 2, end: 4 });
    expect(findFunctionRange(source, "ok")).toEqual({ start: 5, end: 5 });
  });
  it("does not match a longer name", () => {
    expect(findFunctionRange("export const loginAll = () => {};", "login")).toBeUndefined();
  });
  it("finds every exported function of every preset", () => {
    for (const preset of PRESETS) {
      for (const { file, source } of [preset.bug, preset.fix]) {
        for (const [, name] of source.matchAll(/export\s+(?:const|function)\s+([A-Za-z_$][\w$]*)/g)) {
          const range = findFunctionRange(source, name);
          expect(range, `${file}: ${name}`).toBeDefined();
          const last = source.split("\n")[(range?.end ?? 1) - 1].trim();
          expect(last.endsWith(";") || last.endsWith("}"), `${file}: ${name} ends at "${last}"`).toBe(true);
        }
      }
    }
  });
});
