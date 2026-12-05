import {
  addHit, apiError, apiHandler, bindings, cleanName, clearHits, clientKey,
  isToken, json, MAX_ENTRIES, MAX_SCORE, randomHex, RANK_ORDER, readJson,
} from './server';

const TOKEN_TTL = 3 * 60 * 60 * 1000;
const MAX_SESSIONS = 20_000;
const START_WINDOW = 60_000;
const POST_INTERVAL = 3_000;
const MAX_CM_PER_SEC = 25;
const SCORE_GRACE_CM = 30;

function publicRanking(db) {
  return db.prepare(`SELECT id, name, score, time FROM ranking ORDER BY ${RANK_ORDER} LIMIT ?`)
    .bind(MAX_ENTRIES);
}

export const GET = apiHandler(async () => {
  const { DB } = await bindings();
  const { results } = await publicRanking(DB).all();
  return json(200, { ranking: results });
});

async function start(db, ip, now) {
  const token = randomHex(16);
  const [, hit] = await db.batch([
    clearHits(db, 'start', now - START_WINDOW),
    addHit(db, token, 'start', ip, now, now - START_WINDOW, 30),
    db.prepare('DELETE FROM play_tokens WHERE started_at < ?').bind(now - TOKEN_TTL),
    db.prepare(`
      INSERT INTO play_tokens (token, started_at)
      SELECT ?, ? WHERE EXISTS (SELECT 1 FROM rate_hits WHERE id = ?)
    `).bind(token, now, token),
    db.prepare(`
      DELETE FROM play_tokens WHERE rowid IN (
        SELECT rowid FROM play_tokens ORDER BY started_at DESC, rowid DESC LIMIT -1 OFFSET ?
      )
    `).bind(MAX_SESSIONS),
  ]);
  return hit.meta.changes ? json(200, { token }) : apiError(429, 'too many requests');
}

export const POST = apiHandler(async (request) => {
  const action = new URL(request.url).searchParams.get('action') || '';
  if (action && action !== 'start') return apiError(400, 'bad request');
  const env = await bindings();
  const { DB: db } = env;
  const ip = clientKey(request, env);
  const now = Date.now();
  if (action === 'start') return start(db, ip, now);

  const entry = await readJson(request, 2048);
  const { score, token } = entry ?? {};
  if (!Number.isInteger(score)) return apiError(400, 'bad request');
  if (score <= 0 || score > MAX_SCORE) return apiError(400, 'invalid score');
  if (!isToken(token)) return apiError(403, 'invalid token');

  const submission = randomHex(16);
  const id = randomHex(6);
  const claim = randomHex(16);
  const name = cleanName(entry.name) || 'ななしさん';
  // Rate checking, token consumption, ranking and claim issuance commit together.
  const [, hit, consumed, , , issued, , list] = await db.batch([
    clearHits(db, 'post', now - POST_INTERVAL),
    addHit(db, submission, 'post', ip, now, now - POST_INTERVAL, 1),
    db.prepare(`
      UPDATE play_tokens SET consumed_by = ?
      WHERE token = ? AND started_at >= ? AND EXISTS (SELECT 1 FROM rate_hits WHERE id = ?)
      RETURNING started_at
    `).bind(submission, token, now - TOKEN_TTL, submission),
    db.prepare(`
      INSERT INTO ranking (id, name, score, time, ip, play)
      SELECT ?, ?, ?, ?, ?, ROUND((? - started_at) / 1000.0)
      FROM play_tokens WHERE token = ? AND consumed_by = ?
        AND ? <= (? - started_at) * ? / 1000.0 + ?
        AND ? > COALESCE((
          SELECT score FROM ranking ORDER BY ${RANK_ORDER} LIMIT 1 OFFSET ?
        ), -1)
    `).bind(id, name, score, now, ip, now, token, submission, score, now,
      MAX_CM_PER_SEC, SCORE_GRACE_CM, score, MAX_ENTRIES - 1),
    db.prepare(`
      DELETE FROM ranking WHERE rowid IN (
        SELECT rowid FROM ranking ORDER BY ${RANK_ORDER} LIMIT -1 OFFSET ?
      )
    `).bind(MAX_ENTRIES),
    db.prepare(`
      INSERT INTO offer_claims (claim, ranking_id, score, ip, created_at)
      SELECT ?, ?, ?, ?, ? WHERE ? = (SELECT id FROM ranking ORDER BY ${RANK_ORDER} LIMIT 1)
        AND EXISTS (SELECT 1 FROM offer_codes WHERE used = 0)
    `).bind(claim, id, score, ip, now, id),
    db.prepare('DELETE FROM play_tokens WHERE token = ? AND consumed_by = ?').bind(token, submission),
    publicRanking(db),
  ]);

  if (!hit.meta.changes) return apiError(429, 'too many requests');
  const played = consumed.results[0];
  if (!played) return apiError(403, 'invalid token');
  if (score > (now - played.started_at) * MAX_CM_PER_SEC / 1000 + SCORE_GRACE_CM) {
    return apiError(422, 'implausible score');
  }

  const ranking = list.results;
  const rank = ranking.findIndex((row) => row.id === id) + 1;
  if (!rank) return json(200, { rank: null, ranking });

  const hasClaim = issued.meta.changes > 0;
  return json(200, {
    rank, id, ranking,
    offerClaim: hasClaim ? claim : null,
    offerNote: rank === 1 && !hasClaim ? 'soldout' : null,
  });
});
