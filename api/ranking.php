<?php
/**
 * ケロジャンプ ランキング API
 *
 *   GET  api/ranking.php               → {"ranking": [...上位100件...]}
 *   POST api/ranking.php?action=start  → ゲーム開始時に呼ぶ。{"token": "..."} を返す
 *   POST api/ranking.php               → 本文 {"name": "...", "score": 123, "token": "..."}
 *                                        → {"rank": 7, "id": "...", "ranking": [...]}
 *                                           （100位に届かなければ rank は null）
 *
 * 改ざん対策（すべてサーバー側で判定する）
 *   - 登録には、ゲーム開始時にサーバーが発行したトークンが必要（推測できない乱数）
 *   - トークンは 1 回しか使えない（同じプレイで何度も登録できない）
 *   - 開始からの経過時間（サーバーの時計）で、物理的に届く高さを超える記録は拒否
 *   - トークンの有効期限、開始・登録の回数制限、スコア・名前の検証
 *   ※ ブラウザで動くゲームなので、時間をかけて正規の範囲内の記録を偽装することまでは
 *     防げない。おかしな記録は tools/ranking-admin.php で削除できる。
 *
 * データは ../data/ に保存する（data/ は公開しないこと）。
 * PHP 7.4 以上。mbstring 必須、intl があれば名前を NFKC 正規化する。
 */
declare(strict_types=1);

const MAX_ENTRIES     = 100;          // 登録できる順位（1〜100位）
const NAME_MAX        = 12;           // 名前の最大文字数
const SCORE_MAX       = 1000000;      // 受け付けるスコアの上限(cm)
const DEFAULT_NAME    = 'ななしさん';  // 名前が空のときに使う名前

// 1 秒あたりに登れる高さの上限(cm)。
// ジャンプで上昇している間の平均速度は「初速 ÷ 2」で、重力の強さ（アイテム）に関係なく一定。
// 初速 950、1 ジャンプ 225.6 単位 = 10cm なので 950 / 2 / 225.6 * 10 ≒ 21cm/秒。余裕を見て 25。
// ゲームの JUMP_VELOCITY・GRAVITY・CM_PER_JUMP を変えたらここも見直すこと。
const MAX_CM_PER_SEC  = 25.0;
const SCORE_GRACE_CM  = 30;           // 開始直後の誤差分
const TOKEN_TTL       = 3 * 3600;     // トークンの有効期限（秒）
const MAX_SESSIONS    = 20000;        // 保持する未使用トークンの上限
const START_PER_MIN   = 30;           // 同じ接続元からの開始（トークン発行）の上限 / 分
const POST_INTERVAL   = 3.0;          // 同じ接続元からの連続登録の間隔（秒）

$dataDir      = dirname(__DIR__) . '/data';
$dataFile     = $dataDir . '/ranking.json';
$sessionsFile = $dataDir . '/sessions.json';
$rateFile     = $dataDir . '/ratelimit.json';
$lockFile     = $dataDir . '/ranking.lock';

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

/** 接続元ごとの回数制限。$key ごとに直近 $window 秒の記録を残す */
function rate_hit(array &$rate, string $key, float $now, float $window): int {
    $list = array_values(array_filter($rate[$key] ?? [], fn($t) => $now - $t < $window));
    $list[] = $now;
    $rate[$key] = $list;
    return count($list);
}

function prune_rate(array $rate, float $now): array {
    foreach ($rate as $k => $list) {
        $list = array_values(array_filter((array)$list, fn($t) => $now - $t < 120));
        if ($list) $rate[$k] = $list; else unset($rate[$k]);
    }
    return $rate;
}

/** 接続元の識別用ハッシュ（サーバーごとの秘密の値を混ぜるので元の IP には戻せない） */
function ip_hash(string $ip, string $dataDir): string {
    $file = $dataDir . '/salt.key';
    if (!is_file($file)) file_put_contents($file, bin2hex(random_bytes(32)));
    return substr(hash_hmac('sha256', $ip, (string)file_get_contents($file)), 0, 16);
}

if (!is_dir($dataDir) && !mkdir($dataDir, 0775, true)) {
    respond(500, ['error' => 'data directory is not writable']);
}

// 同時アクセスでファイルが壊れないようロックする
$lock = fopen($lockFile, 'c');
if ($lock === false) respond(500, ['error' => 'lock failed']);

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $_GET['action'] ?? '';
$ip     = $_SERVER['HTTP_CF_CONNECTING_IP'] ?? ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
$now    = microtime(true);

// ---- 一覧 ----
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

// ---- ゲーム開始：トークン発行 ----
if ($action === 'start') {
    flock($lock, LOCK_EX);
    $rate = prune_rate(load_json($rateFile), $now);
    if (rate_hit($rate, 'start:' . $ip, $now, 60) > START_PER_MIN) {
        save_json($rateFile, $rate);
        flock($lock, LOCK_UN);
        respond(429, ['error' => 'too many requests']);
    }
    save_json($rateFile, $rate);

    $sessions = array_filter(load_json($sessionsFile), fn($s) => $now - ($s['t'] ?? 0) < TOKEN_TTL);
    if (count($sessions) >= MAX_SESSIONS) {            // 古いものから捨てる
        uasort($sessions, fn($a, $b) => $a['t'] <=> $b['t']);
        $sessions = array_slice($sessions, count($sessions) - MAX_SESSIONS + 1, null, true);
    }
    $token = bin2hex(random_bytes(16));
    $sessions[$token] = ['t' => $now];
    save_json($sessionsFile, $sessions);
    flock($lock, LOCK_UN);
    respond(200, ['token' => $token]);
}

if ($action !== '') respond(400, ['error' => 'bad request']);

// ---- 登録 ----
$raw = file_get_contents('php://input', false, null, 0, 2049);
if ($raw === false || $raw === '' || strlen($raw) > 2048) respond(400, ['error' => 'bad request']);
$req = json_decode($raw, true);
if (!is_array($req) || !isset($req['score']) || !is_int($req['score'])) respond(400, ['error' => 'bad request']);
$score = $req['score'];
if ($score <= 0 || $score > SCORE_MAX) respond(400, ['error' => 'invalid score']);
$token = $req['token'] ?? '';
if (!is_string($token) || !preg_match('/^[0-9a-f]{32}$/', $token)) respond(403, ['error' => 'invalid token']);

flock($lock, LOCK_EX);

$rate = prune_rate(load_json($rateFile), $now);
$last = $rate['post:' . $ip] ?? [];
if ($last && $now - max($last) < POST_INTERVAL) {
    flock($lock, LOCK_UN);
    respond(429, ['error' => 'too many requests']);
}
rate_hit($rate, 'post:' . $ip, $now, 60);
save_json($rateFile, $rate);

// トークンの確認（発行済み・期限内・未使用）。確認したら使用済みとして消す
$sessions = load_json($sessionsFile);
$session  = $sessions[$token] ?? null;
unset($sessions[$token]);
save_json($sessionsFile, $sessions);
if (!$session || $now - $session['t'] > TOKEN_TTL) {
    flock($lock, LOCK_UN);
    respond(403, ['error' => 'invalid token']);
}

// 経過時間に対して高すぎる記録は拒否（サーバーの時計で判定）
$elapsed = $now - (float)$session['t'];
if ($score > $elapsed * MAX_CM_PER_SEC + SCORE_GRACE_CM) {
    flock($lock, LOCK_UN);
    respond(422, ['error' => 'implausible score']);
}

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
    'ip'    => ip_hash($ip, $dataDir),   // 不正調査用（生の IP は保存しない。一覧には出さない）
    'play'  => (int)round($elapsed),     // 開始から登録までの秒数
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
// 1位になったらオファーコードの受け取り券を発行（コードは api/fklvugb.php で受け取る）
$offerClaim = null; $offerNote = null;
if ($rank === 1) {
    require_once __DIR__ . '/lib/offer_db.php';
    [$offerClaim, $offerNote] = offer_issue_claim($entry['id'], $score, $entry['ip']);
}
respond(200, ['rank' => $rank, 'id' => $entry['id'], 'ranking' => public_list($entries),
              'offerClaim' => $offerClaim, 'offerNote' => $offerNote]);
