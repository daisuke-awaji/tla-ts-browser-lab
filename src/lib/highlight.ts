// A small TypeScript tokenizer for coloring code. It only needs to look right, not to parse.

export type TokenKind = "keyword" | "type" | "string" | "comment" | "number" | "literal" | "function" | "plain";

export interface Token {
  kind: TokenKind;
  text: string;
}

const KEYWORDS = new Set(
  "as async await break case catch class const continue default delete do else export extends finally for from function if import in instanceof interface let new of return switch throw try type typeof var void while yield readonly".split(
    " ",
  ),
);
const TYPES = new Set("number string boolean unknown never any object bigint symbol Array Record Set Map Promise".split(" "));
const LITERALS = new Set("true false null undefined this".split(" "));

const PATTERN =
  /(\/\/[^\n]*)|(\/\*[\s\S]*?(?:\*\/|$))|("(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|`(?:\\[\s\S]|[^`\\])*`?)|(\b\d[\d_]*(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)|(\s+|[^\sA-Za-z_$0-9"'`/]+|\/)/gy;

export const tokenize = (source: string): Token[] => {
  const tokens: Token[] = [];
  const push = (kind: TokenKind, text: string) => {
    const last = tokens.at(-1);
    if (last !== undefined && last.kind === kind && kind === "plain") last.text += text;
    else tokens.push({ kind, text });
  };
  PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while (PATTERN.lastIndex < source.length && (match = PATTERN.exec(source)) !== null) {
    const [text, line, block, string, number, word] = match;
    if (line !== undefined || block !== undefined) push("comment", text);
    else if (string !== undefined) push("string", text);
    else if (number !== undefined) push("number", text);
    else if (word !== undefined) {
      const isCall = /^\s*\(/.test(source.slice(PATTERN.lastIndex, PATTERN.lastIndex + 8));
      push(
        KEYWORDS.has(word) ? "keyword" : TYPES.has(word) ? "type" : LITERALS.has(word) ? "literal" : isCall ? "function" : "plain",
        text,
      );
    } else push("plain", text);
  }
  return tokens;
};

/** Splits tokens at newlines, so each line can be drawn on its own row. */
export const tokenizeLines = (source: string): Token[][] => {
  const lines: Token[][] = [[]];
  for (const token of tokenize(source)) {
    const parts = token.text.split("\n");
    parts.forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part !== "") lines[lines.length - 1].push({ kind: token.kind, text: part });
    });
  }
  if (lines.length > 1 && lines.at(-1)?.length === 0 && source.endsWith("\n")) lines.pop();
  return lines;
};
