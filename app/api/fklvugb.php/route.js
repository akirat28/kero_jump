import { apiError, apiHandler, bindings, isToken, json, readJson } from '../../../lib/server';

const CLAIM_TTL = 24 * 60 * 60 * 1000;

export const POST = apiHandler(async (request) => {
  const { claim } = await readJson(request, 1024) ?? {};
  if (!isToken(claim)) return apiError(403, 'invalid claim');

  const { DB: db } = await bindings();
  const now = Date.now();
  const cutoff = now - CLAIM_TTL;
  const [, result] = await db.batch([
    db.prepare(`
      UPDATE offer_claims
      SET code = (SELECT code FROM offer_codes WHERE used = 0 ORDER BY id LIMIT 1),
          redeemed_at = ?
      WHERE claim = ? AND created_at >= ? AND code IS NULL
        AND EXISTS (SELECT 1 FROM offer_codes WHERE used = 0)
    `).bind(now, claim, cutoff),
    db.prepare('SELECT code FROM offer_claims WHERE claim = ? AND created_at >= ?')
      .bind(claim, cutoff),
  ]);

  const row = result.results[0];
  if (!row) return apiError(403, 'invalid claim');
  return json(200, row.code === null ? { code: null, soldOut: true } : { code: row.code });
});

export function GET() {
  return json(405, { error: 'method not allowed' }, { Allow: 'POST' });
}
