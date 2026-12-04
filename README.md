# お昼のドリップ — 日単位の要否集計（GitHub Pages + Google スプレッドシート）

ログインなし・URL 共有の簡易サイトです。表示と入力は GitHub Pages、保存は Google スプレッドシート（Apps Script）が担当します。

## できること

- タイトル「お昼のドリップ」とその日の日付を表示
- 参加者は **必要 / 不要** を送信
- 管理者は日付つきで **営業中 / お休み** を設定
- お休みの日は新規入力不可

## 構成

| 役割 | 実体 |
|---|---|
| 画面 | このリポジトリ（GitHub Pages） |
| 保存 | Google スプレッドシート |
| API | `gas/Code.gs` を Web アプリとしてデプロイ |

### シート

| タブ | 内容 |
|---|---|
| Config | `title` / `subtitle` / `organizerPin` |
| Days | `date` / `status`（営業中・お休み） |
| Entries | その日の要否行（`editToken` は公開一覧に出さない） |

未設定の日付は **営業中** 扱いです。

## セットアップ（初回）

1. [Google スプレッドシート](https://sheets.google.com) を新規作成
2. **拡張機能 → Apps Script** に `gas/Code.gs` を貼り付けて保存
3. **デプロイ → 新しいデプロイ → ウェブアプリ**
   - 実行ユーザー: **自分**
   - アクセスできるユーザー: **全員**
4. 発行 URL（`.../exec`）を `config.js` の `API_URL` に書く
5. GitHub Pages を有効化し URL を共有

すでに旧版（Participants / 出欠）をデプロイ済みの場合は、`Code.gs` を差し替えたうえで **新バージョンとして再デプロイ**してください。`Days` と `Entries` タブが自動作成されます。

## 使い方

- **参加者**: 名前と要否を送信 → その日の一覧に反映
- **自分の変更**: 同じ端末・同じブラウザなら、あとから要否の変更・取り消しができる（編集用トークンを端末に保存）
- **管理者**: メニューで PIN を入れ、日付と営業中／お休みを「この日を反映」。別人の行も修正・削除可
- 別の日を見る: 管理者の日付変更、または `?date=2026-12-04`

別端末から自分の行を直したい場合は、管理者に依頼するか、その端末でもう一度新規送信してください。

## バージョン

セマンティックバージョニング（`MAJOR.MINOR.PATCH`）です。ページ右下に `v1.0.1` のように表示します。

| ファイル | 役割 |
|---|---|
| `version.js` | 画面の表示バージョン |
| `gas/Code.gs` の `APP_VERSION` | API のバージョン（レスポンスに含める） |

変更を入れるたびに両方を同じ値へ上げてください。

- 見た目や小さな修正 → PATCH（例: `1.0.0` → `1.0.1`）
- 機能追加 → MINOR（例: `1.0.1` → `1.1.0`）
- 互換性のない変更 → MAJOR
- `Code.gs` を直したら再デプロイ必須。画面と API の版がずれるとページに両方が出ます

### PR・コメントの書き方

PR タイトル、PR 本文、レビューコメントなどの**先頭**にバージョンを付けます。

```text
v1.0.1 バージョン表記ルールと config 手順を明記
```

```text
v1.0.1

- ...
```

## config.js の設定場所

リポジトリ直下の [`config.js`](./config.js) です（GitHub Pages もここを読みます）。

1. Google スプレッドシートで Apps Script をウェブアプリとしてデプロイ
2. 発行された URL（末尾が `/exec`）をコピー
3. `config.js` を開き、次のように書き換える

```js
window.APP_CONFIG = {
  API_URL: 'https://script.google.com/macros/s/実際のデプロイID/exec'
};
```

4. `config.js` を commit / push する（Pages 公開に必要）
5. 参考用の雛形は `config.example.js`

未設定（`YOUR_DEPLOYMENT_ID` のまま）だとデモ表示になります。  
公開サイト: https://kawagury.github.io/kawagury-coffee/

## 注意

- URL を知っている人は誰でも書き込めます（仕様）
- 本番前に `organizerPin` を変更してください
- `Code.gs` を直したら必ず再デプロイが必要です

## ローカル確認

`config.js` 未設定ならデモデータで表示されます。

```bash
python3 -m http.server 8080
# http://127.0.0.1:8080
```

