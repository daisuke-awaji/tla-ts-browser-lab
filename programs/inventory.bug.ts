// 在庫 1 個の商品に、注文 A と注文 B が同時に来ます。
// 各注文は「残数を読む」→「残数 - 1 を書く」の 2 段階で処理されます。
const STOCK = 1;
let remaining = STOCK;
let sold = 0;
let readA: number | null = null;
let readB: number | null = null;

export const aRead = () => {
  if (readA !== null) return;
  readA = remaining;
};
export const aWrite = () => {
  if (readA === null || readA <= 0) return;
  remaining = readA - 1; // 読んだ値をもとに書く（読んでから今までに変わったかは見ない）
  sold += 1;
  readA = -1; // 処理済み
};
export const bRead = () => {
  if (readB !== null) return;
  readB = remaining;
};
export const bWrite = () => {
  if (readB === null || readB <= 0) return;
  remaining = readB - 1;
  sold += 1;
  readB = -1;
};

// 売れた数は在庫数を超えない
export const noOversell = () => sold <= STOCK;
