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

1. Wrangler にログインし、D1 データベースを作成します。

   ```sh
   npx wrangler login
   npx wrangler d1 create kero-jump
   ```

2. 発行された `database_id` を `wrangler.jsonc` の `DB` バインディングに設定し、スキーマを適用します。

   ```sh
   npm run db:remote
   ```

3. Worker のシークレットを登録します。管理用パスワードを `ADMIN_PASSWORD` に設定します。接続元のハッシュを既存データと照合する場合は、旧サーバーの `data/salt.key` と同じ値を `IP_HASH_SECRET` に登録します。新規運用の場合は、たとえば `openssl rand -hex 32` で生成した値を使えます。

   ```sh
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put IP_HASH_SECRET
   ```

4. 既存データを引き継ぐ場合は、以下の手順で新しい D1 にデータを投入します。デプロイ後、管理画面とランキング API を確認してから、必要に応じて既存ドメインを Worker に切り替えます。ゲーム内の X 投稿 URL は `public/game.js` の `SHARE_URL` で設定します。

   ```sh
   npm run deploy
   ```

## PHP 版からデータを引き継ぐ

切り替え時に旧サーバーで登録・配布を止め、`data/` の整合したバックアップを取得します。SQLite が WAL モードの場合は、SQLite の `.backup` で `offer.sqlite` のスナップショットを作れます。次の `TZ` は旧サーバーで SQLite が使用していたタイムゾーンに合わせます。

```sh
TZ=Asia/Tokyo npm run db:import -- /path/to/old/data /path/to/kero-jump-import.sql
npx wrangler d1 execute DB --local --file /path/to/kero-jump-import.sql
npx wrangler d1 execute DB --remote --file /path/to/kero-jump-import.sql
```

スキーマ適用済みの空の D1 に一度だけ投入します。取り込み対象はランキング、期限内のプレイトークン、オファーコードの在庫と利用履歴、受け取り券です。管理者は新しいシークレットでログインし直します。出力 SQL にはオファーコードが含まれるので、公開ディレクトリや Git の管理対象外に置いてください。

旧管理 CLI の一覧・編集・削除・オファーコード追加は管理画面から操作できます。接続元ハッシュで記録を一括削除する操作は Wrangler の D1 コマンドから行えます。

[OpenNext の Cloudflare 公式ガイド](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/) · [D1 のデータ投入手順](https://developers.cloudflare.com/d1/best-practices/import-export-data/)
