import { describe, expect, it } from "vitest";
import { parseSaved } from "../src/lib/storage";

describe("parseSaved", () => {
  it("reads saved data", () => {
    expect(parseSaved('{"presetId":"login","variant":"fix","drafts":{"login:fix":"let a = 1;"}}')).toEqual({
      presetId: "login",
      variant: "fix",
      drafts: { "login:fix": "let a = 1;" },
    });
  });
  it("ignores malformed data", () => {
    expect(parseSaved(null)).toEqual({ drafts: {} });
    expect(parseSaved("{")).toEqual({ drafts: {} });
    expect(parseSaved("[1]")).toEqual({ drafts: {} });
    expect(parseSaved('{"variant":"other","drafts":{"a":1,"b":"x"}}')).toEqual({ drafts: { b: "x" } });
  });
});
