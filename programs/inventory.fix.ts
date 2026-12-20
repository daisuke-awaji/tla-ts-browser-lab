// 修正版：書く直前に「読んだときから残数が変わっていないか」を確かめる（compare-and-set）。
// 変わっていたら読み直す。
const STOCK = 1;
let remaining = STOCK;
let sold = 0;
let readA: number | null = null;
let readB: number | null = null;
let doneA = false;
let doneB = false;

export const aRead = () => {
  if (doneA || readA !== null) return;
  readA = remaining;
};
export const aWrite = () => {
  if (doneA || readA === null) return;
  if (remaining !== readA) {
    readA = null; // 誰かが先に書いた → 読み直し
    return;
  }
  if (readA > 0) {
    remaining = readA - 1;
    sold += 1;
  }
  doneA = true;
};
export const bRead = () => {
  if (doneB || readB !== null) return;
  readB = remaining;
};
export const bWrite = () => {
  if (doneB || readB === null) return;
  if (remaining !== readB) {
    readB = null;
    return;
  }
  if (readB > 0) {
    remaining = readB - 1;
    sold += 1;
  }
  doneB = true;
};

export const noOversell = () => sold <= STOCK;
// 売れた数と残数の合計は、いつも最初の在庫数に等しい
export const stockBalances = () => sold + remaining === STOCK;
