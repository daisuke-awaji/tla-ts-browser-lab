// 検索ボックス：入力のたびにリクエストを送り、レスポンスが届いたら結果を表示する。
// レスポンスの届く順番は保証されません。検査器は Promise の解決順をすべて試します。
let latest = 0; // 最後に送った検索の番号
let shown = 0; // 画面に表示している検索の番号
let inFlight = 0; // 返事を待っているリクエストの数
const replies: Array<() => void> = [];

export const typeQuery = () => {
  if (latest >= 2) return; // 2 回まで入力する
  latest += 1;
  const query = latest;
  inFlight += 1;
  new Promise<void>((resolve) => {
    replies.push(resolve);
  }).then(() => {
    inFlight -= 1;
    shown = query; // 届いた結果をそのまま表示する
  });
};

// index 番目のリクエストのレスポンスが届く
export const reply = (index: 0 | 1) => {
  const resolve = replies[index];
  if (resolve === undefined) return;
  replies[index] = () => {};
  resolve();
};

// 待っているリクエストがないときは、最後の検索の結果を表示している
export const showsLatestWhenIdle = () => inFlight > 0 || shown === latest;
