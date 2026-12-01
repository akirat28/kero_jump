<?php
/**
 * ケロジャンプ 管理画面（パスワード必須）
 *
 *   ランキング   : 一覧・名前と記録の編集・削除・全削除
 *   オファーコード: 発行状況（件数・一覧）・追加・削除・未使用に戻す
 *
 * パスワードはサーバー上で設定する（ハッシュだけを data/admin.json に保存）:
 *   php tools/admin-password.php
 * 未設定のあいだは誰もログインできない。
 */
declare(strict_types=1);

require dirname(__DIR__) . '/api/lib/offer_db.php';

const SESSION_IDLE_SEC   = 30 * 60;   // 何もしないとこの秒数でログアウト
const LOGIN_MAX_FAILS    = 5;         // この回数失敗すると…
const LOGIN_LOCK_SEC     = 15 * 60;   // …この秒数ログインできない（接続元ごと）
const NAME_MAX           = 12;

$root      = dirname(__DIR__);
$dataDir   = $root . '/data';
$authFile  = $dataDir . '/admin.json';
$failFile  = $dataDir . '/admin_login.json';
$rankFile  = $dataDir . '/ranking.json';
$rankLock  = $dataDir . '/ranking.lock';

// ---- セキュリティ用ヘッダー ----
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
header('X-Frame-Options: DENY');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header("Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'");
header('X-Robots-Tag: noindex, nofollow');

$https = (($_SERVER['HTTPS'] ?? '') !== '' && $_SERVER['HTTPS'] !== 'off')
      || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https')
      || (($_SERVER['HTTP_CF_VISITOR'] ?? '') !== '' && str_contains($_SERVER['HTTP_CF_VISITOR'], 'https'));
session_name('kj_admin');
session_set_cookie_params(['lifetime' => 0, 'path' => '/admin', 'secure' => $https, 'httponly' => true, 'samesite' => 'Strict']);
session_start();

$self = strtok($_SERVER['REQUEST_URI'] ?? '/admin/', '?') ?: '/admin/';
$ip   = $_SERVER['HTTP_CF_CONNECTING_IP'] ?? ($_SERVER['REMOTE_ADDR'] ?? 'unknown');

function h($s): string { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); }
function load_json(string $f): array { $d = is_file($f) ? json_decode((string)file_get_contents($f), true) : null; return is_array($d) ? $d : []; }
function save_json(string $f, array $d): void { $t = $f . '.tmp'; file_put_contents($t, json_encode($d, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT)); rename($t, $f); }
function redirect(string $to): void { header('Location: ' . $to, true, 303); exit; }
function flash(string $msg, string $type = 'ok'): void { $_SESSION['flash'] = [$type, $msg]; }
function sort_ranking(array &$e): void { usort($e, fn($a, $b) => [$b['score'], $a['time']] <=> [$a['score'], $b['time']]); }

/** ランキングを読み書きする（ゲームの API と同じロックを使う） */
function with_ranking(callable $fn): void {
    global $rankFile, $rankLock;
    $lock = fopen($rankLock, 'c');
    flock($lock, LOCK_EX);
    $entries = load_json($rankFile);
    sort_ranking($entries);
    $out = $fn($entries);
    if (is_array($out)) { sort_ranking($out); save_json($rankFile, array_values($out)); }
    flock($lock, LOCK_UN);
}

$auth = load_json($authFile);
$configured = isset($auth['hash']) && is_string($auth['hash']) && $auth['hash'] !== '';

// ---- ログイン状態 ----
$loggedIn = !empty($_SESSION['admin']) && (time() - ($_SESSION['last'] ?? 0)) < SESSION_IDLE_SEC
         && ($_SESSION['auth_ver'] ?? '') === ($auth['updated'] ?? '');
if (!$loggedIn && !empty($_SESSION['admin'])) { $_SESSION = []; session_regenerate_id(true); }
if ($loggedIn) $_SESSION['last'] = time();
if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(32));
$csrf = $_SESSION['csrf'];

// ---- POST 処理 ----
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!hash_equals($csrf, (string)($_POST['csrf'] ?? ''))) { http_response_code(400); exit('不正なリクエストです。ページを開き直してください。'); }
    $action = (string)($_POST['action'] ?? '');
    $tab = (string)($_POST['tab'] ?? 'ranking');

    if ($action === 'login') {
        $fails = array_filter(load_json($failFile), fn($t) => time() - (int)$t < LOGIN_LOCK_SEC);
        $myFails = array_filter($fails, fn($t, $k) => str_starts_with((string)$k, $ip . '#'), ARRAY_FILTER_USE_BOTH);
        if (count($myFails) >= LOGIN_MAX_FAILS) { flash('ログインに続けて失敗したため、しばらくログインできません。', 'err'); redirect($self); }
        if ($configured && password_verify((string)($_POST['password'] ?? ''), $auth['hash'])) {
            session_regenerate_id(true);
            $_SESSION['admin'] = true; $_SESSION['last'] = time(); $_SESSION['auth_ver'] = $auth['updated'] ?? '';
            $_SESSION['csrf'] = bin2hex(random_bytes(32));
            foreach (array_keys($myFails) as $k) unset($fails[$k]);
            save_json($failFile, $fails);
            redirect($self);
        }
        $fails[$ip . '#' . bin2hex(random_bytes(4))] = time();
        save_json($failFile, $fails);
        usleep(800000);   // 総当たり対策
        flash('パスワードが違います。', 'err');
        redirect($self);
    }

    if (!$loggedIn) redirect($self);

    switch ($action) {
        case 'logout':
            $_SESSION = []; session_regenerate_id(true); session_destroy();
            redirect($self);

        // ---------- ランキング ----------
        case 'rank_update':
            $id = (string)($_POST['id'] ?? '');
            $name = trim(preg_replace('/\p{C}/u', '', (string)($_POST['name'] ?? '')) ?? '');
            $name = mb_substr($name, 0, NAME_MAX);
            $score = filter_var($_POST['score'] ?? '', FILTER_VALIDATE_INT, ['options' => ['min_range' => 0, 'max_range' => 1000000]]);
            if ($name === '' || $score === false) { flash('名前と記録（0以上の整数）を正しく入力してください。', 'err'); break; }
            $found = false;
            with_ranking(function (array $e) use ($id, $name, $score, &$found) {
                foreach ($e as &$r) if ($r['id'] === $id) { $r['name'] = $name; $r['score'] = $score; $found = true; }
                return $found ? $e : null;
            });
            flash($found ? "「{$name}」の記録を更新しました。" : '対象の記録が見つかりません。', $found ? 'ok' : 'err');
            break;
        case 'rank_delete':
            $id = (string)($_POST['id'] ?? '');
            $n = 0;
            with_ranking(function (array $e) use ($id, &$n) {
                $kept = array_filter($e, fn($r) => $r['id'] !== $id);
                $n = count($e) - count($kept);
                return $n ? $kept : null;
            });
            flash($n ? '記録を削除しました。' : '対象の記録が見つかりません。', $n ? 'ok' : 'err');
            break;
        case 'rank_clear':
            if (($_POST['confirm'] ?? '') !== 'DELETE') { flash('全削除するには確認欄に DELETE と入力してください。', 'err'); break; }
            with_ranking(fn(array $e) => []);
            flash('ランキングを全件削除しました。');
            break;

        // ---------- オファーコード ----------
        case 'offer_add':
            $lines = preg_split('/[\s,]+/', strtoupper((string)($_POST['codes'] ?? ''))) ?: [];
            $db = offer_db();
            $ins = $db->prepare('INSERT OR IGNORE INTO offer_codes (code) VALUES (?)');
            $added = 0; $dup = 0; $bad = [];
            $db->beginTransaction();
            foreach ($lines as $c) {
                if ($c === '') continue;
                if (!preg_match('/^[A-Z0-9]{6,64}$/', $c)) { $bad[] = $c; continue; }
                $ins->execute([$c]);
                $ins->rowCount() ? $added++ : $dup++;
            }
            $db->commit();
            $msg = "{$added} 件追加しました。" . ($dup ? "（{$dup} 件は登録済みのため無視）" : '');
            if ($bad) $msg .= ' 形式が不正なため無視: ' . implode(', ', array_slice($bad, 0, 5)) . (count($bad) > 5 ? ' ほか' : '');
            flash($msg, $bad ? 'err' : 'ok');
            break;
        case 'offer_delete':
            $st = offer_db()->prepare('DELETE FROM offer_codes WHERE id = ?');
            $st->execute([(int)($_POST['id'] ?? 0)]);
            flash($st->rowCount() ? 'コードを削除しました。' : '対象のコードが見つかりません。', $st->rowCount() ? 'ok' : 'err');
            break;
        case 'offer_delete_unused':
            if (($_POST['confirm'] ?? '') !== 'DELETE') { flash('未使用コードを全削除するには確認欄に DELETE と入力してください。', 'err'); break; }
            $n = offer_db()->exec('DELETE FROM offer_codes WHERE used = 0');
            flash("未使用のコードを {$n} 件削除しました。");
            break;
        case 'offer_reset':
            $st = offer_db()->prepare('UPDATE offer_codes SET used = 0, used_at = NULL, ranking_id = NULL WHERE id = ?');
            $st->execute([(int)($_POST['id'] ?? 0)]);
            flash($st->rowCount() ? 'コードを未使用に戻しました。' : '対象のコードが見つかりません。', $st->rowCount() ? 'ok' : 'err');
            break;
        case 'offer_mark_used':
            $st = offer_db()->prepare("UPDATE offer_codes SET used = 1, used_at = datetime('now','localtime') WHERE id = ? AND used = 0");
            $st->execute([(int)($_POST['id'] ?? 0)]);
            flash($st->rowCount() ? 'コードを利用済みにしました。' : '対象のコードが見つかりません。', $st->rowCount() ? 'ok' : 'err');
            break;
    }
    redirect($self . '?tab=' . urlencode($tab));
}

// ---- 表示 ----
$flash = $_SESSION['flash'] ?? null; unset($_SESSION['flash']);
$tab = ($_GET['tab'] ?? 'ranking') === 'offer' ? 'offer' : 'ranking';
$filter = in_array($_GET['f'] ?? '', ['used', 'unused'], true) ? $_GET['f'] : 'all';

function csrf_field(): string { global $csrf; return '<input type="hidden" name="csrf" value="' . h($csrf) . '">'; }
function tab_field(string $t): string { return '<input type="hidden" name="tab" value="' . h($t) . '">'; }
?><!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>ケロジャンプ 管理画面</title>
<style>
  :root { --bg: #f4f7f2; --card: #fff; --ink: #1f2a1c; --sub: #5c6b57; --line: #dfe6da; --main: #2f8a3a; --danger: #c62828; --warn: #f5c518; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 14px/1.6 system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif; }
  header { background: var(--main); color: #fff; padding: 12px 16px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  header h1 { margin: 0; font-size: 17px; }
  main { max-width: 1000px; margin: 0 auto; padding: 16px; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 16px; margin-bottom: 16px; }
  .card h2 { margin: 0 0 10px; font-size: 16px; }
  .tabs { display: flex; gap: 6px; margin-bottom: 16px; }
  .tabs a { padding: 8px 16px; border-radius: 999px; text-decoration: none; color: var(--ink); background: #e6ede2; font-weight: 700; }
  .tabs a.on { background: var(--main); color: #fff; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 6px 8px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: middle; }
  th { font-size: 12px; color: var(--sub); white-space: nowrap; }
  td.num { text-align: right; font-variant-numeric: tabular-nums; }
  .mono { font-family: ui-monospace, Menlo, Consolas, monospace; }
  .muted { color: var(--sub); font-size: 12px; }
  input[type=text], input[type=number], input[type=password], textarea { font: inherit; padding: 6px 8px; border: 1px solid #c9d3c4; border-radius: 8px; background: #fff; color: var(--ink); }
  input.name { width: 9.5em; } input.score { width: 6.5em; }
  textarea { width: 100%; min-height: 120px; font-family: ui-monospace, Menlo, Consolas, monospace; }
  button { font: inherit; font-weight: 700; border: none; border-radius: 8px; padding: 6px 12px; cursor: pointer; background: var(--main); color: #fff; }
  button.ghost { background: #e6ede2; color: var(--ink); }
  button.danger { background: var(--danger); }
  form.inline { display: inline-flex; gap: 6px; align-items: center; margin: 0; }
  .flash { padding: 10px 14px; border-radius: 10px; margin-bottom: 16px; font-weight: 700; }
  .flash.ok { background: #e3f5e1; color: #1d5e25; } .flash.err { background: #fde4e4; color: #8e1c1c; }
  .stats { display: flex; gap: 12px; flex-wrap: wrap; }
  .stat { flex: 1; min-width: 120px; background: #f0f5ed; border-radius: 10px; padding: 10px 14px; }
  .stat b { display: block; font-size: 26px; }
  .bar { height: 10px; border-radius: 5px; background: #e6ede2; overflow: hidden; margin-top: 10px; }
  .bar span { display: block; height: 100%; background: var(--main); }
  .badge { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 12px; font-weight: 700; }
  .badge.used { background: #ffe9b3; color: #7a5300; } .badge.unused { background: #e3f5e1; color: #1d5e25; }
  .filters a { margin-right: 10px; }
  .login { max-width: 360px; margin: 10vh auto; }
  .login input { width: 100%; margin: 8px 0 12px; }
  .scroll { overflow-x: auto; }
  .danger-zone { border-color: #f3c4c4; }
</style>
</head>
<body>
<header>
  <h1>ケロジャンプ 管理画面</h1>
  <?php if ($loggedIn): ?>
  <form method="post" class="inline"><?= csrf_field() ?><input type="hidden" name="action" value="logout"><button class="ghost">ログアウト</button></form>
  <?php endif; ?>
</header>
<main>
<?php if ($flash): ?><div class="flash <?= h($flash[0]) ?>"><?= h($flash[1]) ?></div><?php endif; ?>

<?php if (!$loggedIn): ?>
  <div class="card login">
    <h2>ログイン</h2>
    <?php if (!$configured && is_file($authFile) && !is_readable($authFile)): ?>
      <p>パスワードのファイル（data/admin.json）を Web サーバーが読めません。サーバーで次を実行してください。</p>
      <p class="mono">sudo chown www-data:www-data data/admin.json</p>
    <?php elseif (!$configured): ?>
      <p>管理画面のパスワードがまだ設定されていません。サーバーで次のコマンドを実行して設定してください。</p>
      <p class="mono">sudo -u www-data php tools/admin-password.php</p>
    <?php else: ?>
      <form method="post">
        <?= csrf_field() ?><input type="hidden" name="action" value="login">
        <label>パスワード<input type="password" name="password" autocomplete="current-password" required autofocus></label>
        <button>ログイン</button>
      </form>
    <?php endif; ?>
  </div>
<?php else: ?>

  <nav class="tabs">
    <a href="?tab=ranking" class="<?= $tab === 'ranking' ? 'on' : '' ?>">ランキング</a>
    <a href="?tab=offer" class="<?= $tab === 'offer' ? 'on' : '' ?>">オファーコード</a>
  </nav>

<?php if ($tab === 'ranking'):
    $entries = load_json($rankFile); sort_ranking($entries); ?>
  <div class="card">
    <h2>ランキング（<?= count($entries) ?> 件）</h2>
    <p class="muted">名前・記録を書き換えて「保存」。記録を変えると順位は自動で並び替わります。</p>
    <div class="scroll"><table>
      <tr><th>順位</th><th>名前 / 記録(cm)</th><th>プレイ秒数</th><th>接続元</th><th>登録日時</th><th></th></tr>
      <?php foreach ($entries as $i => $e): $fid = 'r' . h($e['id']); ?>
      <tr>
        <td class="num"><?= $i + 1 ?></td>
        <td>
          <form method="post" class="inline" id="<?= $fid ?>"><?= csrf_field() ?><?= tab_field('ranking') ?>
            <input type="hidden" name="action" value="rank_update"><input type="hidden" name="id" value="<?= h($e['id']) ?>">
            <input class="name" type="text" name="name" value="<?= h($e['name']) ?>" maxlength="<?= NAME_MAX ?>" required>
            <input class="score" type="number" name="score" value="<?= (int)$e['score'] ?>" min="0" max="1000000" required>
            <button>保存</button>
          </form>
        </td>
        <td class="num"><?= h($e['play'] ?? '-') ?></td>
        <td class="mono muted"><?= h($e['ip'] ?? '-') ?></td>
        <td class="muted"><?= h(date('Y-m-d H:i', intdiv((int)$e['time'], 1000))) ?></td>
        <td>
          <form method="post" class="inline" onsubmit="return confirm('この記録を削除しますか？')"><?= csrf_field() ?><?= tab_field('ranking') ?>
            <input type="hidden" name="action" value="rank_delete"><input type="hidden" name="id" value="<?= h($e['id']) ?>">
            <button class="danger">削除</button>
          </form>
        </td>
      </tr>
      <?php endforeach; ?>
      <?php if (!$entries): ?><tr><td colspan="6" class="muted">まだ記録がありません。</td></tr><?php endif; ?>
    </table></div>
  </div>
  <div class="card danger-zone">
    <h2>ランキングを全件削除</h2>
    <form method="post" class="inline" onsubmit="return confirm('ランキングを全件削除します。元に戻せません。よろしいですか？')"><?= csrf_field() ?><?= tab_field('ranking') ?>
      <input type="hidden" name="action" value="rank_clear">
      <input type="text" name="confirm" placeholder="DELETE と入力" autocomplete="off">
      <button class="danger">全件削除</button>
    </form>
  </div>

<?php else:
  try {
    if (!in_array('sqlite', PDO::getAvailableDrivers(), true)) throw new RuntimeException('no_driver');
    $db = offer_db();
    $st = $db->query('SELECT COUNT(*) AS total, COALESCE(SUM(used = 1), 0) AS used FROM offer_codes')->fetch();
    $total = (int)$st['total']; $used = (int)$st['used']; $unused = $total - $used;
    $where = $filter === 'used' ? 'WHERE c.used = 1' : ($filter === 'unused' ? 'WHERE c.used = 0' : '');
    $rows = $db->query("SELECT c.*, (SELECT score FROM offer_claims k WHERE k.code = c.code LIMIT 1) AS score
                        FROM offer_codes c $where ORDER BY c.used DESC, c.used_at DESC, c.id")->fetchAll(); ?>
  <div class="card">
    <h2>発行状況</h2>
    <div class="stats">
      <div class="stat">登録済み<b><?= $total ?></b></div>
      <div class="stat">発行済み（利用済み）<b><?= $used ?></b></div>
      <div class="stat">残り（未使用）<b><?= $unused ?></b></div>
    </div>
    <div class="bar"><span style="width: <?= $total ? round($used / $total * 100, 1) : 0 ?>%"></span></div>
  </div>

  <div class="card">
    <h2>コードを追加</h2>
    <form method="post"><?= csrf_field() ?><?= tab_field('offer') ?>
      <input type="hidden" name="action" value="offer_add">
      <textarea name="codes" placeholder="1行に1コード（スペース・カンマ区切りも可）" required></textarea>
      <p><button>追加する</button> <span class="muted">登録済みのコードは無視されます。</span></p>
    </form>
  </div>

  <div class="card">
    <h2>コード一覧</h2>
    <p class="filters">
      <a href="?tab=offer&amp;f=all"><?= $filter === 'all' ? '<b>すべて</b>' : 'すべて' ?></a>
      <a href="?tab=offer&amp;f=used"><?= $filter === 'used' ? '<b>利用済み</b>' : '利用済み' ?></a>
      <a href="?tab=offer&amp;f=unused"><?= $filter === 'unused' ? '<b>未使用</b>' : '未使用' ?></a>
    </p>
    <div class="scroll"><table>
      <tr><th>ID</th><th>コード</th><th>状態</th><th>利用日時</th><th>渡した記録</th><th></th></tr>
      <?php foreach ($rows as $r): ?>
      <tr>
        <td class="num"><?= (int)$r['id'] ?></td>
        <td class="mono"><?= h($r['code']) ?></td>
        <td><?= $r['used'] ? '<span class="badge used">利用済み</span>' : '<span class="badge unused">未使用</span>' ?></td>
        <td class="muted"><?= h($r['used_at'] ?? '-') ?></td>
        <td class="muted mono"><?= h($r['ranking_id'] ?? '-') ?><?= $r['score'] !== null ? ' / ' . (int)$r['score'] . 'cm' : '' ?></td>
        <td style="white-space:nowrap">
          <?php if ($r['used']): ?>
          <form method="post" class="inline" onsubmit="return confirm('このコードを未使用に戻しますか？')"><?= csrf_field() ?><?= tab_field('offer') ?>
            <input type="hidden" name="action" value="offer_reset"><input type="hidden" name="id" value="<?= (int)$r['id'] ?>"><button class="ghost">未使用に戻す</button></form>
          <?php else: ?>
          <form method="post" class="inline" onsubmit="return confirm('このコードを利用済みにしますか？（配布対象から外れます）')"><?= csrf_field() ?><?= tab_field('offer') ?>
            <input type="hidden" name="action" value="offer_mark_used"><input type="hidden" name="id" value="<?= (int)$r['id'] ?>"><button class="ghost">利用済みにする</button></form>
          <?php endif; ?>
          <form method="post" class="inline" onsubmit="return confirm('このコードを削除しますか？')"><?= csrf_field() ?><?= tab_field('offer') ?>
            <input type="hidden" name="action" value="offer_delete"><input type="hidden" name="id" value="<?= (int)$r['id'] ?>"><button class="danger">削除</button></form>
        </td>
      </tr>
      <?php endforeach; ?>
      <?php if (!$rows): ?><tr><td colspan="6" class="muted">該当するコードはありません。</td></tr><?php endif; ?>
    </table></div>
  </div>

  <div class="card danger-zone">
    <h2>未使用のコードを全件削除</h2>
    <form method="post" class="inline" onsubmit="return confirm('未使用のコードをすべて削除します。よろしいですか？')"><?= csrf_field() ?><?= tab_field('offer') ?>
      <input type="hidden" name="action" value="offer_delete_unused">
      <input type="text" name="confirm" placeholder="DELETE と入力" autocomplete="off">
      <button class="danger">未使用を全件削除</button>
    </form>
  </div>
<?php
  } catch (Throwable $e) {
    error_log('admin offer tab: ' . $e->getMessage());
    $m = $e->getMessage();
    if ($m === 'no_driver' || stripos($m, 'could not find driver') !== false) {
      $why = 'PHP の SQLite 拡張が入っていません。サーバーで次を実行してください。';
      $cmd = 'sudo apt install php' . PHP_MAJOR_VERSION . '.' . PHP_MINOR_VERSION . '-sqlite3 && sudo systemctl restart php' . PHP_MAJOR_VERSION . '.' . PHP_MINOR_VERSION . '-fpm';
    } elseif (stripos($m, 'unable to open') !== false || stripos($m, 'readonly') !== false) {
      $why = 'データベース（data/offer.sqlite）を開けないか、書き込めません。data/ の持ち主を Web サーバーにしてください。';
      $cmd = 'sudo chown -R www-data:www-data ' . $dataDir;
    } else {
      $why = 'オファーコードのデータベースでエラーが起きました: ' . $m;
      $cmd = 'sudo tail -n 20 /var/log/nginx/error.log';
    }
?>
  <div class="card">
    <h2>オファーコードを表示できません</h2>
    <div class="flash err"><?= h($why) ?></div>
    <p class="mono"><?= h($cmd) ?></p>
  </div>
<?php } ?>
<?php endif; ?>
<?php endif; ?>
</main>
</body>
</html>
