const LIMIT = 2;
let count = 0;

// 上限に達したら何もしない（ガード）。
export const increment = () => {
  if (count >= LIMIT) return;
  count += 1;
};

export const staysSmall = () => count < 3;
