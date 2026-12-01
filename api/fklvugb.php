<?php
/**
 * ランキング 1 位の特典：オファーコードを 1 件取得して返す API
 *
 *   POST api/fklvugb.php   本文 {"claim": "<受け取り券>"}
 *     → {"code": "XXXXXXXXXXXXXXXXXX"}            受け取り成功
 *     → {"code": null, "soldOut": true}          コードが残っていない
 *     → 403 {"error": "invalid claim"}           受け取り券が無効
 *
 * 受け取り券は、ランキング登録（api/ranking.php）で 1 位になったときだけ発行される。
 * 同じ券で何度呼んでも同じコードを返す（通信が切れた時の再取得用）。別の人には渡らない。
 * コードは data/offer.sqlite の offer_codes から未使用のものを 1 件取り出し、利用済みにする。
 */
declare(strict_types=1);

require __DIR__ . '/lib/offer_db.php';

const CLAIM_TTL_SEC = 24 * 3600;  // 受け取り券の有効期限

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function respond(int $code, array $body): void {
    http_response_code($code);
    echo json_encode($body, JSON_UNESCAPED_UNICODE);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    respond(405, ['error' => 'method not allowed']);
}

$raw = file_get_contents('php://input', false, null, 0, 1025);
$req = is_string($raw) && strlen($raw) <= 1024 ? json_decode($raw, true) : null;
$claim = is_array($req) ? ($req['claim'] ?? '') : '';
if (!is_string($claim) || !preg_match('/^[0-9a-f]{32}$/', $claim)) respond(403, ['error' => 'invalid claim']);

try {
    $db = offer_db();
    $db->exec('BEGIN IMMEDIATE');   // 同時に来ても同じコードを 2 人に渡さない

    $st = $db->prepare('SELECT claim, code, strftime(\'%s\', created_at, \'utc\') AS created FROM offer_claims WHERE claim = ?');
    $st->execute([$claim]);
    $row = $st->fetch();
    if (!$row || time() - (int)$row['created'] > CLAIM_TTL_SEC) {
        $db->exec('ROLLBACK');
        respond(403, ['error' => 'invalid claim']);
    }
    if ($row['code'] !== null) {     // 受け取り済み → 同じコードを返す
        $db->exec('COMMIT');
        respond(200, ['code' => $row['code']]);
    }

    $code = $db->query('SELECT id, code FROM offer_codes WHERE used = 0 ORDER BY id LIMIT 1')->fetch();
    if (!$code) {
        $db->exec('COMMIT');
        respond(200, ['code' => null, 'soldOut' => true]);
    }
    $rankingId = $db->prepare('SELECT ranking_id FROM offer_claims WHERE claim = ?');
    $rankingId->execute([$claim]);
    $db->prepare('UPDATE offer_codes SET used = 1, used_at = datetime(\'now\', \'localtime\'), ranking_id = ? WHERE id = ?')
       ->execute([$rankingId->fetchColumn(), $code['id']]);
    $db->prepare('UPDATE offer_claims SET code = ? WHERE claim = ?')->execute([$code['code'], $claim]);
    $db->exec('COMMIT');
    respond(200, ['code' => $code['code']]);
} catch (Throwable $e) {
    if (isset($db) && $db->inTransaction()) $db->exec('ROLLBACK');
    error_log('fklvugb: ' . $e->getMessage());
    respond(500, ['error' => 'server error']);
}
