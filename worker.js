// Cloudflare Workers の入口。OpenNext が生成した Worker（.open-next/worker.js）を包み、
// http:// で来たアクセスを https:// に転送してから Next.js に渡す。
// workers.dev では Cloudflare の「常に HTTPS を使用」設定が使えないため、ここで行う。
// （OpenNext のカスタム Worker: https://opennext.js.org/cloudflare/howtos/custom-worker）

// @ts-ignore: wrangler のビルド時に解決される
import { default as openNextWorker } from './.open-next/worker.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol === 'http:' && !isLocal) {
      url.protocol = 'https:';
      // 308 はメソッドと本文を保ったまま転送する（POST の API も安全に転送できる）
      return Response.redirect(url.toString(), 308);
    }
    const response = await openNextWorker.fetch(request, env, ctx);
    if (isLocal) return response;
    // 以後このサイトには HTTPS でのみ接続するようブラウザに伝える（HSTS）
    const res = new Response(response.body, response);
    res.headers.set('Strict-Transport-Security', 'max-age=31536000');
    return res;
  },
};

// OpenNext が使う Durable Object のクラスをそのまま公開する
// @ts-ignore: wrangler のビルド時に解決される
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from './.open-next/worker.js';
