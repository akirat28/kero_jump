<?php
/**
 * ランキングの管理ツール（サーバー上でコマンドとして実行する。Web からは使えない）
 *
 *   php tools/ranking-admin.php list               一覧（ID・名前・記録・プレイ秒数・接続元）
 *   php tools/ranking-admin.php delete <ID> [...]  指定した記録を削除
 *   php tools/ranking-admin.php delete-ip <接続元>  同じ接続元の記録をまとめて削除
 *   php tools/ranking-admin.php clear              全件削除
 *
 * 書き込みは Web と同じロックを取ってから行う。
 * 例） sudo -u www-data php /var/www/kero-jump/tools/ranking-admin.php list
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

$dataDir  = dirname(__DIR__) . '/data';
$dataFile = $dataDir . '/ranking.json';
$lock     = fopen($dataDir . '/ranking.lock', 'c');
flock($lock, LOCK_EX);

$entries = is_file($dataFile) ? (json_decode((string)file_get_contents($dataFile), true) ?: []) : [];
usort($entries, fn($a, $b) => [$b['score'], $a['time']] <=> [$a['score'], $b['time']]);

$save = function (array $list) use ($dataFile) {
    $tmp = $dataFile . '.tmp';
    file_put_contents($tmp, json_encode(array_values($list), JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
    rename($tmp, $dataFile);
};

$cmd  = $argv[1] ?? 'list';
$args = array_slice($argv, 2);

switch ($cmd) {
    case 'list':
        printf("%-4s %-12s %-14s %8s %7s  %-16s %s\n", '順位', 'ID', '名前', '記録cm', '秒数', '接続元', '登録日時');
        foreach ($entries as $i => $e) {
            printf("%-4d %-12s %-14s %8d %7s  %-16s %s\n", $i + 1, $e['id'], $e['name'], $e['score'],
                $e['play'] ?? '-', $e['ip'] ?? '-', date('Y-m-d H:i', intdiv((int)$e['time'], 1000)));
        }
        break;
    case 'delete':
        if (!$args) { fwrite(STDERR, "ID を指定してください\n"); exit(1); }
        $before = count($entries);
        $entries = array_filter($entries, fn($e) => !in_array($e['id'], $args, true));
        $save($entries);
        echo ($before - count($entries)) . " 件削除しました\n";
        break;
    case 'delete-ip':
        if (!$args) { fwrite(STDERR, "接続元（list の「接続元」列）を指定してください\n"); exit(1); }
        $before = count($entries);
        $entries = array_filter($entries, fn($e) => !in_array($e['ip'] ?? '', $args, true));
        $save($entries);
        echo ($before - count($entries)) . " 件削除しました\n";
        break;
    case 'clear':
        $save([]);
        echo "全件削除しました\n";
        break;
    default:
        fwrite(STDERR, "使い方: php tools/ranking-admin.php list|delete <ID>|delete-ip <接続元>|clear\n");
        exit(1);
}
flock($lock, LOCK_UN);
