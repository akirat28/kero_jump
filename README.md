# ケロジャンプ

Next.js App Router と OpenNext で Cloudflare Workers にデプロイする構成です。ブラウザのゲーム処理は `public/game.js`、画像は `public/` にあります。ランキング、プレイトークン、オファーコード、管理セッションは Cloudflare D1 に保存します。

ゲームは `/`、管理画面は `/admin` です。`/index.html`、`/admin/index.php`、`/api/ranking.php`、`/api/ranking`、`/api/fklvugb.php` も引き続き利用できます。

## ローカルで動かす

Node.js 22.12 以上が必要です。

```sh
npm ci
cp .dev.vars.example .dev.vars
npm run db:local
npm run dev
```

`.dev.vars` にローカル用の `ADMIN_PASSWORD` と任意のランダムな `IP_HASH_SECRET` を設定します。Next.js 開発サーバーは `http://localhost:3000` で起動します。本番と同じ Workers ランタイムで確認するときは、開発サーバーを止めて次を実行します。

```sh
npm run build:worker
npm run preview
```

## Cloudflare に公開する

[デプロイ手順](docs/deploy.md)に、通常の更新、初回セットアップ、PHP 版からのデータ移行をまとめています。

## 管理操作

旧管理 CLI の一覧・編集・削除・オファーコード追加は管理画面から操作できます。接続元ハッシュで記録を一括削除する操作は Wrangler の D1 コマンドから行えます。
