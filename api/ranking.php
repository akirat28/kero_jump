<?php
/**
 * ケロジャンプ ランキング API
 *
 *   GET  api/ranking.php  → {"ranking": [...上位100件...]}
 *   POST api/ranking.php  → 本文 {"name": "...", "score": 123}
 *                           → {"rank": 7, "id": "...", "ranking": [...]}
 *                              （100位に届かなければ rank は null）
 *
 * データは ../data/ranking.json に保存する（data/ は公開しないこと）。
 * PHP 7.4 以上。mbstring 必須、intl があれば名前を NFKC 正規化する。
 */
declare(strict_types=1);

const MAX_ENTRIES   = 100;           // 登録できる順位（1〜100位）
const NAME_MAX      = 12;            // 名前の最大文字数
const SCORE_MAX     = 1000000;       // 受け付けるスコアの上限(cm)
const POST_INTERVAL = 3.0;           // 同じ接続元からの連続登録を制限（秒）
const DEFAULT_NAME  = 'ななしさん';   // 名前が空のときに使う名前

$dataDir  = dirname(__DIR__) . '/data';
$dataFile = $dataDir . '/ranking.json';
$rateFile = $dataDir . '/ratelimit.json';
$lockFile = $dataDir . '/ranking.lock';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function respond(int $code, array $body): void {
    http_response_code($code);
    echo json_encode($body, JSON_UNESCAPED_UNICODE);
    exit;
}

function load_json(string $file): array {
    if (!is_file($file)) return [];
    $data = json_decode((string)file_get_contents($file), true);
    return is_array($data) ? $data : [];
}

function save_json(string $file, array $data): void {
    $tmp = $file . '.tmp';
    file_put_contents($tmp, json_encode($data, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
    rename($tmp, $file);
}

/** 高い順、同点なら先に登録した人が上 */
function sort_ranking(array &$entries): void {
    usort($entries, fn($a, $b) => [$b['score'], $a['time']] <=> [$a['score'], $b['time']]);
}

function public_list(array $entries): array {
    return array_map(fn($e) => [
        'id' => $e['id'], 'name' => $e['name'], 'score' => $e['score'], 'time' => $e['time'],
    ], $entries);
}

function clean_name($name): string {
    $name = is_string($name) ? $name : '';
    if (class_exists('Normalizer')) $name = Normalizer::normalize($name, Normalizer::FORM_KC) ?: '';
    $name = preg_replace('/\p{C}/u', '', $name) ?? '';   // 制御文字などを除去
    $name = trim($name);
    $name = mb_substr($name, 0, NAME_MAX);
    return $name !== '' ? $name : DEFAULT_NAME;
}

if (!is_dir($dataDir) && !mkdir($dataDir, 0775, true)) {
    respond(500, ['error' => 'data directory is not writable']);
}

// 同時アクセスでファイルが壊れないようロックする
$lock = fopen($lockFile, 'c');
if ($lock === false) respond(500, ['error' => 'lock failed']);

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'GET') {
    flock($lock, LOCK_SH);
    $entries = load_json($dataFile);
    flock($lock, LOCK_UN);
    sort_ranking($entries);
    respond(200, ['ranking' => public_list(array_slice($entries, 0, MAX_ENTRIES))]);
}

if ($method !== 'POST') {
    header('Allow: GET, POST');
    respond(405, ['error' => 'method not allowed']);
}

// ---- 登録 ----
$raw = file_get_contents('php://input', false, null, 0, 2049);
if ($raw === false || $raw === '' || strlen($raw) > 2048) respond(400, ['error' => 'bad request']);
$req = json_decode($raw, true);
if (!is_array($req) || !isset($req['score']) || !is_numeric($req['score'])) respond(400, ['error' => 'bad request']);
$score = (int)$req['score'];
if ($score <= 0 || $score > SCORE_MAX) respond(400, ['error' => 'invalid score']);

$ip  = $_SERVER['HTTP_CF_CONNECTING_IP'] ?? ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
$now = microtime(true);

flock($lock, LOCK_EX);

// 連続登録の制限
$rate = array_filter(load_json($rateFile), fn($t) => $now - $t < 60);
if (isset($rate[$ip]) && $now - $rate[$ip] < POST_INTERVAL) {
    flock($lock, LOCK_UN);
    respond(429, ['error' => 'too many requests']);
}
$rate[$ip] = $now;
save_json($rateFile, $rate);

$entries = load_json($dataFile);
sort_ranking($entries);
if (count($entries) >= MAX_ENTRIES && $score <= $entries[MAX_ENTRIES - 1]['score']) {
    flock($lock, LOCK_UN);
    respond(200, ['rank' => null, 'ranking' => public_list(array_slice($entries, 0, MAX_ENTRIES))]);
}

$entry = [
    'id'    => bin2hex(random_bytes(6)),
    'name'  => clean_name($req['name'] ?? ''),
    'score' => $score,
    'time'  => (int)round($now * 1000),
];
$entries[] = $entry;
sort_ranking($entries);
$entries = array_slice($entries, 0, MAX_ENTRIES);
save_json($dataFile, $entries);
flock($lock, LOCK_UN);

$rank = null;
foreach ($entries as $i => $e) {
    if ($e['id'] === $entry['id']) { $rank = $i + 1; break; }
}
respond(200, ['rank' => $rank, 'id' => $entry['id'], 'ranking' => public_list($entries)]);
