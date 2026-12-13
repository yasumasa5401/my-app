# まなびのじかん（Pre & ReBook）

小中学生向けの学習アプリです。教材の写真から Claude（AI）が問題を作り、解いた結果を記録します。英語の遊び学習や、友達・家族とテストを送り合う「みんなでテスト」もあります。

- パッケージ名：`pre-rebook`
- 動作環境：Node.js（v24 で動作確認）
- 状態：開発中。各機能の実装状況は「[実装状況](#実装状況)」を参照してください。

---

## 起動方法

### 1. 準備

```bash
npm install
```

プロジェクト直下に `.env` を作り、APIキーを書きます（`.env` は Git の管理対象外です）。

```
ANTHROPIC_API_KEY=（Anthropic の APIキー）
```

### 2. 起動

```bash
npm start
```

`http://localhost:3000` で開きます。ポートを変えるときは `PORT` を指定します。

```bash
# 例：3100番で起動（PowerShell）
$env:PORT=3100; npm start
```

### 共有デモ（任意）

`share-server.js` は本体とは別の、独立したデモです。

```bash
node share-server.js        # http://localhost:3001（SHARE_PORT で変更可）
```

### 注意

- サーバーは `0.0.0.0` で待ち受けるため、同じネットワークの他の端末からも開けます。
- 問題作成などの AI 機能を使うと、Anthropic API の利用料金がかかります。

---

## 環境変数

| 変数 | 必須 | 内容 |
|---|---|---|
| `ANTHROPIC_API_KEY` | ○ | Claude API のキー |
| `PORT` | | 本体のポート（既定 3000） |
| `FAMILY_PASSWORD` | | 設定すると全体にパスワードがかかる（ユーザー名 `family`） |
| `RENDER` | | `true` のとき、`FAMILY_PASSWORD` が未設定だと 503 を返す（公開時の安全策） |
| `MINNA_DATA_DIR` | | みんなでテストの保存先（既定 `.minna-private/`） |
| `MINNA_PUBLIC_URL` | | 招待QRコードに入れる公開URL |
| `SUBJECT_DETECT_MODEL` | | 教科判定に使うモデル（既定 `claude-sonnet-5-5`） |
| `AZURE_SPEECH_KEY` / `AZURE_SPEECH_REGION` | | 英語の発音判定に使う Azure のキー（未設定だと発音判定は 503） |
| `ENGLISH_PRACTICE_DAILY_LIMIT` | | 発音判定の1日の回数上限（既定 10） |
| `SHARE_PORT` | | 共有デモのポート（既定 3001） |

---

## フォルダ構成

```
├─ server.js                  本体サーバー（Express）。問題作成・学習アドバイス・話す練習のAPI
├─ subject-check-server.js    教科判定API（/detect-subject）
├─ minna-server.js            みんなでテストのAPI（/api/minna）
├─ english-practice-server.js 英語の発音判定API（/api/english-pronunciation）と /english-assets の配信
├─ share-server.js            共有デモ（独立したサーバー）
│
├─ index.html                 メイン画面（ホーム・きろく・問題を作る・設定）。画像はHTML内に埋め込み
├─ app.js                     メイン画面の処理
├─ result-ui.js / .css        解答結果の表示
├─ english.html               英語ページ（英語じゃんけん・つづきから）
├─ english-create.html        英語の教材作成ページ
├─ minna-test.html / .js / .css  みんなでテスト（ホームから開く）
├─ share.html / share.js      共有デモの画面
├─ challenge-feature.js       今日のチャレンジ（未接続。下記参照）
├─ english-assets/
│   └─ practice.css           英語練習エリアのスタイル
├─ bunny-pencil.png / bunny-teacher.png  キャラクター画像（サーバーから配信）
├─ top-art.png / resume-art.png / english-header.png / english-janken.png
│                             画像の元ファイル（各HTMLに埋め込み済みで、直接は参照されない）
├─ third-party-licenses/      以前同梱していた Tesseract 関連のライセンス表記
├─ CHECK.md                   デザイン統一時のチェックメモ（2026年11月14日）
└─ .minna-private/            みんなでテストの保存データ（Git管理外・外部からは開けない）
```

### データの保存場所

| データ | 保存場所 |
|---|---|
| 学習履歴（`studyHistory`）、表示モード、学習時間 | 各ブラウザの localStorage |
| 保存した教材の写真 | 各ブラウザの IndexedDB（`rebook-materials`） |
| みんなでテストのユーザー・テスト・解答 | サーバーの `.minna-private/data.json` |

---

## 画面とURL

| URL | 内容 |
|---|---|
| `/` | メイン画面 |
| `/english.html` | 英語ページ |
| `/english-create.html` | 英語の教材作成 |
| `/minna-test` | みんなでテスト（通常はホームの共有ボタンから開く） |
| 共有デモ `/` | 友達とテスト（デモ） |

## API

| メソッド・パス | 内容 |
|---|---|
| `POST /generate` | 写真（1〜5枚）から問題を作る |
| `POST /detect-subject` | 写真の教科を判定する |
| `POST /study-advice` | 単元ごとの成績から学習アドバイスを作る |
| `POST /speaking-practice` | 一行または写真から話す練習を作る |
| `POST /api/minna` | みんなでテストの各操作（登録・招待・送信・解答など） |
| `GET /api/minna/qr` | 招待QRコード（`qrcode` パッケージが必要） |
| `GET/POST /api/english-pronunciation` | 英語の発音判定（Azure が必要） |

---

## 実装状況

2026年12月13日時点。サーバー側はテスト用ポートで確認済みです。画面操作は「[docs/動作確認チェックリスト.md](docs/動作確認チェックリスト.md)」で確認します。

| 機能 | 状況 | 補足 |
|---|---|---|
| 写真から問題を作る | 実装済み | |
| 教科判定と確認ダイアログ | 実装済み | |
| AIの学習アドバイス | 実装済み | |
| 話す練習（英語） | 実装済み | |
| 学習記録・レポート・単元分析・過去の問題 | 実装済み（画面確認待ち） | ブラウザ内に保存 |
| 教材写真の保存・目標日 | 実装済み（画面確認待ち） | |
| 表示モード（ひらがな／通常） | 実装済み（画面確認待ち） | |
| 英語じゃんけん | 実装済み | `english.html` 内 |
| 共有デモ | 実装済み | 独立したデモ |
| みんなでテスト | 一部実装済み | 招待QRコードは `qrcode` パッケージ未導入のため使えない |
| 英語「つづきから」 | 一部実装済み | 教材一覧が見本データのまま |
| 英語の教材作成 | 一部実装済み | サーバー接続が未実装 |
| 英語の発音判定・「サビだけ読む」練習 | 一部実装済み | `english-assets/practice.js` が無く、Azure も未設定 |
| 今日のチャレンジ | 一部実装済み | `challenge-feature.js` はあるが未接続。ホームのバナーは「過去の問題」を開く |
| 保存問題のランダム出題 | 一部実装済み | 今日のチャレンジ内の処理のみで、動作していない |
| 英検対策パック | 未実装 | |
| オフライン学習 | 未実装 | |
| キャラクター育成 | 未実装 | |

## 既知の不具合

1. `/english-assets/practice.js` が無いため、ページを開くたびに 404 になる。英語練習の「お手本を聞く」「話す」「閉じる」が反応しない。
2. `/english-janken.html` と `/today-challenge.html` はサーバーに設定があるが、ファイルが無く 404。
3. 招待QRコード（`/api/minna/qr`）が 503（`qrcode` パッケージが未導入）。
4. 英語の発音判定が 503（Azure のキーと SDK が未設定）。
5. `FAMILY_PASSWORD` を設定しても、みんなでテスト（`/minna-test`、`/api/minna`）はパスワードなしで開ける（`minna-server` がパスワード確認より先に組み込まれているため）。
6. `server.js` は1行ごとに空行が3行入った状態になっている（動作には影響なし）。

## ライセンス

このアプリは非公開（`private: true`）です。以前同梱していた Tesseract（文字認識ライブラリ）は削除しました。そのライセンス表記は `third-party-licenses/` に残しています。
