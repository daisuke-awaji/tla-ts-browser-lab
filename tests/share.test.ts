import { describe, expect, it } from "vitest";
import { buildHash, decodeSource, encodeSource, parseHash } from "../src/lib/share";

const SOURCE = "// 在庫 🍎\nlet count = 0;\nexport const ok = () => count < 3;\n";

describe("encodeSource / decodeSource", () => {
  it("round-trips UTF-8 text through deflate and base64url", async () => {
    const encoded = await encodeSource(SOURCE);
    expect(encoded.startsWith("z.")).toBe(true);
    expect(encoded).toMatch(/^z\.[A-Za-z0-9_-]+$/);
    expect(await decodeSource(encoded)).toBe(SOURCE);
  });
  it("reads the plain form", async () => {
    const bytes = new TextEncoder().encode(SOURCE);
    const plain = `p.${btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")}`;
    expect(await decodeSource(plain)).toBe(SOURCE);
  });
  it("rejects an unknown form", async () => {
    await expect(decodeSource("x.abc")).rejects.toThrow();
  });
});

describe("buildHash / parseHash", () => {
  it("round-trips the preset, the variant and the code", async () => {
    const hash = await buildHash({ presetId: "inventory", variant: "fix", source: SOURCE });
    expect(await parseHash(hash)).toEqual({ presetId: "inventory", variant: "fix", source: SOURCE });
  });
  it("leaves out what isn't given", async () => {
    expect(await buildHash({ presetId: "login" })).toBe("#preset=login");
    expect(await parseHash("#preset=login")).toEqual({ presetId: "login", variant: undefined, source: undefined });
  });
  it("ignores an unknown variant", async () => {
    expect((await parseHash("#variant=other")).variant).toBeUndefined();
  });
});
