import { describe, expect, it } from "vitest";
import { buildTimeline, getInvariantNames, getStateKey, parseCallLabel, toJavaScriptValue } from "../src/lib/trace";

describe("parseCallLabel", () => {
  it("drops the TLC location from an action label", () => {
    expect(parseCallLabel("login(FALSE) line 775, col 22 to line 775, col 75 of module ProgramCode", "login")).toBe("login(FALSE)");
  });
  it("keeps a label without a location", () => {
    expect(parseCallLabel("reply(1)", "reply")).toBe("reply(1)");
  });
  it("falls back to the action name", () => {
    expect(parseCallLabel(undefined, "aRead")).toBe("aRead");
    expect(parseCallLabel(" line 1, col 1 to line 1, col 2 of module M", "aRead")).toBe("aRead");
  });
});

describe("toJavaScriptValue", () => {
  it("rewrites TLA+ constants", () => {
    expect(toJavaScriptValue("TRUE")).toBe("true");
    expect(toJavaScriptValue("FALSE")).toBe("false");
    expect(toJavaScriptValue("Null")).toBe("null");
    expect(toJavaScriptValue("Undefined")).toBe("undefined");
  });
  it("leaves string literals and longer identifiers alone", () => {
    expect(toJavaScriptValue('"TRUE Null"')).toBe('"TRUE Null"');
    expect(toJavaScriptValue("TRUEISH")).toBe("TRUEISH");
    expect(toJavaScriptValue('"a \\" TRUE"')).toBe('"a \\" TRUE"');
  });
  it("rewrites sequences, records and closures", () => {
    expect(toJavaScriptValue("<<1, 2>>")).toBe("[1, 2]");
    expect(toJavaScriptValue("[a |-> 1, b |-> TRUE]")).toBe("{a: 1, b: true}");
    expect(toJavaScriptValue('<<[function |-> ""], [function |-> ""]>>')).toBe("[ƒ, ƒ]");
    expect(toJavaScriptValue("<<[x |-> <<>>]>>")).toBe("[{x: []}]");
  });
  it("keeps negative numbers and comparison text", () => {
    expect(toJavaScriptValue("-1")).toBe("-1");
  });
});

describe("buildTimeline", () => {
  const steps = buildTimeline([
    { call: undefined, variables: [["count", "0"], ["done", "FALSE"]] },
    { call: "increment", variables: [["count", "1"], ["done", "FALSE"]] },
    { call: "finish(TRUE)", variables: [["count", "1"], ["done", "TRUE"]] },
  ]);
  it("labels the first step as the initial state", () => {
    expect(steps[0]).toMatchObject({ index: 0, call: "初期状態", isInitial: true });
  });
  it("marks only the variables that changed since the previous step", () => {
    expect(steps[0].variables.map((variable) => variable.isChanged)).toEqual([false, false]);
    expect(steps[1].variables.map((variable) => variable.isChanged)).toEqual([true, false]);
    expect(steps[2].variables.map((variable) => variable.isChanged)).toEqual([false, true]);
  });
  it("shows calls and values in JavaScript syntax", () => {
    expect(steps[2].call).toBe("finish(true)");
    expect(steps[2].variables[1].value).toBe("true");
  });
});

describe("getStateKey", () => {
  it("joins variables in order", () => {
    expect(getStateKey([["a", "1"], ["b", "TRUE"]])).toBe("a = 1\nb = TRUE");
  });
});

describe("getInvariantNames", () => {
  it("reads INVARIANT lines", () => {
    expect(getInvariantNames("SPECIFICATION Spec\nINVARIANT noOversell\nINVARIANT stockBalances\nALIAS A")).toEqual([
      "noOversell",
      "stockBalances",
    ]);
  });
  it("reads an INVARIANTS section", () => {
    expect(getInvariantNames("INVARIANTS\n  a\n  b\nSPECIFICATION Spec")).toEqual(["a", "b"]);
    expect(getInvariantNames("INVARIANTS a b")).toEqual(["a", "b"]);
  });
  it("returns nothing without invariants", () => {
    expect(getInvariantNames("SPECIFICATION Spec\nCONSTANT X <- Y")).toEqual([]);
  });
});
