<?php
/**
 * PHP 組み込みサーバー用のルーター（ローカル確認・Cloudflare Tunnel 用）
 *
 *   php -S 127.0.0.1:8787 router.php
 *
 * 公開するのは index.html とランキング API だけ。
 * data/ や .git などほかのファイルは 404 にする。
 * （Apache などで公開する場合はこのファイルは不要。data/.htaccess で data/ を非公開にする）
 */
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

if ($path === '/' || $path === '/index.html') {
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-cache');
    readfile(__DIR__ . '/index.html');
    return true;
}
if ($path === '/api/ranking.php' || $path === '/api/ranking') {
    require __DIR__ . '/api/ranking.php';
    return true;
}
http_response_code(404);
header('Content-Type: text/plain; charset=utf-8');
echo "Not Found\n";
return true;
