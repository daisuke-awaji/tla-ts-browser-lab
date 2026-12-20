// Puts the editor's code in the URL hash so a link carries it without a server.

export interface SharedState {
  presetId?: string;
  variant?: "bug" | "fix";
  source?: string;
}

const toBase64Url = (bytes: Uint8Array) => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};

const fromBase64Url = (text: string) => {
  const base64 = text.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
};

const pipe = async (bytes: Uint8Array, stream: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream)).arrayBuffer());

/** `z.` + base64url of the deflated UTF-8 text, or `p.` + plain base64url without CompressionStream. */
export const encodeSource = async (source: string) => {
  const bytes = new TextEncoder().encode(source);
  if (typeof CompressionStream === "undefined") return `p.${toBase64Url(bytes)}`;
  return `z.${toBase64Url(await pipe(bytes, new CompressionStream("deflate-raw")))}`;
};

export const decodeSource = async (encoded: string) => {
  const [kind, body] = [encoded.slice(0, 2), encoded.slice(2)];
  if (kind === "p.") return new TextDecoder().decode(fromBase64Url(body));
  if (kind === "z.") {
    return new TextDecoder().decode(await pipe(fromBase64Url(body), new DecompressionStream("deflate-raw")));
  }
  throw new Error("共有 URL の形式が正しくありません");
};

export const buildHash = async (state: SharedState) => {
  const params = new URLSearchParams();
  if (state.presetId !== undefined) params.set("preset", state.presetId);
  if (state.variant !== undefined) params.set("variant", state.variant);
  if (state.source !== undefined) params.set("code", await encodeSource(state.source));
  return `#${params.toString()}`;
};

export const parseHash = async (hash: string): Promise<SharedState> => {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const variant = params.get("variant");
  const code = params.get("code");
  return {
    presetId: params.get("preset") ?? undefined,
    variant: variant === "bug" || variant === "fix" ? variant : undefined,
    source: code === null ? undefined : await decodeSource(code),
  };
};
