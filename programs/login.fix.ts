const MAX_FAILURES = 3;
let failures = 0;
let locked = false;
let loggedIn = false;

// 修正版：パスワードを確かめる前に、ロック中かどうかを見る。
export const login = (passwordOk: boolean) => {
  if (loggedIn || locked) return;
  if (passwordOk) {
    loggedIn = true;
    failures = 0;
    return;
  }
  failures += 1;
  if (failures >= MAX_FAILURES) locked = true;
};

export const lockedMeansNoLogin = () => !(locked && loggedIn);
