# 計画書：TLA-ts ブラウザ検証ラボ

## 1. 目的

TypeScript で書いた小さなプログラムを、**サーバーなし・ブラウザだけ**で
TLA+ に変換し、到達しうる全状態をモデル検査して、不変条件を破る手順（反例）を
目で見て確かめられるサンプルアプリを作る。GitHub Pages で公開する。

形式手法を知らない開発者が「テストでは見つけにくいバグを、全探索が見つける」体験を
数秒で得られることをゴールにする。

## 2. 前提と調査結果（2026-12-20 時点）

| 項目 | 結果 |
|---|---|
| 検証エンジン | [TLA-ts](https://github.com/aidenybai/tla-ts)（npm `tla@0.0.22`, MIT） |
| 公開 API `compile()` | **ブラウザでは使えない**（`tla-ts can't compile TypeScript outside Node yet`） |
| 回避策 | 公式サイトの playground と同じ構成を取る。①ビルド時に Node 26 で JS 実行環境のスナップショット `js-tla-host.json` を記録 ②ブラウザでは npm パッケージに同梱された `src/` の内部モジュール（`compileJsTla` / `prepareHostRuntime` / `createLibrary`）と TypeScript の `lib.*.d.ts` を使って変換する |
| 実測（Chromium, ローカル） | ホスト読込 約1.0秒、変換 約0.2秒、検査 約0.25秒（在庫の例・11状態） |
| 配信サイズ | `js-tla-host.json` 29.5MB（gzip 6.8MB）、worker 約10MB。初回だけ重い |

> 内部モジュールに依存するため、TLA-ts のバージョンは `0.0.22` に**固定**する。
>
> 実装中に分かったこと：
> - TLC 互換の進捗通知は 60 秒ごとなので、検査中の状態数は逐次表示できない（F9 は段階と経過秒数で代替）
> - 状態グラフは DOT 出力ではなく `stateGraph` フックで集める（DOT は各状態に内部表現を全部載せるため、Promise を使う例で 1,000 万文字を超えた）
> - 値が増え続けるモデルは TLA-ts が「状態が終わらない」と判定して止める。これは「検査できない」として表示する
> - export した関数の中で投げた例外は違反にならない。不変条件の中で投げた例外は違反になる

## 3. 機能要件

| ID | 要件 |
|---|---|
| F1 | エディタに TypeScript を書き「検査する」で、ブラウザ内（Web Worker）で変換＋モデル検査する |
| F2 | 結果として、合否・違反した不変条件名・状態数・深さ・所要時間を表示する |
| F3 | 反例を**手順のタイムライン**で表示する。各ステップの呼び出し（引数込み、例 `login(true)`）と、変数の値、**前の状態から変わった変数の強調**を出す |
| F4 | 探索した**状態グラフ**を SVG で描き、反例の経路を赤で強調する（300 状態まで。超えたら省略を表示） |
| F5 | 変換された TLA+（`ProgramCode` モジュール）と TLC 設定を表示する |
| F6 | プリセット 5 題。各題に「バグあり」「修正版」の 2 種類と日本語の解説を付ける |
| F7 | 編集中のコードを URL ハッシュに入れて共有できる（サーバー不要） |
| F8 | 検査の中止ボタン。TLA-ts の記憶量の上限（`maxStoredValues` 5,000,000、`maxHeapObjects` 3,000,000）と時間の上限（60 秒）で自動停止 |
| F9 | 実行環境の読み込み（受信量）・変換中・検査中・グラフ作成中の段階と経過秒数を表示する |

### プリセット

| # | 題材 | 見せたいこと | 不変条件 |
|---|---|---|---|
| 1 | カウンタ（入門） | 関数が「任意の順・任意の回数」呼ばれる | `count < 3` |
| 2 | 在庫の売り越し | 読んでから書くまでの間の割り込み（競合状態）。修正は compare-and-set | `sold <= STOCK` ほか |
| 3 | 注文の状態遷移 | 発送後キャンセルで返金してしまう | `!(shipped && refunded)` |
| 4 | ログインのロック | 引数（boolean）も全通り試す | `!(locked && loggedIn)` |
| 5 | 検索結果の順序逆転 | Promise の解決順の全探索。古いレスポンスが新しい結果を上書き | 待ちがない時は最新の結果を表示 |

## 4. 非機能要件

- サーバー・外部 API・ログインなし。静的ファイルのみ（GitHub Pages）
- 重い処理はすべて Web Worker で行い、画面を固めない
- UI は日本語。外部 UI ライブラリは使わない（Vanilla TypeScript + Vite）
- 1 画面で完結（左：コード、右：結果）。幅が狭い画面では縦に並べる

## 5. 構成

```mermaid
flowchart LR
  subgraph Build["ビルド時（GitHub Actions / Node 26）"]
    R["scripts/record-host.ts<br/>recordJsTlaHost()"] --> H["public/js-tla-host.json"]
    V["vite build"] --> D["dist/"]
    H --> D
  end
  subgraph Browser["ブラウザ（GitHub Pages）"]
    UI["main.ts<br/>エディタ・結果表示"] <-->|"postMessage"| W["checker/worker.ts"]
    W --> C["compileJsTla<br/>TS → TLA+"]
    C --> K["check()<br/>TLC 互換モデル検査"]
    K -->|"反例・DOT 状態グラフ"| W
  end
  D --> Browser
```

| パス | 役割 |
|---|---|
| `src/main.ts` | 画面の組み立てとイベント |
| `src/presets.ts` | プリセット（コード・解説・期待結果） |
| `src/checker/worker.ts` | 変換と検査（Worker 内） |
| `src/checker/client.ts` | Worker の起動・中止・タイムアウト |
| `src/checker/protocol.ts` | メッセージの型 |
| `src/lib/trace.ts` | 反例ラベルの解析、値の整形、変化した変数の計算（純粋関数） |
| `src/lib/dot.ts` | DOT 形式の状態グラフの解析（純粋関数） |
| `src/lib/layout.ts` | 状態グラフの層状レイアウト（純粋関数） |
| `src/lib/share.ts` | コード ⇔ URL ハッシュ（純粋関数） |
| `src/ui/*.ts` | タイムライン・グラフ・TLA+ 表示の描画 |
| `scripts/record-host.ts` | JS 実行環境スナップショットの記録 |
| `scripts/verify-presets.mjs` | 全プリセットを Node で検査し、期待結果と一致するか確かめる |
| `scripts/e2e.mjs` | 本番ビルドをヘッドレス Chromium で開き、全プリセットを実際に検査する |

## 6. 検証計画

| 種類 | 内容 | 実行場所 |
|---|---|---|
| 型検査 | `tsc --noEmit`（アプリのコードのみ） | ローカル・CI |
| ユニット | `trace` / `dot` / `layout` / `share` を Vitest で | ローカル・CI |
| プリセット検証 | 10 本（5 題 × バグ/修正）を Node の公開 API で検査し、「バグあり＝期待した不変条件の違反」「修正版＝違反なし」を確認 | ローカル・CI |
| E2E | 本番ビルドを Chromium で開き、10 本すべてを UI から検査して結果表示を確認。共有 URL の往復、構文エラー・不変条件なし・例外・無限の状態・中止ボタンも確認 | ローカル・CI |
| 公開確認 | GitHub Pages の URL で同じ E2E を実行 | ローカル |

## 7. 公開

- リポジトリ：`daisuke-awaji/tla-ts-browser-lab`（Public）
- `main` への push で GitHub Actions がビルド・テストし、`actions/deploy-pages` で公開
- 公開 URL：`https://daisuke-awaji.github.io/tla-ts-browser-lab/`

## 8. 制約・リスク

| リスク | 対応 |
|---|---|
| TLA-ts は研究プレビュー。内部 API が変わる | バージョン固定。README に明記 |
| 初回ダウンロードが大きい（約 10MB 超） | 進捗表示。ブラウザキャッシュに任せる |
| 状態爆発でタブが固まる・メモリ不足 | Worker で実行、中止ボタン、状態数・時間の上限 |
| 合格＝「書いた不変条件が、有限の範囲で成り立った」だけ | 画面と README に明記 |

## 9. 作業手順

1. 計画書・README をコミットし、リポジトリを作成して push
2. 検査エンジン（worker / client）と純粋関数＋ユニットテスト
3. UI（エディタ・タイムライン・状態グラフ・TLA+ 表示・共有）
4. プリセット 10 本と Node での期待結果検証
5. E2E（ローカル Chromium）
6. GitHub Actions で Pages 公開、公開 URL で E2E
