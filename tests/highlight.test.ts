import { describe, expect, it } from "vitest";
import { tokenize, tokenizeLines } from "../src/lib/highlight";

const kinds = (source: string) => tokenize(source).filter((token) => token.text.trim() !== "").map((token) => [token.kind, token.text]);

describe("tokenize", () => {
  it("colors keywords, numbers, literals and calls", () => {
    const tokens = tokenize("export const n = 1; f(true)");
    const kindOf = (text: string) => tokens.find((token) => token.text === text)?.kind;
    expect(kindOf("export")).toBe("keyword");
    expect(kindOf("const")).toBe("keyword");
    expect(kindOf("1")).toBe("number");
    expect(kindOf("f")).toBe("function");
    expect(kindOf("true")).toBe("literal");
    expect(tokens.find((token) => token.text.includes("n ="))?.kind).toBe("plain");
  });
  it("keeps the text intact", () => {
    const source = 'let s = "a // b"; // 日本語のコメント\n/* x\n y */ let t: number | null = null;\n';
    expect(tokenize(source).map((token) => token.text).join("")).toBe(source);
  });
  it("does not treat // inside a string as a comment", () => {
    expect(kinds('"a // b"')).toEqual([["string", '"a // b"']]);
  });
  it("handles a division and an unclosed string", () => {
    expect(tokenize("a / b").map((token) => token.text).join("")).toBe("a / b");
    expect(kinds('"open')).toEqual([["string", '"open']]);
  });
});

describe("tokenizeLines", () => {
  it("splits a block comment across lines", () => {
    const lines = tokenizeLines("/* a\nb */ x");
    expect(lines).toHaveLength(2);
    expect(lines[1][0]).toEqual({ kind: "comment", text: "b */" });
  });
  it("keeps empty lines and drops the last newline", () => {
    expect(tokenizeLines("a\n\nb\n")).toHaveLength(3);
  });
});
