<?php
/**
 * オファーコードの管理ツール（サーバー上でコマンドとして実行する。Web からは使えない）
 *
 *   php tools/offer-admin.php import <ファイル>   1 行 1 コードのファイルを登録（重複は無視）
 *   php tools/offer-admin.php status             件数（全体・未使用・利用済み）
 *   php tools/offer-admin.php list [used|unused] コード一覧
 *   php tools/offer-admin.php reset <コード>      利用済みを未使用に戻す
 *
 * 例） sudo -u www-data php /var/www/kero-jump/tools/offer-admin.php status
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require dirname(__DIR__) . '/api/lib/offer_db.php';

$db   = offer_db();
$cmd  = $argv[1] ?? 'status';
$arg  = $argv[2] ?? '';

switch ($cmd) {
    case 'import':
        if ($arg === '' || !is_file($arg)) { fwrite(STDERR, "ファイルを指定してください\n"); exit(1); }
        $lines = preg_split('/\R/', (string)file_get_contents($arg));
        $ins = $db->prepare('INSERT OR IGNORE INTO offer_codes (code) VALUES (?)');
        $added = 0; $bad = 0;
        $db->beginTransaction();
        foreach ($lines as $line) {
            $code = strtoupper(trim($line));
            if ($code === '') continue;
            if (!preg_match('/^[A-Z0-9]{6,64}$/', $code)) { $bad++; fwrite(STDERR, "形式が不正なため無視: $code\n"); continue; }
            $ins->execute([$code]);
            $added += $ins->rowCount();
        }
        $db->commit();
        echo "{$added} 件登録しました" . ($bad ? "（{$bad} 件は形式不正で無視）" : '') . "\n";
        // fallthrough して件数を表示
    case 'status':
        $r = $db->query('SELECT COUNT(*) AS total, SUM(used = 0) AS unused, SUM(used = 1) AS used FROM offer_codes')->fetch();
        printf("全体 %d 件 / 未使用 %d 件 / 利用済み %d 件\n", $r['total'], $r['unused'] ?? 0, $r['used'] ?? 0);
        break;
    case 'list':
        $where = $arg === 'used' ? 'WHERE used = 1' : ($arg === 'unused' ? 'WHERE used = 0' : '');
        printf("%-4s %-20s %-6s %-19s %s\n", 'ID', 'コード', '利用済', '利用日時', 'ランキングID');
        foreach ($db->query("SELECT * FROM offer_codes $where ORDER BY id") as $r) {
            printf("%-4d %-20s %-6s %-19s %s\n", $r['id'], $r['code'], $r['used'] ? 'はい' : '-', $r['used_at'] ?? '-', $r['ranking_id'] ?? '-');
        }
        break;
    case 'reset':
        $st = $db->prepare('UPDATE offer_codes SET used = 0, used_at = NULL, ranking_id = NULL WHERE code = ?');
        $st->execute([strtoupper($arg)]);
        echo $st->rowCount() ? "未使用に戻しました\n" : "見つかりません\n";
        break;
    default:
        fwrite(STDERR, "使い方: php tools/offer-admin.php import <ファイル>|status|list [used|unused]|reset <コード>\n");
        exit(1);
}
