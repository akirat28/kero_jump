# ケロジャンプのデプロイ

Next.js を OpenNext でビルドし、Cloudflare Workers の `kero-jump` に公開します。ランキングやオファーコードは Cloudflare D1 に保存されます。以下のコマンドはリポジトリのルートで実行してください。

## 通常の更新

Node.js 22.12 以上と、対象の Worker・D1 を操作できる Cloudflare アカウントが必要です。

```sh
npm ci
npx wrangler login
npx wrangler whoami
```

`wrangler whoami` で対象のアカウントを確認し、[`wrangler.jsonc`](../wrangler.jsonc) の `database_id` が更新先の D1 を指していることを確認します。既存環境を更新する場合は、そのデータベースを使います。

```sh
npm run db:remote
npm run deploy
```

`db:remote` は [`migrations/`](../migrations/) の未適用分を本番 D1 に適用します。`deploy` は OpenNext でビルドし、Worker と静的ファイルを公開します。Worker に登録済みのシークレットは引き継がれます。 [D1 マイグレーション](https://developers.cloudflare.com/d1/reference/migrations/) · [Wrangler のデプロイコマンド](https://developers.cloudflare.com/workers/wrangler/commands/workers/#deploy)

## 初回セットアップ

通常の更新と同様に依存関係をインストールし、Wrangler にログインします。対象アカウントに使う D1 がなければ作成します。

```sh
npx wrangler d1 create kero-jump
```

[`wrangler.jsonc`](../wrangler.jsonc) の `d1_databases` にある `DB` と `kero_jump` の両方に、同じ `database_name` と `database_id` を設定します。アプリと npm のマイグレーションコマンドは `DB` を使います。

```sh
npm run db:remote
```

PHP 版のデータを引き継ぐ場合は、公開前に [PHP 版からデータを引き継ぐ](#php-版からデータを引き継ぐ) の手順を実行します。

リポジトリのルートに Git 管理外の `.env.production.secrets` を用意し、次の値を設定します。

| キー | 設定する値 |
| --- | --- |
| `ADMIN_PASSWORD` | 管理画面のログインに使う本番用パスワード |
| `IP_HASH_SECRET` | 接続元のハッシュに使うシークレット。新規環境では `openssl rand -hex 32` などで生成します。旧データと照合する場合は、旧サーバーの `data/salt.key` と同じ値を使います。 |

ファイルには `キー=値` の形式で1行ずつ記載し、Worker と一緒に登録します。 [Wrangler のシークレット設定](https://developers.cloudflare.com/workers/configuration/secrets/)

```sh
npm run deploy -- --secrets-file .env.production.secrets
```

## 公開後の確認

デプロイ出力または Cloudflare ダッシュボードに表示された URL を開き、以下を確認します。

1. `/` でゲームが起動し、画像が表示される。
2. `/api/ranking` が `ranking` 配列を含む JSON を返す。
3. `/admin` で本番用パスワードを使ってログインできる。

独自ドメインを使う場合は、動作確認後に Cloudflare ダッシュボードの **Workers & Pages → kero-jump → Settings → Domains & Routes** でカスタムドメインを追加し、その URL でも同じ確認を行います。公開 URL を変える場合は、[`public/game.js`](../public/game.js) の `SHARE_URL` も更新します。 [Cloudflare のカスタムドメイン設定](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)

## PHP 版からデータを引き継ぐ

旧サーバーでランキング登録とオファーコード配布を止め、`data/` のバックアップを取得します。SQLite が WAL モードの場合は、SQLite の `.backup` で `offer.sqlite` のスナップショットを取得します。

次の例では `TZ` に `Asia/Tokyo` を指定しています。旧サーバーで SQLite が使用していたタイムゾーンに合わせてください。生成される SQL にはオファーコードが含まれるため、Git 管理外かつ非公開の場所に置きます。

```sh
TZ=Asia/Tokyo npm run db:import -- /path/to/old/data /path/to/kero-jump-import.sql
npm run db:local
npx wrangler d1 execute DB --local --file /path/to/kero-jump-import.sql
```

ローカルでの取り込みを確認したら、スキーマ適用済みの空の本番 D1 に一度だけ投入します。 [D1 のデータ投入手順](https://developers.cloudflare.com/d1/best-practices/import-export-data/)

```sh
npx wrangler d1 execute DB --remote --file /path/to/kero-jump-import.sql
```

取り込み対象はランキング、期限内のプレイトークン、オファーコードの在庫と利用履歴、受け取り券です。管理者は新しいシークレットでログインし直します。
