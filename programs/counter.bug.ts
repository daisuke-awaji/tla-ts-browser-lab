// let の変数は「状態」になります。
let count = 0;

// export した関数は「遷移」です。検査器は任意の順番・任意の回数で呼びます。
export const increment = () => {
  count += 1;
};

// 引数なしで boolean を返す export は「不変条件」です。全状態で true であるべき性質を書きます。
export const staysSmall = () => count < 3;
