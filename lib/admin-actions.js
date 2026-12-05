import { cleanName, MAX_SCORE } from './server';

const ok = (message) => ({ type: 'ok', message });
const error = (message) => ({ type: 'err', message });

async function change(db, query, values, success, missing) {
  const { meta } = await db.prepare(query).bind(...values).run();
  return meta.changes ? ok(success) : error(missing);
}

export async function updateAdminData(db, action, fields, now) {
  const id = fields.get('id') || '';
  const missingRank = '対象の記録が見つかりません。';
  const missingOffer = '対象のコードが見つかりません。';

  switch (action) {
    case 'rank_update': {
      const name = cleanName(fields.get('name'), false);
      const rawScore = fields.get('score') || '';
      const score = Number(rawScore);
      if (!name || !/^\d+$/.test(rawScore) || score > MAX_SCORE) {
        return error('名前と記録（0以上の整数）を正しく入力してください。');
      }
      return change(db, 'UPDATE ranking SET name = ?, score = ? WHERE id = ?',
        [name, score, id], `「${name}」の記録を更新しました。`, missingRank);
    }
    case 'rank_delete':
      return change(db, 'DELETE FROM ranking WHERE id = ?', [id], '記録を削除しました。', missingRank);
    case 'rank_clear':
      if (fields.get('confirm') !== 'DELETE') return error('全削除するには確認欄に DELETE と入力してください。');
      await db.prepare('DELETE FROM ranking').run();
      return ok('ランキングを全件削除しました。');
    case 'offer_add': {
      const items = (fields.get('codes') || '').toUpperCase().split(/[\s,]+/).filter(Boolean);
      const accepted = items.filter((code) => /^[A-Z0-9]{6,64}$/.test(code));
      const { meta } = await db.prepare(`
        INSERT INTO offer_codes (code) SELECT value FROM json_each(?) WHERE 1
        ON CONFLICT(code) DO NOTHING
      `).bind(JSON.stringify(accepted)).run();
      const duplicate = accepted.length - meta.changes;
      const invalid = items.length - accepted.length;
      let message = `${meta.changes} 件追加しました。`;
      if (duplicate) message += `（${duplicate} 件は登録済みのため無視）`;
      if (invalid) message += ` 形式が不正なため ${invalid} 件を無視しました。`;
      return invalid ? error(message) : ok(message);
    }
    case 'offer_delete':
      return change(db, 'DELETE FROM offer_codes WHERE id = ?', [id], 'コードを削除しました。', missingOffer);
    case 'offer_delete_unused': {
      if (fields.get('confirm') !== 'DELETE') return error('未使用コードを全削除するには確認欄に DELETE と入力してください。');
      const { meta } = await db.prepare('DELETE FROM offer_codes WHERE used = 0').run();
      return ok(`未使用のコードを ${meta.changes} 件削除しました。`);
    }
    case 'offer_reset':
      return change(db, 'UPDATE offer_codes SET used = 0, used_at = NULL, ranking_id = NULL WHERE id = ?',
        [id], 'コードを未使用に戻しました。', missingOffer);
    case 'offer_mark_used':
      return change(db, 'UPDATE offer_codes SET used = 1, used_at = ? WHERE id = ? AND used = 0',
        [now, id], 'コードを利用済みにしました。', missingOffer);
    default:
      return error('操作を認識できませんでした。');
  }
}
