# kawagury coffee — 参加者集計（GitHub Pages + Google スプレッドシート）

ログインなし・URL 共有の簡易出欠サイトです。表示と入力は GitHub Pages、データの保存は Google スプレッドシート（Apps Script）が担当します。

## 構成

| 役割 | 実体 |
|---|---|
| 画面 | このリポジトリ（GitHub Pages） |
| 保存 | Google スプレッドシート |
| API | `gas/Code.gs` を Web アプリとしてデプロイ |

## セットアップ（初回のみ）

### 1. スプレッドシート + Apps Script

1. [Google スプレッドシート](https://sheets.google.com) を新規作成する
2. **拡張機能 → Apps Script** を開き、`gas/Code.gs` の内容を貼り付けて保存
3. **デプロイ → 新しいデプロイ → 種類: ウェブアプリ**
   - 説明: 任意
   - 実行ユーザー: **自分**
   - アクセスできるユーザー: **全員**
4. デプロイ後の URL（`.../exec`）を控える
5. 初回は権限承認ダイアログが出るので許可する

デプロイ後、シートに `Config` と `Participants` タブが自動作成されます。

### 2. Config シート

| key | value の例 |
|---|---|
| title | 土曜のドリップ会 |
| subtitle | URL を知っている人だけで共有 |
| when | 2026-04-12 14:00 |
| place | ○○カフェ |
| organizerPin | 好きな PIN（幹事メニュー用） |

### 3. このリポジトリ側

1. `config.example.js` を参考に `config.js` の `API_URL` を Web アプリ URL に書き換える
2. GitHub Pages を有効化（Settings → Pages → Deploy from branch → `main` / root）
3. `https://<user>.github.io/kawagury-coffee/` を参加者に共有する

## 使い方

- **参加者**: 名前・出欠・ひとことを送信 → 一覧に即反映
- **幹事**: 普段の名簿編集はスプレッドシートが速い。Web 上では「幹事メニュー」に PIN を入れて出欠変更・削除も可

## 注意（セキュリティ）

- URL を知っている人は誰でも書き込めます（仕様）
- Apps Script の URL と PIN を不用意に拡散しないでください
- 本番運用前に `organizerPin` を必ず変更してください
- Code.gs を直したら **新しいデプロイ**（または既存デプロイの「新バージョン」）が必要です

## ローカル確認

`config.js` が未設定のままだとデモデータで表示されます。

```bash
python3 -m http.server 8080
# http://127.0.0.1:8080
```
