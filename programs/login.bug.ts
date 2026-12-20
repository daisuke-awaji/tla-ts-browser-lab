// パスワードを 3 回間違えるとアカウントをロックする。
const MAX_FAILURES = 3;
let failures = 0;
let locked = false;
let loggedIn = false;

// 引数の型が boolean なので、検査器は true と false の両方を試します。
export const login = (passwordOk: boolean) => {
  if (loggedIn) return;
  if (passwordOk) {
    loggedIn = true;
    failures = 0;
    return;
  }
  failures += 1;
  if (failures >= MAX_FAILURES) locked = true;
};

// ロックされたアカウントでログインできてはいけない
export const lockedMeansNoLogin = () => !(locked && loggedIn);
