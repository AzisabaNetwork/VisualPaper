# VisualPaper 設計メモ

VisualBukkit へのオマージュとして、ブロックを組んで Paper プラグインを作るツールを新しく作る。
VisualBukkit のコードは流用しない（AGPL のため。考え方だけ参考にする）。

## 目標
- 日本語ネイティブ：ブロック名・説明・イベントの説明（いつ発生するか、何が取れるか）がすべて日本語。
- 出力は Kotlin か Java（プロジェクトごとに選ぶ）。Gradle（Kotlin DSL）プロジェクトを生成してビルドし、jar を出す。
- Paper の API を何でも呼べる（任意のクラス・メソッド・コンストラクタ・定数）。
- 対象 Paper バージョンをプロジェクトごとに切り替えられる（1.21.11 以上）。
- 軽くてモダン：Tauri v2 + TypeScript + Blockly。

## 構成
```
app/                 Tauri アプリ
  src/               フロントエンド（Vite + TypeScript + Blockly）
    blocks/          ブロック定義
    generator/       Kotlin / Java コードジェネレータ（共通部分は base.ts）
    api/             API メタデータの読み込み・型階層
    i18n/            日本語テキスト
  src-tauri/         Rust 側（ファイル保存、JDK 自動取得、Gradle ビルド実行）
  public/api/        バージョン別 API メタデータ（<version>.json.gz）
tools/api-extractor/ paper-api の jar と javadoc から API メタデータを作るツール
                     （JDK 25 の java.lang.classfile を使う単一ファイル Java。依存なし）
i18n/ja/             イベント・クラス・メソッドの日本語説明（バージョン共通、キーは FQCN / シグネチャ）
```

## API メタデータ
- `tools/api-extractor` が Maven リポジトリ（repo.papermc.io）から `paper-api-<ver>.jar` と `-javadoc.jar` を取得。
- クラスごとに：名前、種類（class/interface/enum/record）、親クラス・インタフェース、総称型、
  public メソッド（引数名・総称型付きの型・static・deprecated・検査例外を投げるか）、public フィールド、コンストラクタ、
  javadoc の要約（英語）、イベントかどうか（`getHandlerList` を持つ Event のサブクラス）、キャンセル可能か。
- 推移的な親型一覧も出しておき、Blockly の接続チェック（型が合うブロックだけつながる）に使う。

## ブロックの考え方
- 型付き：値ブロックの出力型 = Java の型（とその全ての親型）。入力は引数の型。
- 汎用 API ブロック：
  - 「メソッドを呼ぶ」：つないだ値の型からメソッド一覧を出し、選んだメソッドの引数欄が自動で増える。
  - 「static メソッド」「新しく作る（コンストラクタ）」「定数（enum 等）」。
- イベント：「イベントが起きたとき」ブロック（イベント選択に日本語名・説明つき）＋「イベントの値」ブロック（getter 一覧）。
- コマンド：Paper の `BasicCommand`（`registerCommand`）で登録。plugin.yml の commands は使わない。
- 基本：条件・繰り返し・変数・テキスト・数値・論理・リスト・遅延/繰り返し実行・メッセージ（MiniMessage）。

## Kotlin 出力
- `build.gradle.kts`：Kotlin JVM プラグイン、`compileOnly("io.papermc.paper:paper-api:<ver>")`、
  jvmToolchain は Paper のバージョンから決定（1.21.x → 21、26.x → 25）。
- kotlin-stdlib は jar に同梱せず、`plugin.yml` の `libraries:` で Paper に読み込ませる（jar が軽い）。
- Java の値を Kotlin で扱う際の型変換は、生成側で明示的なキャスト（`as T`）を入れて吸収する。

## Java 出力
- 同じブロックから Java も生成する。各ブロックは `generator`（Kotlin）と `javaGen`（Java）の両方に生成関数を持つ。
- `build.gradle.kts`：`java` プラグイン、`options.release` で Paper の Java バージョンに合わせる。ソースは UTF-8。
- 変数は `Object` 型のフィールド。値を使うときに型へ変換する（数値は `((Number) x).intValue()` など、
  それ以外は `(T) (Object) x` と一度 Object を通して、どんな型からでもキャストできるようにする）。
- プリミティブ（`int` など）を返すメソッドの結果にメソッドを呼ぶときは、箱型にキャストしてから呼ぶ。
- 検査例外を投げるメソッド（API メタデータの `x`）は `unchecked(() -> ...)` で包んで呼ぶ。
- Java 特有のコンパイルエラーを避ける：入れ子のタイマーのラムダ引数は一意な名前にする、
  `while (true)` のような定数条件は `Boolean.valueOf(...)` で包む（到達できない文のエラー対策）。

## ビルド
- 初回ビルド時に Rust 側が Adoptium（Temurin）JDK 25 を自動ダウンロード（アプリのデータフォルダ）。
  JDK 25 で 21 向けのコンパイルもできるので 1 本で足りる。
- Gradle は Wrapper（同梱の gradle-wrapper.jar）で起動、ディストリビューションは初回に自動取得。

## マイルストーン
1. 土台：Tauri + Blockly、API 抽出ツール、型付きブロックと Kotlin 生成、生成コードのプレビュー。
2. ビルド：JDK 自動取得、Gradle ビルド、jar 出力、プロジェクト保存/読込。
3. 日本語：全イベントの日本語説明、よく使うクラス・メソッドの日本語名。
4. 便利機能：サーバーへのデプロイ連携、エラー箇所ジャンプ、バージョン切替時の互換チェック。
