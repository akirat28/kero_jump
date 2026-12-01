<?php
/**
 * オファーコード用 SQLite データベース（data/offer.sqlite）の共通処理
 * ranking.php・fklvugb.php・tools/offer-admin.php から読み込んで使う。単体では何もしない。
 *
 * テーブル
 *   offer_codes   オファーコード本体
 *     id / code / used（利用済み 0 or 1）/ used_at / ranking_id / created_at
 *   offer_claims  1位を取った人に発行する「受け取り券」
 *     claim（推測できない乱数）/ ranking_id / score / ip / created_at / code（受け取ったコード）
 */
declare(strict_types=1);

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) { http_response_code(404); exit; }

const OFFER_ONE_PER_IP = false;  // true: 同じ接続元にはコードを 1 回だけ渡す / false: 1位を更新するたびに渡す

function offer_db(): PDO {
    static $pdo = null;
    if ($pdo) return $pdo;
    $file = dirname(__DIR__, 2) . '/data/offer.sqlite';
    $pdo = new PDO('sqlite:' . $file, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec('PRAGMA busy_timeout = 5000');
    $pdo->exec('PRAGMA journal_mode = WAL');
    $pdo->exec('CREATE TABLE IF NOT EXISTS offer_codes (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        code       TEXT    NOT NULL UNIQUE,
        used       INTEGER NOT NULL DEFAULT 0,      -- 利用済み（0: 未使用 / 1: 利用済み）
        used_at    TEXT,                            -- 利用済みになった日時
        ranking_id TEXT,                            -- 渡した相手のランキング記録 ID
        created_at TEXT    NOT NULL DEFAULT (datetime(\'now\', \'localtime\'))
    )');
    $pdo->exec('CREATE TABLE IF NOT EXISTS offer_claims (
        claim      TEXT    PRIMARY KEY,
        ranking_id TEXT    NOT NULL,
        score      INTEGER NOT NULL,
        ip         TEXT    NOT NULL,
        created_at TEXT    NOT NULL DEFAULT (datetime(\'now\', \'localtime\')),
        code       TEXT                             -- 受け取ったコード（未受け取りなら NULL）
    )');
    return $pdo;
}

/**
 * 1位の登録時に呼ぶ。受け取り券を発行して返す。
 * 渡せない場合は券を null にし、理由（soldout: 配布終了 / already: この接続元は受け取り済み / error）を返す。
 * @return array{0: ?string, 1: ?string}
 */
function offer_issue_claim(string $rankingId, int $score, string $ipHash): array {
    try {
        $db = offer_db();
        $left = (int)$db->query('SELECT COUNT(*) FROM offer_codes WHERE used = 0')->fetchColumn();
        if ($left === 0) return [null, 'soldout'];
        if (OFFER_ONE_PER_IP) {
            $st = $db->prepare('SELECT 1 FROM offer_claims WHERE ip = ? AND code IS NOT NULL LIMIT 1');
            $st->execute([$ipHash]);
            if ($st->fetchColumn()) return [null, 'already'];
        }
        $claim = bin2hex(random_bytes(16));
        $db->prepare('INSERT INTO offer_claims (claim, ranking_id, score, ip) VALUES (?, ?, ?, ?)')
           ->execute([$claim, $rankingId, $score, $ipHash]);
        return [$claim, null];
    } catch (Throwable $e) {
        error_log('offer_issue_claim: ' . $e->getMessage());
        return [null, 'error'];
    }
}
