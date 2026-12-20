let latest = 0;
let shown = 0;
let inFlight = 0;
const replies: Array<() => void> = [];

export const typeQuery = () => {
  if (latest >= 2) return;
  latest += 1;
  const query = latest;
  inFlight += 1;
  new Promise<void>((resolve) => {
    replies.push(resolve);
  }).then(() => {
    inFlight -= 1;
    // 修正版：自分が最新の検索でなければ、結果を捨てる。
    if (query === latest) shown = query;
  });
};

export const reply = (index: 0 | 1) => {
  const resolve = replies[index];
  if (resolve === undefined) return;
  replies[index] = () => {};
  resolve();
};

export const showsLatestWhenIdle = () => inFlight > 0 || shown === latest;
