import { adminDocument } from './admin-view';
import { updateAdminData } from './admin-actions';
import {
  addHit, bindings, clearHits, clientKey, digest, equal, randomHex, RANK_ORDER, readText,
} from './server';

const ADMIN_PATH = '/admin';
const IDLE = 30 * 60 * 1000;
const LOGIN_WINDOW = 15 * 60 * 1000;
const LOGIN_LIMIT = 5;
const HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-Robots-Tag': 'noindex, nofollow',
};

function display(data, cookie, status = 200) {
  const headers = new Headers({ ...HEADERS, 'Content-Type': 'text/html; charset=utf-8' });
  if (cookie) headers.append('Set-Cookie', cookie);
  return new Response(adminDocument(data), { headers, status });
}

function redirect(to, cookies = []) {
  const headers = new Headers({ ...HEADERS, Location: to });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(null, { headers, status: 303 });
}

function cookieTools(request) {
  const secure = new URL(request.url).protocol === 'https:';
  const prefix = secure ? '__Host-kj_' : 'kj_';
  const cookies = new Map((request.headers.get('Cookie') || '').split(';').map((item) => {
    const pair = item.trim().split('=');
    return [pair[0], pair[1]];
  }));
  return {
    get(name) {
      const value = cookies.get(prefix + name);
      return /^[a-f0-9]{64}$/.test(value || '') ? value : '';
    },
    set(name, value) {
      const age = value ? '' : '; Max-Age=0';
      return `${prefix}${name}=${value}; Path=/; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}${age}`;
    },
  };
}

function loginPage(ctx, message, status = 200) {
  const csrf = ctx.cookies.get('login') || randomHex(32);
  const flash = message ? { type: 'err', message } : null;
  return display({ csrf, configured: ctx.configured, flash }, ctx.cookies.set('login', csrf), status);
}

function configuredSession(ctx) {
  return ctx.db.prepare(`
    SELECT csrf, flash_type, flash_message FROM admin_sessions
    WHERE token_hash = ? AND auth_version = ? AND last_seen > ?
  `).bind(ctx.token, ctx.version, ctx.now - IDLE);
}

async function login(ctx, fields) {
  const { db, cookies, env, request, now, version } = ctx;
  const csrf = cookies.get('login');
  if (!csrf || !equal(csrf, fields.get('csrf') || '')) return badRequest();
  if (!ctx.configured) return loginPage(ctx);
  const ip = clientKey(request, env);
  const [, hit] = await db.batch([
    clearHits(db, 'login', now - LOGIN_WINDOW),
    addHit(db, randomHex(16), 'login', ip, now, now - LOGIN_WINDOW, LOGIN_LIMIT),
  ]);
  if (!hit.meta.changes) return loginPage(ctx, 'ログインに続けて失敗したため、しばらくログインできません。', 429);
  if (!equal(fields.get('password') || '', env.ADMIN_PASSWORD)) {
    return loginPage(ctx, 'パスワードが違います。', 401);
  }

  const token = randomHex(32);
  await db.batch([
    db.prepare("DELETE FROM rate_hits WHERE kind = 'login' AND ip = ?").bind(ip),
    db.prepare('DELETE FROM admin_sessions WHERE last_seen <= ? OR token_hash = ?').bind(now - IDLE, ctx.token),
    db.prepare('INSERT INTO admin_sessions (token_hash, csrf, auth_version, last_seen) VALUES (?, ?, ?, ?)')
      .bind(digest(token), randomHex(32), version, now),
  ]);
  return redirect(ADMIN_PATH, [cookies.set('admin', token), cookies.set('login', '')]);
}

function badRequest() {
  return new Response('不正なリクエストです。ページを開き直してください。', {
    status: 400, headers: { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

async function index(ctx) {
  const { db, token, now, request } = ctx;
  if (!token) return loginPage(ctx);
  const [result] = await db.batch([
    configuredSession(ctx),
    db.prepare(`
      UPDATE admin_sessions SET last_seen = MAX(last_seen, ?), flash_type = NULL, flash_message = NULL
      WHERE token_hash = ? AND auth_version = ? AND last_seen > ?
    `).bind(now, token, ctx.version, now - IDLE),
  ]);
  const session = result.results[0];
  if (!session) return loginPage(ctx);

  const { searchParams } = new URL(request.url);
  const flash = session.flash_message ? { type: session.flash_type, message: session.flash_message } : null;
  if (searchParams.get('tab') !== 'offer') {
    const { results: ranking } = await db.prepare(`SELECT * FROM ranking ORDER BY ${RANK_ORDER}`).all();
    return display({ csrf: session.csrf, tab: 'ranking', ranking, flash });
  }

  const selected = searchParams.get('f');
  const filter = selected === 'used' || selected === 'unused' ? selected : 'all';
  const usage = filter === 'all' ? null : Number(filter === 'used');
  const [counts, rows] = await db.batch([
    db.prepare('SELECT COUNT(*) AS total, COALESCE(SUM(used), 0) AS used FROM offer_codes'),
    db.prepare(`
      SELECT c.*, (SELECT score FROM offer_claims WHERE ranking_id = c.ranking_id AND code = c.code LIMIT 1) AS score
      FROM offer_codes c WHERE (? IS NULL OR c.used = ?) ORDER BY c.used DESC, c.used_at DESC, c.id
    `).bind(usage, usage),
  ]);
  return display({ csrf: session.csrf, tab: 'offer', stats: counts.results[0], offers: rows.results, filter, flash });
}

async function action(ctx) {
  const { db, cookies, token, now } = ctx;
  const contentType = ctx.request.headers.get('Content-Type')?.split(';')[0];
  if (contentType !== 'application/x-www-form-urlencoded') return badRequest();
  const raw = await readText(ctx.request, 64 * 1024);
  if (raw === null) return badRequest();
  const fields = new URLSearchParams(raw);
  const operation = fields.get('action');
  if (operation === 'login') return login(ctx, fields);

  const session = token && await configuredSession(ctx).first();
  if (!session) return redirect(ADMIN_PATH);
  if (!equal(session.csrf, fields.get('csrf') || '')) return badRequest();
  if (operation === 'logout') {
    await db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').bind(token).run();
    return redirect(ADMIN_PATH, [cookies.set('admin', '')]);
  }

  const flash = await updateAdminData(db, operation, fields, now);
  await db.prepare(`
    UPDATE admin_sessions SET last_seen = MAX(last_seen, ?), flash_type = ?, flash_message = ? WHERE token_hash = ?
  `).bind(now, flash.type, flash.message, token).run();
  const tab = fields.get('tab') === 'offer' ? 'offer' : 'ranking';
  return redirect(`${ADMIN_PATH}?tab=${tab}`);
}

function adminHandler(handler) {
  return async (request) => {
    try {
      const env = await bindings();
      const cookies = cookieTools(request);
      const rawToken = cookies.get('admin');
      const configured = Boolean(env.ADMIN_PASSWORD && env.IP_HASH_SECRET);
      const version = configured ? digest(env.IP_HASH_SECRET + '\0' + env.ADMIN_PASSWORD) : '';
      const token = configured && rawToken ? digest(rawToken) : '';
      return await handler({ request, env, db: env.DB, cookies, token, configured, version, now: Date.now() });
    } catch (error) {
      console.error('Admin request failed:', error);
      return new Response('管理画面でエラーが発生しました。', {
        status: 500, headers: { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
  };
}

export const GET = adminHandler(index);
export const POST = adminHandler(action);
