import { describe, expect, it } from "vitest";
import { getExportedNames } from "../src/ui/tla-view";

describe("getExportedNames", () => {
  it("finds exported consts, lets and functions", () => {
    const source = "let a = 0;\nexport const inc = () => {};\nexport function reset() {}\nexport let x = 1;\nconst hidden = 2;";
    expect(getExportedNames(source)).toEqual(["inc", "reset", "x"]);
  });
});
