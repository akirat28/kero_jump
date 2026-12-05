import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const [source, output] = process.argv.slice(2);
if (!source || !output || !existsSync(source)) {
  console.error('使い方: TZ=Asia/Tokyo npm run db:import -- <旧サーバーの data ディレクトリ> <出力先.sql>');
  process.exit(1);
}

function loadJson(file, fallback) {
  const path = join(source, file);
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : fallback;
}

function sqlValue(value) {
  if (value == null) return 'NULL';
  if (Number.isSafeInteger(value)) return String(value);
  if (typeof value !== 'string') throw new Error('旧データに文字列または整数以外の値があります。');
  return `CAST(X'${Buffer.from(value).toString('hex')}' AS TEXT)`;
}

function legacyTime(value) {
  if (value == null) return null;
  // SQLite stored PHP host local time without a UTC offset. Use the supplied TZ.
  const time = new Date(value.replace(' ', 'T')).getTime();
  if (!Number.isSafeInteger(time)) throw new Error('旧データに変換できない日時があります。');
  return time;
}

const lines = [];
function insert(table, columns, values) {
  lines.push(`INSERT INTO ${table} (${columns}) VALUES (${values.map(sqlValue).join(', ')});`);
}

const ranking = loadJson('ranking.json', []);
if (!Array.isArray(ranking)) throw new Error('ranking.json は配列である必要があります。');
for (const row of ranking) {
  insert('ranking', 'id, name, score, time, ip, play',
    [row.id, row.name, row.score, row.time, row.ip, row.play]);
}

let active = 0;
const cutoff = Date.now() - 3 * 60 * 60 * 1000;
for (const [token, session] of Object.entries(loadJson('sessions.json', {}))) {
  const time = Math.round(session.t * 1000);
  if (!Number.isSafeInteger(time) || time < cutoff) continue;
  insert('play_tokens', 'token, started_at', [token, time]);
  active++;
}

let offers = 0;
let claims = 0;
const offerFile = join(source, 'offer.sqlite');
if (existsSync(offerFile)) {
  if (!process.env.TZ) throw new Error('TZ に旧サーバーのタイムゾーンを指定してください。');
  const db = new DatabaseSync(offerFile, { readOnly: true });
  try {
    for (const row of db.prepare('SELECT * FROM offer_codes ORDER BY id').iterate()) {
      insert('offer_codes', 'id, code, used, used_at, ranking_id, created_at',
        [row.id, row.code, row.used, legacyTime(row.used_at), row.ranking_id, legacyTime(row.created_at)]);
      offers++;
    }
    for (const row of db.prepare('SELECT * FROM offer_claims').iterate()) {
      // The old claims table did not record the redemption time.
      insert('offer_claims', 'claim, ranking_id, score, ip, created_at, code',
        [row.claim, row.ranking_id, row.score, row.ip, legacyTime(row.created_at), row.code]);
      claims++;
    }
  } finally {
    db.close();
  }
}

if (!lines.length) {
  console.log('移行対象のデータがありません。');
} else {
  writeFileSync(output, lines.join('\n') + '\n', { flag: 'wx', mode: 0o600 });
  console.log(`ランキング ${ranking.length} 件、プレイトークン ${active} 件、コード ${offers} 件、受け取り券 ${claims} 件を出力しました。`);
}
