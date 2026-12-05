import { getCloudflareContext } from '@opennextjs/cloudflare';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export async function bindings() {
  const { env } = await getCloudflareContext({ async: true });
  return env;
}

export const randomHex = (bytes) => randomBytes(bytes).toString('hex');
export const digest = (value) => createHash('sha256').update(value).digest('hex');
export const equal = (a, b) => timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));
export const isToken = (value) => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
export const MAX_SCORE = 1_000_000;
export const MAX_ENTRIES = 100;
export const RANK_ORDER = 'score DESC, time ASC, rowid ASC';

export function clientKey(request, env) {
  if (!env.IP_HASH_SECRET) throw new Error('IP_HASH_SECRET is missing');
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  // Match the previous IP hash when supplied with the old salt.key value.
  return createHmac('sha256', env.IP_HASH_SECRET).update(ip).digest('hex').slice(0, 16);
}

export function cleanName(name, normalize = true) {
  if (typeof name !== 'string') return '';
  const text = normalize ? name.normalize('NFKC') : name;
  return Array.from(text.replace(/\p{C}/gu, '').trim()).slice(0, 12).join('');
}

export async function readText(request, limit) {
  if (!request.body || Number(request.headers.get('Content-Length')) > limit) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > limit) return null;
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    void reader.cancel().catch(() => {});
  }
}

export async function readJson(request, limit) {
  try {
    return JSON.parse(await readText(request, limit));
  } catch {
    return null;
  }
}

export function json(status, body, extraHeaders) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extraHeaders },
  });
}

export const apiError = (status, error) => json(status, { error });

export function apiHandler(handler) {
  return async (request) => {
    try {
      return await handler(request);
    } catch (error) {
      console.error('Game API failed:', error);
      return apiError(500, 'server error');
    }
  };
}

export function clearHits(db, kind, cutoff) {
  return db.prepare('DELETE FROM rate_hits WHERE kind = ? AND time <= ?').bind(kind, cutoff);
}

export function addHit(db, id, kind, ip, now, cutoff, max) {
  return db.prepare(`
    INSERT INTO rate_hits (id, kind, ip, time)
    SELECT ?, ?, ?, ? WHERE (
      SELECT COUNT(*) FROM rate_hits WHERE kind = ? AND ip = ? AND time > ?
    ) < ?
  `).bind(id, kind, ip, now, kind, ip, cutoff, max);
}
