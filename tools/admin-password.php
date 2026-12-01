<?php
/**
 * 管理画面のパスワードを設定・変更する（サーバー上でコマンドとして実行する）
 *
 *   php tools/admin-password.php
 *
 * 入力したパスワードはハッシュにして data/admin.json に保存する（平文は保存しない）。
 * 変更すると、ログイン中の管理画面はすべてログアウトされる。
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }

function ask(string $prompt): string {
    fwrite(STDOUT, $prompt);
    $tty = stream_isatty(STDIN);
    if ($tty) shell_exec('stty -echo');
    $v = rtrim((string)fgets(STDIN), "\r\n");
    if ($tty) { shell_exec('stty echo'); fwrite(STDOUT, "\n"); }
    return $v;
}

$p1 = ask('新しいパスワード（10文字以上）: ');
if (mb_strlen($p1) < 10) { fwrite(STDERR, "10文字以上にしてください\n"); exit(1); }
$p2 = ask('もう一度入力: ');
if (!hash_equals($p1, $p2)) { fwrite(STDERR, "一致しません\n"); exit(1); }

$dir  = dirname(__DIR__) . '/data';
$file = $dir . '/admin.json';
$json = json_encode(['hash' => password_hash($p1, PASSWORD_DEFAULT), 'updated' => date('c')], JSON_PRETTY_PRINT);

// 書き込めるか確認（data/ は Web サーバーのユーザーの持ち物なので、普通のユーザーでは書けないことがある）
$tmp = $file . '.tmp';
if (@file_put_contents($tmp, $json) === false || !@rename($tmp, $file)) {
    @unlink($tmp);
    $owner = function_exists('posix_getpwuid') ? (posix_getpwuid(fileowner($dir))['name'] ?? '?') : '?';
    fwrite(STDERR, "書き込めませんでした: {$file}\n");
    fwrite(STDERR, "data/ の持ち主（{$owner}）として実行してください。例:\n");
    fwrite(STDERR, "  sudo -u {$owner} php " . $argv[0] . "\n");
    exit(1);
}

// Web サーバー（PHP-FPM）が読めるよう、持ち主とグループを data/ と同じにする（root で実行した場合）
if (function_exists('posix_geteuid') && posix_geteuid() === 0) {
    @chown($file, fileowner($dir));
    @chgrp($file, filegroup($dir));
}
@chmod($file, 0640);
clearstatcache();

// 書いた内容を読み直して確認
$check = json_decode((string)@file_get_contents($file), true);
if (!is_array($check) || !password_verify($p1, (string)($check['hash'] ?? ''))) {
    fwrite(STDERR, "保存した内容を確認できませんでした: {$file}\n");
    exit(1);
}
$who = function_exists('posix_getpwuid') ? (posix_getpwuid(fileowner($file))['name'] ?? '?') : '?';
echo "管理画面のパスワードを設定しました（{$file} / 持ち主: {$who}）\n";
echo "ログイン中の管理画面はログアウトされます。\n";
