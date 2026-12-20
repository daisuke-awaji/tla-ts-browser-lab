# TLA-ts ブラウザ検証ラボ

TypeScript で書いた小さなプログラムを、**ブラウザだけで** TLA+ に変換し、
到達しうる全状態をモデル検査して、不変条件を破る手順（反例）を見せるサンプルアプリです。
サーバーはありません。変換も検査もすべてあなたのブラウザの Web Worker の中で動きます。

- 公開 URL: https://daisuke-awaji.github.io/tla-ts-browser-lab/
- 検証エンジン: [TLA-ts](https://github.com/aidenybai/tla-ts)（`tla@0.0.22`、MIT）

![在庫の売り越しの反例（手順）](docs/screenshot-trace.png)

## できること

1. 左のエディタに TypeScript を書く（またはプリセットを選ぶ）
2. 「検査する」を押す
3. 右側に結果が出る
   - **手順**：不変条件を破るまでの呼び出しの列と、各時点の変数（変わった変数を強調）
   - **状態グラフ**：探索した全状態と遷移。反例の経路を赤で表示
   - **TLA+**：TypeScript から生成された TLA+ モジュールと TLC 設定
4. 「共有 URL をコピー」で、コードを URL に入れて共有できる

![ログインのロックの状態グラフ](docs/screenshot-graph.png)

## 書き方（TLA-ts の約束）

```ts
let count = 0;                                  // let の変数 → 状態

export const increment = () => { count += 1; }; // export した関数 → 遷移（任意の順・回数で呼ばれる）

export const staysSmall = () => count < 3;      // 引数なしで boolean を返す export → 不変条件
```

引数に `boolean` や `0 | 1` のような有限の型を付けると、その値もすべて試します。
Promise の解決順もすべて試します。

## プリセット

| 題材 | 見つかるバグ |
|---|---|
| カウンタ（入門） | 3 回呼ぶと上限を超える |
| 在庫の売り越し | 2 人が同時に残数を読み、2 個売れる（競合状態） |
| 注文の状態遷移 | 発送後にキャンセルでき、返金してしまう |
| ログインのロック | ロック後でも正しいパスワードでログインできる |
| 検索結果の順序逆転 | 古い検索のレスポンスが後から届き、最新の結果を上書きする |

それぞれに「修正版」があり、修正版では違反が見つからないことを確かめられます。

## 注意

- 「違反なし」は、**書いた不変条件が、到達できる有限の状態すべてで成り立った**という意味です。プログラム全体が正しいという意味ではありません。
- TLA-ts は研究プレビューです。TypeScript のすべての機能には対応していません。
- 初回は検査エンジン（約 2.3MB）と JavaScript 実行環境のスナップショット（約 6.7MB）を読み込みます（どちらも gzip 転送時のサイズ）。2 回目からはブラウザのキャッシュが効きます。
- 状態が増えすぎると終わらないので、中止ボタンと上限（記憶量・60 秒）があります。値が増え続ける変数があるモデルは、TLA-ts が「状態が終わらない」と判定して止めます。
- 不変条件の中で起きた例外は違反として報告します。export した関数の中で投げた例外は、違反として扱われません。

## 仕組み

TLA-ts の公開 API `compile()` は、現時点ではブラウザで TypeScript を変換できません。
そこで、公式サイトの playground と同じ構成にしています。

1. ビルド時（Node 26）に、JavaScript の意味論を TLA+ で表した実行環境のスナップショット `js-tla-host.json` を記録する
2. ブラウザでは、npm パッケージに同梱されている TLA-ts のソース（`compileJsTla` など）と TypeScript の型定義を Worker に読み込み、変換と検査を行う

内部モジュールを使うため、TLA-ts のバージョンは固定しています。詳しくは [PLAN.md](./PLAN.md) を見てください。

## 開発

Node 22 以上で動きます。スナップショットの記録だけは TLA-ts が Node 26 を要求するので、
別のバージョンでは `npm run host` が `npx node@26` を使って記録します（CI は Node 26）。

```shell
npm ci
npm run host          # public/js-tla-host.json を作る（初回のみ、約10秒）
npm run dev           # 開発サーバー
npm test              # ユニットテスト
npm run verify        # 全プリセットを Node で検査し、期待結果と照合
npm run build         # 本番ビルド（dist/）
npm run e2e           # 本番ビルドをヘッドレス Chromium で検査（要 Chrome / Chromium。CHROME_PATH で指定可）
```

公開済みのサイトに E2E をかけるときは `E2E_URL=https://daisuke-awaji.github.io/tla-ts-browser-lab/ npm run e2e` とします。

`main` に push すると、GitHub Actions がテストとビルドを行い、GitHub Pages に公開します。

## ライセンス

MIT。TLA-ts（MIT, Aiden Bai）と TypeScript の型定義（Apache-2.0, Microsoft）をビルド成果物に含みます。
