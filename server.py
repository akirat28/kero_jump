#!/usr/bin/env python3
"""ケロジャンプ用の小さなサーバー（標準ライブラリのみ）

- GET  /              → index.html を返す（それ以外のファイルは公開しない）
- GET  /api/ranking   → ランキング上位 100 件
- POST /api/ranking   → {"name": "...", "score": 123} を登録し、順位を返す

使い方:  python3 server.py [ポート番号]   （既定 8787、127.0.0.1 のみで待ち受け）
"""
import json
import os
import sys
import threading
import time
import unicodedata
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
INDEX = os.path.join(ROOT, "index.html")
DATA = os.path.join(ROOT, "ranking.json")
MAX_ENTRIES = 100
NAME_MAX = 12
SCORE_MAX = 1_000_000
POST_INTERVAL = 3.0  # 同じ接続元からの連続登録を制限（秒）

lock = threading.Lock()
last_post = {}


def load():
    try:
        with open(DATA, encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, list) else []
    except (OSError, ValueError):
        return []


def save(entries):
    tmp = DATA + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(entries, f, ensure_ascii=False, indent=1)
    os.replace(tmp, DATA)


def sort_key(e):
    return (-e["score"], e["time"])  # 高い順、同点なら先に登録した人が上


def clean_name(name):
    name = unicodedata.normalize("NFKC", str(name))
    name = "".join(ch for ch in name if unicodedata.category(ch)[0] != "C").strip()
    return name[:NAME_MAX] or "ななしさん"


def public(entries):
    return [{"id": e["id"], "name": e["name"], "score": e["score"], "time": e["time"]} for e in entries]


class Handler(BaseHTTPRequestHandler):
    server_version = "KeroJump/1.0"

    def log_message(self, fmt, *args):
        sys.stderr.write("%s %s\n" % (self.log_date_time_string(), fmt % args))

    def client_ip(self):
        return self.headers.get("CF-Connecting-IP") or self.client_address[0]

    def send_json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path in ("/", "/index.html"):
            try:
                with open(INDEX, "rb") as f:
                    body = f.read()
            except OSError:
                return self.send_error(500)
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        elif path == "/api/ranking":
            with lock:
                entries = load()
            self.send_json(200, {"ranking": public(entries)})
        else:
            self.send_error(404)

    def do_POST(self):
        if self.path.split("?", 1)[0] != "/api/ranking":
            return self.send_error(404)
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0 or length > 2048:
            return self.send_json(400, {"error": "bad request"})
        try:
            req = json.loads(self.rfile.read(length).decode("utf-8"))
            score = int(req.get("score"))
        except (ValueError, TypeError, AttributeError):
            return self.send_json(400, {"error": "bad request"})
        if not (0 < score <= SCORE_MAX):
            return self.send_json(400, {"error": "invalid score"})

        ip = self.client_ip()
        now = time.time()
        with lock:
            if now - last_post.get(ip, 0) < POST_INTERVAL:
                return self.send_json(429, {"error": "too many requests"})
            last_post[ip] = now
            entries = load()
            entries.sort(key=sort_key)
            if len(entries) >= MAX_ENTRIES and score <= entries[-1]["score"]:
                return self.send_json(200, {"rank": None, "ranking": public(entries)})
            entry = {"id": uuid.uuid4().hex[:12], "name": clean_name(req.get("name", "")),
                     "score": score, "time": int(now * 1000)}
            entries.append(entry)
            entries.sort(key=sort_key)
            entries = entries[:MAX_ENTRIES]
            save(entries)
            rank = next(i + 1 for i, e in enumerate(entries) if e["id"] == entry["id"])
        self.send_json(200, {"rank": rank, "id": entry["id"], "ranking": public(entries)})


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8787
    print(f"ケロジャンプ: http://127.0.0.1:{port}/", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
