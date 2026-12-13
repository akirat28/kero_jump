'use strict';

window.GA_MEASUREMENT_ID = 'G-XR4W7HZNXE';
  (function () {
    var id = window.GA_MEASUREMENT_ID;
    if (!/^G-[A-Z0-9]+$/.test(id) || id === 'G-XXXXXXXXXX' || location.protocol === 'file:') return;
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(id);
    document.head.appendChild(s);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { dataLayer.push(arguments); };
    gtag('js', new Date());
    gtag('config', id);
  })();

/* =====================================================================
 *  調整用の定数（単位：ワールド座標。画面の横幅 = WORLD_WIDTH）
 * ===================================================================== */
const WORLD_WIDTH        = 400;    // 画面横幅のワールド単位（この幅に合わせて拡大縮小）
const GRAVITY            = 2000;   // 重力加速度 [単位/s²]
const JUMP_VELOCITY      = 950;    // ジャンプの上向き初速 [単位/s]
const MOVE_SPEED         = 320;    // 左右移動の最高速度 [単位/s]
const MOVE_RESPONSE      = 10;     // 左右速度の追従の速さ（大きいほどキビキビ）
const TILT_MAX_ANGLE     = 25;     // この角度(度)傾けると最高速度
const TILT_DEADZONE      = 2;      // この角度(度)以下の傾きは無視
const DRAG_RANGE_PX      = 80;     // マウスドラッグでこのピクセル動かすと最高速度
const CHARGE_TIME        = 0.08;   // ジャンプ前の「溜め」時間 [s]
const JUMP_BUFFER_TIME   = 0.12;   // 着地直前のタップを受け付ける猶予 [s]
const OVER_SCREEN_MS     = 10_000; // ゲームオーバー画面の表示時間 [ms]

const BAR_BREAK_TIME     = 0.5;    // バーが折れるまでの時間 [s]（基本）
const BAR_WARN_RATIO     = 0.4;    // 折れるまでの時間のこの割合を過ぎたら警告（揺れ・変色）
const BAR_THICKNESS      = 12;     // バーの太さ
const BAR_GAP_MIN        = 0.38;   // バー間隔（1ジャンプ高さに対する比）序盤
const BAR_GAP_MAX        = 0.78;   // バー間隔（同）高難度時
const BAR_GAP_LIMIT      = 0.85;   // バー間隔の上限（詰み防止。1未満にすること）
// 枝の幅：高さ(cm)ごとの基準幅。間は滑らかに補間し、最後の値より上はその幅のまま（実際は ±15% のばらつき）
const BAR_WIDTH_BY_CM = [
  [0,    150],  // スタート直後
  [300,  120],
  [600,   95],  // 夕焼け〜夜
  [1000,  72],  // 宇宙に到達
  [1500,  56],
  [2000,  44],  // これ以上は狭くならない
];
const BAR_WIDTH_MIN = BAR_WIDTH_BY_CM[BAR_WIDTH_BY_CM.length - 1][1]; // 枝の最小幅（ばらつきを足してもこれより細くしない）
function barWidthAt(cm) {
  const T = BAR_WIDTH_BY_CM;
  if (cm <= T[0][0]) return T[0][1];
  for (let i = 0; i < T.length - 1; i++) {
    if (cm <= T[i + 1][0]) return lerp(T[i][1], T[i + 1][1], (cm - T[i][0]) / (T[i + 1][0] - T[i][0]));
  }
  return T[T.length - 1][1];
}
const DIFFICULTY_JUMPS   = 220;    // 何ジャンプ分の高さで難易度が最大になるか

const ITEM_DURATION      = 10;     // アイテム効果の持続時間 [s]（全アイテム共通の初期値）
const ITEM_SPAWN_CHANCE  = 0.16;   // バー1本ごとにアイテムが出る確率
const GRAVITY_STOCK_MAX  = 1;      // グラビティをストックできる最大数（満杯の時は今の効果を上書き）
const ITEM_GROUP_WEIGHT  = { gravity: 0.5, bar: 0.5 }; // アイテムが出たとき、グラビティ系／枝強化系のどちらになるかの比率

const FALL_DEATH_SCREENS = 1;      // 最後に立っていた足場からこの画面数以上落ちると落下ダメージで死亡
                                   // （ジャンプで上がった分は数えない。小さく下の枝へ降りるのはOK）
const BAR_KEEP_SCREENS   = 8;      // 最高到達点からこの画面数より下の枝は破棄（下へ降りる用に残しておく範囲）
const BG_BLUR            = 6;      // 背景（空・太陽・月・雲・惑星）のぼかしの強さ。0 でぼかしなし
const BG_SPACE_CM        = 1000;   // この高さ(cm)で背景が完全に宇宙になる（昼→夕方→夜→宇宙）
const CM_PER_JUMP        = 10;     // 1ジャンプ分の高さ = 10cm
const JUMP_HEIGHT        = JUMP_VELOCITY * JUMP_VELOCITY / (2 * GRAVITY); // 通常ジャンプの高さ（スコア換算の基準）

// アイテム定義（weight = 同じ系統の中での出現確率。duration を個別に変えてもOK）
const ITEM_COLORS = { blue: '#2f7fff', yellow: '#f5c518', red: '#e53935' };
const ITEM_TYPES = {
  grav2:  { group: 'gravity', name: 'グラビティ 1/2',  gravityMul: 1/2,  weight: 0.70, duration: ITEM_DURATION, color: ITEM_COLORS.blue,   label: '1/2' },
  grav4:  { group: 'gravity', name: 'グラビティ 1/4',  gravityMul: 1/4,  weight: 0.25, duration: ITEM_DURATION, color: ITEM_COLORS.yellow, label: '1/4' },
  grav10: { group: 'gravity', name: 'グラビティ 1/10', gravityMul: 1/10, weight: 0.05, duration: ITEM_DURATION, color: ITEM_COLORS.red,    label: '1/10' },
  bar1:   { group: 'bar', name: '枝強化1 +0.5秒', breakExtend: 0.5, weight: 0.70, duration: ITEM_DURATION, color: ITEM_COLORS.blue,   label: '+0.5' },
  bar2:   { group: 'bar', name: '枝強化2 +1秒',   breakExtend: 1.0, weight: 0.30, duration: ITEM_DURATION, color: ITEM_COLORS.yellow, label: '+1' },
};
function pickWeighted(entries) { // entries: [[値, 重み], ...]
  const total = entries.reduce((a, e) => a + e[1], 0);
  let r = Math.random() * total;
  for (const [v, w] of entries) { if ((r -= w) < 0) return v; }
  return entries[entries.length - 1][0];
}
function randomItemType() {
  const group = pickWeighted(Object.entries(ITEM_GROUP_WEIGHT));
  return pickWeighted(Object.values(ITEM_TYPES).filter(t => t.group === group).map(t => [t, t.weight]));
}
const BEST_KEY = 'kerojump.best';
const SHARE_URL  = 'https://kero-jump.ary-games.workers.dev/';                     // X に投稿するときの URL
const SHARE_TEXT = 'カエルが枝から枝へジャンプ！どこまで高く登れるかな？🐸 #ケロジャンプ'; // X に投稿する文章
const BANNER_URL = 'https://apple.co/4zjkDvu';   // バナーを押したときに開くページ（空ならリンクなし）

// ランキング
const RANK_API        = '/api/ranking.php'; // サーバーのランキングAPI。使えない時はこの端末だけのランキングになる
const RANK_MAX        = 100;             // 登録できる順位（1〜100位）
const RANK_LINE_COUNT = 10;              // ゲーム画面に高さのラインを引く順位（上位10位）
const RANK_NAME_MAX   = 12;              // 名前の最大文字数
const RANK_LOCAL_KEY  = 'kerojump.localRanking';
const NAME_KEY        = 'kerojump.name';
const DEFAULT_NAME    = 'ななしさん';         // 名前の初期設定（未登録・空欄のときに使う）

/* ===================================================================== */
const $ = (id) => document.getElementById(id);
const adBanner = document.getElementById('adBanner');
const giveupBtn = document.getElementById('giveupBtn');
// GIVEUP：誤タップ防止のため、1回目で「本当に？」、3秒以内にもう一度押すとゲームオーバー
let giveupTimer = null;
function resetGiveup() { clearTimeout(giveupTimer); giveupTimer = null; giveupBtn.classList.remove('confirm'); giveupBtn.textContent = 'GIVEUP'; }
giveupBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
giveupBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (game.state !== 'playing') return;
  if (!giveupBtn.classList.contains('confirm')) {
    giveupBtn.classList.add('confirm'); giveupBtn.textContent = '本当に？';
    giveupTimer = setTimeout(resetGiveup, 3000);
    return;
  }
  resetGiveup();
  die('giveup');
});
// アナリティクスのイベント送信（GA が無効なら何もしない）
function track(name, params) {
  try { if (typeof window.gtag === 'function') window.gtag('event', name, params || {}); } catch (e) {}
}

// ---- ボタン・画像・バナーのクリック計測（GA4 イベント名: button_click） ----
// 端末の種類：iPhone / iPad / Android / MAC / PC / etc（ブラウザの種類は browser_type で送る）
function detectDeviceType() {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPod/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad'; // iPadOS は Mac を名乗る
  if (/Android/i.test(ua)) return 'Android';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'MAC';
  if (/Windows|Linux|CrOS/i.test(ua)) return 'PC';
  return 'etc';
}
const DEVICE_TYPE = detectDeviceType();
// ブラウザの種類（アプリ内ブラウザ → 個別ブラウザ → 一般的なブラウザの順に判定。順番が大事）
function detectBrowserType() {
  const ua = navigator.userAgent || '';
  if (/\bLine\//i.test(ua)) return 'LINE';
  if (/Instagram/i.test(ua)) return 'Instagram';
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return 'Facebook';
  if (/Twitter/i.test(ua)) return 'X';
  if (/Edg(e|A|iOS)?\//.test(ua)) return 'Edge';
  if (/OPR\/|Opera/.test(ua)) return 'Opera';
  if (/SamsungBrowser/.test(ua)) return 'Samsung';
  if (/YaBrowser/.test(ua)) return 'Yandex';
  if (/FxiOS|Firefox\//.test(ua)) return 'Firefox';
  if (/CriOS|Chrome\/|Chromium\//.test(ua)) return 'Chrome';
  if (/Safari\//.test(ua) && /Version\//.test(ua)) return 'Safari';
  return 'etc';
}
const BROWSER_TYPE = detectBrowserType();
// 端末の時刻で "YYYY-MM-DD HH:mm:ss"
function nowString() {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
// 計測するボタン（要素の id → button_name）
const TRACK_BUTTONS = {
  startBtn: 'START', howtoBtn: 'HOWTO', rankBtnTitle: 'RANKING', top10More: 'RANKING_MORE',
  offerBtn: 'OFFER_IMAGE', xShareBtn: 'X_SHARE', adBanner: 'BANNER',
  howtoClose: 'HOWTO_CLOSE', rankClose: 'RANKING_CLOSE', offerClose: 'OFFER_CLOSE', offerAppLink: 'OFFER_APP_LINK',
  retryBtn: 'RESTART', rankBtnOver: 'RANKING_OVER', giveupBtn: 'GIVEUP', mOk: 'NAME_SUBMIT',
};
function trackButton(buttonName) {
  const t = nowString();
  const params = { button_name: buttonName, device_type: DEVICE_TYPE, browser_type: BROWSER_TYPE, click_time: t,
                   screen: (typeof game !== 'undefined' && game.state) || '' };
  if (buttonName === 'START') params.start_time = t;
  track('button_click', params);
}
// 画面上のどこでクリックされても拾えるよう、document でまとめて受ける（各ボタンの処理より先に動く）
document.addEventListener('click', (e) => {
  const el = e.target && e.target.closest && e.target.closest('[data-track], [id]');
  if (!el) return;
  let name = el.dataset.track || TRACK_BUTTONS[el.id];
  if (!name) return;
  if (el.id === 'giveupBtn' && el.classList.contains('confirm')) name = 'GIVEUP_CONFIRM'; // 2回目（確定）
  trackButton(name);
}, true);
if (BANNER_URL) adBanner.href = BANNER_URL; else adBanner.removeAttribute('href');
adBanner.addEventListener('click', () => track('banner_click', { screen: game.state }));
// X（旧Twitter）への投稿ボタン
document.getElementById('xShareBtn').href = 'https://x.com/intent/post?text=' + encodeURIComponent(SHARE_TEXT) + '&url=' + encodeURIComponent(SHARE_URL);
document.getElementById('xShareBtn').addEventListener('click', () => track('share_x', { screen: 'title' }));
const itemKey = (t) => Object.keys(ITEM_TYPES).find(k => ITEM_TYPES[k] === t) || '';
const cv = $('cv');
const ctx = cv.getContext('2d');
const gameEl = $('game');

let scale = 1, viewH = 700, dpr = 1;
const FRAME_W = 400, FRAME_H = 860; // PC 表示時のスマホ相当の大きさ（CSS px）
function fitLayout() {
  const vw = window.innerWidth, vh = window.innerHeight;
  const pc = vw > vh * 0.75; // スマホ縦画面より横長なら「スマホ枠」表示
  document.body.classList.toggle('pcframe', pc);
  if (pc) {
    const k = Math.min(vh / FRAME_H, vw / FRAME_W);
    gameEl.style.transform = `translateX(-50%) scale(${k})`;
    gameEl.style.top = Math.max(0, (vh - FRAME_H * k) / 2) + 'px';
  } else {
    gameEl.style.transform = ''; gameEl.style.top = '';
  }
}
// タイトル「ケロジャンプ」を 1 行に収める（入りきらなければ文字を小さくする）
function fitTitle() {
  const t = document.getElementById('gameTitle');
  if (!t || t.offsetParent === null) return;
  const box = t.parentElement, cs = getComputedStyle(box);
  const avail = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  let size = 46;
  t.style.fontSize = size + 'px';
  while (t.scrollWidth > avail && size > 14) { size -= 1; t.style.fontSize = size + 'px'; }
}
function resize() {
  fitLayout();
  fitTitle();
  const r = gameEl.getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 3);
  cv.width = Math.round(r.width * dpr);
  cv.height = Math.round(r.height * dpr);
  scale = r.width / WORLD_WIDTH;
  viewH = r.height / scale;
}
window.addEventListener('resize', resize);
resize();
if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitTitle); // フォント読み込み後に測り直す

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
function wrapDx(a, b) { // 左右ループを考慮した x の差
  let d = a - b;
  d = ((d + WORLD_WIDTH / 2) % WORLD_WIDTH + WORLD_WIDTH) % WORLD_WIDTH - WORLD_WIDTH / 2;
  return d;
}
const toCm = (y) => Math.max(0, Math.round(y / JUMP_HEIGHT * CM_PER_JUMP));

let best = 0;
try { best = parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch (e) {}

/* ---------------- 入力 ---------------- */
const input = { left: false, right: false, dragging: false, dragStartX: 0, drag: 0, tilt: 0, hasTilt: false };

function onOrientation(e) {
  if (e.gamma == null) return;
  input.hasTilt = true;
  let g = e.gamma;
  const a = Math.abs(g);
  input.tilt = a < TILT_DEADZONE ? 0 : Math.sign(g) * clamp((a - TILT_DEADZONE) / (TILT_MAX_ANGLE - TILT_DEADZONE), 0, 1);
}
async function enableTilt() {
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' &&
        typeof DeviceOrientationEvent.requestPermission === 'function') {
      const res = await DeviceOrientationEvent.requestPermission();
      if (res !== 'granted') return;
    }
    window.addEventListener('deviceorientation', onOrientation);
  } catch (e) { /* 許可されなくてもキー/ドラッグで遊べる */ }
}
function steer() { // -1 .. 1
  if (input.left || input.right) return (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (input.dragging && input.drag !== 0) return input.drag;
  return input.hasTilt ? input.tilt : 0;
}

window.addEventListener('keydown', (e) => {
  if (e.target && e.target.tagName === 'INPUT') { // 名前入力中はゲーム操作しない
    if (e.key === 'Enter') { e.preventDefault(); if (!e.isComposing) modalOk(); }
    else if (e.key === 'Escape' && modalMode !== 'rank') closeNameModal();
    return;
  }
  if (!$('nameModal').classList.contains('hidden')) return;
  if (!$('offerModal').classList.contains('hidden')) { if (e.key === 'Escape' || e.key === 'Enter') closeOffer(); return; }
  if (!$('howtoModal').classList.contains('hidden')) { if (e.key === 'Escape' || e.key === 'Enter') closeHowto(); return; }
  if (e.key === 'Escape') { // Esc でその場でゲームオーバー（記録・ランキング登録は通常どおり）
    if (game.state === 'playing') { e.preventDefault(); die('esc'); }
    return;
  }
  if (!$('rankScreen').classList.contains('hidden')) { if (e.key === 'Escape' || e.key === 'Enter') closeRanking(); return; }
  if (e.key === 'Shift') { if (game.state === 'playing' && !e.repeat) useStock(0); return; } // Shift でストックを使う
  if (/^[1-9]$/.test(e.key)) { if (game.state === 'playing') useStock(+e.key - 1); return; }
  if (e.key === 'ArrowLeft' || e.key === 'a') input.left = true;
  else if (e.key === 'ArrowRight' || e.key === 'd') input.right = true;
  else if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w') {
    e.preventDefault();
    if (game.state === 'playing') requestJump();
  } else if (e.key === 'Enter') {
    if (game.state === 'title') { track('start_button', { via: 'enter_key' }); startGame(); }
    else if (game.state === 'over') { track('retry_button', { via: 'enter_key' }); backToTop(); }
  }
});
window.addEventListener('keyup', (e) => {
  if (e.key === 'ArrowLeft' || e.key === 'a') input.left = false;
  else if (e.key === 'ArrowRight' || e.key === 'd') input.right = false;
});
cv.addEventListener('pointerdown', (e) => {
  if (game.state !== 'playing') return;
  input.dragging = true; input.dragStartX = e.clientX; input.drag = 0;
  try { cv.setPointerCapture(e.pointerId); } catch (_) {}
  requestJump(); // タップ（クリック）でジャンプ
});
cv.addEventListener('pointermove', (e) => {
  if (!input.dragging) return;
  const dx = e.clientX - input.dragStartX;
  input.drag = Math.abs(dx) < 6 ? 0 : clamp(dx / DRAG_RANGE_PX, -1, 1);
});
const endDrag = () => { input.dragging = false; input.drag = 0; };
cv.addEventListener('pointerup', endDrag);
cv.addEventListener('pointercancel', endDrag);

/* ---------------- ゲーム状態 ---------------- */
const game = {
  state: 'title',   // title | playing | dying | over
  round: 0, overTimer: null,
  time: 0, camY: 0, shake: 0, dyingT: 0,
  bestY: 0,         // 今回の最高到達点（スコア）
  bars: [], items: [], particles: [],
  nextBarY: 0, barCount: 0, zone: 0, zoneMsg: '', zoneMsgT: 0,
  rankLines: [], rankMsg: '', rankMsgSub: '', rankMsgT: 0, lastScore: 0, submitted: false,
  fx: { gravity: null, bar: null },
  gravStock: [],    // ストック中のグラビティ（ITEM_TYPES の要素）
  popTexts: [],
};
const frog = {
  x: WORLD_WIDTH / 2, y: 0, vx: 0, vy: 0,
  state: 'ground',  // ground | charge | air | dead
  bar: null, chargeT: 0, legExt: 0, legTarget: 0, squash: 0,
  footY: 0, jumpBuffer: 0, jumping: false,
};
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let demoTarget = null;
const DEMO_RESET_SEC = 60;   // トップ画面のデモはこの秒数で最初からやり直す
let demoTime = 0;

function currentGravity() { return GRAVITY * (game.fx.gravity ? game.fx.gravity.type.gravityMul : 1); }
function currentBreakTime() { return BAR_BREAK_TIME + (game.fx.bar ? game.fx.bar.type.breakExtend : 0); }

function makeLeaves(w) {
  const n = 1 + Math.floor(Math.random() * 3);
  const arr = [];
  for (let i = 0; i < n; i++) arr.push({ t: rand(-0.42, 0.42), up: Math.random() < 0.6, s: rand(0.8, 1.2), rot: rand(-0.5, 0.5) });
  return arr;
}
function addBar(x, y, w, opts = {}) {
  const b = { x, y, w, state: 'ok', standT: 0, breakT: 0, pieces: null, leaves: makeLeaves(w), ground: !!opts.ground, seed: Math.random() * 1000 };
  game.bars.push(b);
  return b;
}
function generateBarsUntil(topY) {
  while (game.nextBarY < topY) {
    const y = game.nextBarY;
    const diff = clamp(y / (JUMP_HEIGHT * DIFFICULTY_JUMPS), 0, 1);
    const w = Math.max(BAR_WIDTH_MIN, barWidthAt(y / JUMP_HEIGHT * CM_PER_JUMP) * rand(0.85, 1.15));
    const x = rand(w / 2 + 6, WORLD_WIDTH - w / 2 - 6);
    addBar(x, y, w);
    game.barCount++;
    // 序盤はときどき同じくらいの高さにもう1本
    if (Math.random() < (1 - diff) * 0.3) {
      const w2 = Math.max(BAR_WIDTH_MIN, w * rand(0.7, 1));
      let x2 = x + (Math.random() < 0.5 ? -1 : 1) * rand(w / 2 + w2 / 2 + 30, WORLD_WIDTH * 0.6);
      x2 = clamp(((x2 % WORLD_WIDTH) + WORLD_WIDTH) % WORLD_WIDTH, w2 / 2 + 6, WORLD_WIDTH - w2 / 2 - 6);
      if (Math.abs(x2 - x) > (w + w2) / 2 + 20) addBar(x2, y + rand(-20, 20), w2);
    }
    // アイテム（バーの近くの空中）
    if (game.barCount > 3 && Math.random() < ITEM_SPAWN_CHANCE) {
      const type = randomItemType();
      game.items.push({ x: clamp(x + rand(-w / 2, w / 2), 24, WORLD_WIDTH - 24), y: y + rand(55, 120), type, phase: Math.random() * 6.28 });
    }
    const gapRatio = Math.min(BAR_GAP_LIMIT, lerp(BAR_GAP_MIN, BAR_GAP_MAX, diff) + rand(-0.05, 0.08));
    game.nextBarY = y + JUMP_HEIGHT * gapRatio;
  }
}

function resetWorld() {
  demoTarget = null;
  demoTime = 0;
  game.bars = []; game.items = []; game.particles = [];
  game.fx.gravity = null; game.fx.bar = null;
  game.gravStock = []; game.popTexts = []; renderStock();
  game.camY = -viewH * 0.18; game.shake = 0; game.dyingT = 0; game.bestY = 0; game.barCount = 0; game.zone = 0; game.zoneMsgT = 0; game.rankMsgT = 0;
  if (game.state === 'title') game.rankLines = [];
  else setupRankLines();
  addBar(WORLD_WIDTH / 2, 0, WORLD_WIDTH, { ground: true }); // スタート地点の地面（折れない）
  game.nextBarY = JUMP_HEIGHT * 0.45;
  generateBarsUntil(viewH * 2);
  Object.assign(frog, { x: WORLD_WIDTH / 2, y: 0, vx: 0, vy: 0, state: 'ground', bar: game.bars[0],
    chargeT: 0, legExt: 0, legTarget: 0, squash: 0, footY: 0, jumpBuffer: 0, jumping: false });
}

/* ---------------- フロッグの動作 ---------------- */
function steerDemo() {
  if (frog.state === 'ground') {
    // 上にある枝のうち、着地までに横移動で届く最初の枝を狙う。
    demoTarget = null;
    const gravity = currentGravity();
    for (const bar of game.bars) {
      const rise = bar.y - frog.y;
      const speedSquared = JUMP_VELOCITY ** 2 - 2 * gravity * (rise + 12);
      if (rise <= 0 || bar.state !== 'ok' || speedSquared < 0) continue;
      const flight = (JUMP_VELOCITY + Math.sqrt(speedSquared)) / gravity;
      if (Math.abs(wrapDx(bar.x, frog.x)) > MOVE_SPEED * (flight - 0.15)) continue;
      if (!demoTarget || bar.y < demoTarget.y) demoTarget = bar;
    }
    if (!demoTarget) {
      resetWorld();
      return 0;
    }
    requestJump();
  }
  // 溜め動作中は、足場から踏み外さないようにする。
  if (frog.state !== 'air' || !demoTarget) return 0;
  return clamp(wrapDx(demoTarget.x, frog.x) / 70, -1, 1);
}

function requestJump() {
  if (frog.state === 'ground') { frog.state = 'charge'; frog.chargeT = 0; }
  else if (frog.state === 'air') frog.jumpBuffer = JUMP_BUFFER_TIME;
}
function launch() {
  frog.state = 'air'; frog.vy = JUMP_VELOCITY; frog.jumping = true;
  if (frog.bar) frog.bar.standT = 0;
  frog.bar = null; frog.footY = frog.y; // 落下距離の基準＝最後の足場の高さ
  // 足を蹴った位置に土ぼこり
  for (let i = 0; i < 6; i++) spawnParticle(frog.x + rand(-10, 10), frog.y, rand(-60, 60), rand(10, 60), '#ffffffaa', 0.35, 3);
}
function startFalling() { // バーが折れた／端から落ちた
  frog.state = 'air'; frog.vy = Math.min(frog.vy, 0); frog.jumping = false;
  if (frog.bar) frog.bar.standT = 0;
  frog.bar = null; frog.footY = frog.y; // 落下距離の基準＝最後の足場の高さ
}
function onBar(b, x) {
  if (b.ground) return true;
  return Math.abs(wrapDx(x, b.x)) <= b.w / 2 + 8;
}
function land(b) {
  frog.y = b.y; frog.vy = 0; frog.state = 'ground'; frog.bar = b; frog.jumping = false;
  b.standT = 0; frog.squash = 1; frog.footY = frog.y;
  for (let i = 0; i < 8; i++) spawnParticle(frog.x + rand(-14, 14), b.y, rand(-80, 80), rand(20, 90), b.ground ? '#cfeaa0' : '#d8b48a', 0.4, 3);
  if (frog.jumpBuffer > 0) { frog.jumpBuffer = 0; frog.state = 'charge'; frog.chargeT = 0; }
}
function breakBar(b) {
  b.state = 'broken'; b.breakT = 0;
  const half = b.w / 2;
  b.pieces = [
    { dx: -half / 2, w: half, side: -1, x: b.x - half / 2, y: b.y, vx: rand(-60, -20), vy: rand(40, 120), rot: 0, vr: rand(-4, -2) },
    { dx:  half / 2, w: half, side:  1, x: b.x + half / 2, y: b.y, vx: rand(20, 60),   vy: rand(40, 120), rot: 0, vr: rand(2, 4) },
  ];
  for (let i = 0; i < 14; i++) spawnParticle(b.x + rand(-8, 8), b.y - 6, rand(-160, 160), rand(-20, 200), Math.random() < 0.5 ? '#8a5a2b' : '#c48a4a', 0.8, rand(2, 4), true);
  if (frog.bar === b) startFalling();
}
function spawnParticle(x, y, vx, vy, color, life, size, grav) {
  game.particles.push({ x, y, vx, vy, color, life, max: life, size, grav: !!grav });
}
function pickItem(it) {
  const t = it.type;
  if (game.state === 'playing') track('item_get', { item: itemKey(t), item_group: t.group });
  if (t.group === 'gravity' && game.fx.gravity && game.gravStock.length < GRAVITY_STOCK_MAX) {
    // グラビティ効果中に取ったらストックへ
    game.gravStock.push(t);
    renderStock(true);
    game.popTexts.push({ x: it.x, y: it.y, text: 'ストック！', color: t.color, t: 0 });
  } else {
    game.fx[t.group] = { type: t, remain: t.duration }; // 枝強化（とストック満杯時のグラビティ）は上書き
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    spawnParticle(it.x, it.y, Math.cos(a) * 160, Math.sin(a) * 160, t.color, 0.5, 3.5);
  }
}
function die(reason = 'fall') {
  $('stock').classList.add('hidden');
  track('game_over', { score_cm: toCm(game.bestY), reason, play_time_sec: Math.round(game.time - (game.startTime || 0)) });
  frog.state = 'dead'; frog.vx = 0; frog.vy = 0;
  game.state = 'dying'; game.dyingT = 0; game.shake = 0.5;
  const score = toCm(game.bestY);
  const isNew = score > best;
  if (isNew) { best = score; try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) {} }
  $('resultVal').textContent = score + ' cm';
  $('resultBest').textContent = 'ベスト ' + best + ' cm';
  $('newRec').classList.toggle('on', isNew && score > 0);
  game.lastScore = score; game.submitted = false; game.submitting = false; game.pendingNameModal = false; game.awaitingName = false; game.holdOver = false;
  $('rankBox').textContent = 'ランキングを確認中…';
  const round = game.round;
  fetchRanking().then(() => { if (game.round === round) renderRankBox(); });
}

/* ---------------- 更新 ---------------- */
function step(h) {
  game.time += h;
  const demo = game.state === 'title';
  if (demo && !reducedMotion.matches) {
    demoTime += h;
    if (demoTime >= DEMO_RESET_SEC) { resetWorld(); return; } // 1分たったら最初から再出発
  }

  // エフェクト残り時間
  for (const g of ['gravity', 'bar']) {
    const f = game.fx[g];
    if (f) { f.remain -= h; if (f.remain <= 0) game.fx[g] = null; }
  }

  if (game.state === 'playing' || (demo && !reducedMotion.matches)) {
    // 左右移動（地上でも空中でも傾きで操作）
    const target = (demo ? steerDemo() : steer()) * MOVE_SPEED;
    frog.vx += (target - frog.vx) * Math.min(1, MOVE_RESPONSE * h);
    frog.x = ((frog.x + frog.vx * h) % WORLD_WIDTH + WORLD_WIDTH) % WORLD_WIDTH;
    if (frog.jumpBuffer > 0) frog.jumpBuffer -= h;

    if (frog.state === 'ground' || frog.state === 'charge') {
      const b = frog.bar;
      if (!b || b.state !== 'ok' || !onBar(b, frog.x)) startFalling();
      else {
        frog.y = b.y;
        if (!b.ground) {
          b.standT += h;
          if (b.standT >= currentBreakTime()) breakBar(b);
        }
        if (frog.state === 'charge') {
          frog.chargeT += h;
          if (frog.chargeT >= CHARGE_TIME && frog.state === 'charge') launch();
        }
      }
    }
    if (frog.state === 'air') {
      // 重力による加速度運動：v -= g·dt、y += v·dt（放物線）
      const prevY = frog.y;
      frog.vy -= currentGravity() * h;
      frog.y += frog.vy * h;
      // 着地判定：落下中に足元がバー上面を上→下へ通過したときのみ
      if (frog.vy < 0) {
        for (const b of game.bars) {
          if (b.state !== 'ok') continue;
          if (prevY >= b.y && frog.y <= b.y && onBar(b, frog.x)) { land(b); break; }
        }
      }
    }
    game.bestY = Math.max(game.bestY, frog.y);

    // 落下死
    // 落下ダメージ：最後の足場より 1 画面以上下まで落ちたら死亡（上昇分は数えない）
    if (frog.state === 'air' && frog.footY - frog.y >= FALL_DEATH_SCREENS * viewH) {
      if (demo) resetWorld();
      else die();
    }

    // アイテム取得（重なったら）
    const bodyY = frog.y + 30;
    for (let i = game.items.length - 1; i >= 0; i--) {
      const it = game.items[i];
      const dx = wrapDx(frog.x, it.x), dy = bodyY - it.y;
      if (dx * dx + dy * dy < 36 * 36) { pickItem(it); game.items.splice(i, 1); }
    }
  }

  // 足の伸び：溜め(-) → 伸びる(1) → 空中で伸びたまま → 着地で縮む(0)
  frog.legTarget = frog.state === 'charge' ? -0.45 : frog.state === 'air' ? (frog.jumping ? 1 : 0.55) : 0;
  const rate = frog.legTarget > frog.legExt ? 16 : 9;
  frog.legExt += (frog.legTarget - frog.legExt) * Math.min(1, rate * h);
  frog.squash = Math.max(0, frog.squash - h * 5);

  // 折れたバーの破片
  for (const b of game.bars) {
    if (b.state !== 'broken') continue;
    b.breakT += h;
    for (const p of b.pieces) { p.vy -= GRAVITY * 0.6 * h; p.x += p.vx * h; p.y += p.vy * h; p.rot += p.vr * h; }
  }
  // パーティクル
  for (let i = game.particles.length - 1; i >= 0; i--) {
    const p = game.particles[i];
    p.life -= h;
    if (p.life <= 0) { game.particles.splice(i, 1); continue; }
    if (p.grav) p.vy -= GRAVITY * 0.5 * h; else { p.vx *= 1 - 3 * h; p.vy *= 1 - 3 * h; }
    p.x += p.vx * h; p.y += p.vy * h;
  }
}

function update(dt) {
  // 大きな dt でもすり抜けないよう分割して計算
  const n = Math.max(1, Math.ceil(dt / (1 / 120)));
  for (let i = 0; i < n; i++) step(dt / n);

  if (game.state === 'dying') {
    game.dyingT += dt;
    if (game.dyingT > 1.4 && game.state === 'dying') {
      game.state = 'over';
      $('overScreen').classList.remove('hidden');
      if (game.pendingNameModal) { game.pendingNameModal = false; openNameModal('rank'); }
      scheduleReturnToTitle();
    }
  }
  game.shake = Math.max(0, game.shake - dt);
  // バナーはタイトル画面とゲームオーバー画面でだけ表示
  const showGiveup = game.state === 'playing';
  if (giveupBtn.classList.contains('hidden') === showGiveup) { giveupBtn.classList.toggle('hidden', !showGiveup); resetGiveup(); }
  const showAd = game.state === 'title' || game.state === 'over';
  if (adBanner.classList.contains('hidden') === showAd) adBanner.classList.toggle('hidden', !showAd);
  for (const p of game.popTexts) p.t += dt;
  game.popTexts = game.popTexts.filter(p => p.t < 1.1);
  // ランキングのラインを超えたか
  game.rankMsgT = Math.max(0, game.rankMsgT - dt);
  if (game.state === 'playing') {
    const cm = toCm(game.bestY);
    let top = 0;
    for (const l of game.rankLines) {
      if (!l.passed && cm > l.score) { l.passed = true; if (!top || l.rank < top) top = l.rank; }
    }
    if (top) {
      const l = game.rankLines.find(x => x.rank === top);
      game.rankMsg = `現在${top}位の記録を超えました！`;
      game.rankMsgSub = `${top}位 ${l.name} さん（${l.score}cm）`;
      game.rankMsgT = 2.8;
    }
  }
  // ゾーン到達（夕焼け・夜空・宇宙）
  game.zoneMsgT = Math.max(0, game.zoneMsgT - dt);
  if (game.state === 'playing' && game.zone < ZONES.length && fracOf(game.bestY) >= ZONES[game.zone].at) {
    game.zoneMsg = ZONES[game.zone].name; game.zoneMsgT = 2.6; game.zone++;
    track('zone_reach', { zone: game.zoneMsg, height_cm: toCm(game.bestY) });
  }

  // タイトルではメニューの下側にカエルが見えるように追従する。
  const target = frog.y - viewH * (game.state === 'title' ? 0.18 : 0.35);
  game.camY += (target - game.camY) * Math.min(1, dt * 7);
  game.camY = clamp(game.camY, frog.y - viewH * 0.75, frog.y - viewH * 0.12);

  // バーの生成と破棄
  generateBarsUntil(game.camY + viewH * 2);
  const floor = Math.min(game.camY - viewH * 1.5, game.bestY - BAR_KEEP_SCREENS * viewH);
  game.bars = game.bars.filter(b => b.y > floor - 50 && !(b.state === 'broken' && b.breakT > 3));
  game.items = game.items.filter(it => it.y > floor);

  if (game.state === 'title') return;
  // HUD
  $('heightVal').textContent = toCm(frog.y) + ' cm';
  $('bestVal').textContent = Math.max(best, toCm(game.bestY)) + ' cm';
  updateFxHud('gravity', $('fxGravity'));
  updateFxHud('bar', $('fxBar'));
}
function updateFxHud(group, el) {
  const f = game.fx[group];
  el.classList.toggle('on', !!f);
  if (!f) return;
  el.querySelector('.name').textContent = f.type.name;
  el.querySelector('.time').textContent = f.remain.toFixed(1) + 's';
  const fill = el.querySelector('.fill');
  fill.style.width = (f.remain / f.type.duration * 100) + '%';
  fill.style.background = f.type.color;
}

/* ---------------- 描画 ---------------- */
// 背景の色（[高さの割合(0〜1, 1 = BG_SPACE_CM), 上の色, 下の色]）
const SKY = [
  [0.00, [110, 198, 255], [214, 241, 255]],  // 昼
  [0.25, [ 80, 165, 245], [190, 230, 252]],  // 高い青空
  [0.40, [255, 125,  90], [255, 210, 125]],  // 夕焼け
  [0.55, [120,  60, 130], [240, 130, 110]],  // 夕暮れ
  [0.70, [ 22,  32,  90], [ 70,  55, 125]],  // 夜
  [0.85, [  6,   8,  35], [ 25,  20,  70]],  // 成層圏
  [1.00, [  1,   1,   8], [  8,   4,  22]],  // 宇宙
];
const ZONES = [ // 到達時に表示するゾーン名
  { at: 0.40, name: '夕焼けゾーン' },
  { at: 0.70, name: '夜空ゾーン' },
  { at: 1.00, name: '宇宙に到達！' },
];
function skyAt(f) {
  for (let i = 0; i < SKY.length - 1; i++) {
    const a = SKY[i], b = SKY[i + 1];
    if (f <= b[0]) {
      const t = clamp((f - a[0]) / (b[0] - a[0]), 0, 1);
      return [a[1].map((v, k) => lerp(v, b[1][k], t)), a[2].map((v, k) => lerp(v, b[2][k], t))];
    }
  }
  const l = SKY[SKY.length - 1];
  return [l[1], l[2]];
}
const rgb = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
const STARS = Array.from({ length: 140 }, () => ({ x: Math.random() * WORLD_WIDTH, y: Math.random(), r: rand(0.5, 1.9), tw: Math.random() * 6, hue: Math.random() }));
const CLOUDS = Array.from({ length: 7 }, (_, i) => ({ x: Math.random() * WORLD_WIDTH, y: i / 7, s: rand(0.7, 1.3) }));
const SPACE_OBJS = [ // 宇宙の天体（y は 0〜1 で、ゆっくり流れる）
  { kind: 'ringed', x: 0.74, y: 0.10, r: 34, c1: '#f2c27b', c2: '#c98a45', ring: '#f7e2b8' },
  { kind: 'planet', x: 0.18, y: 0.42, r: 14, c1: '#ff8a7a', c2: '#b23a3a' },
  { kind: 'earth',  x: 0.62, y: 0.78, r: 48 },
  { kind: 'planet', x: 0.30, y: 0.95, r: 9,  c1: '#9be7ff', c2: '#3a7bd5' },
];
const fracOf = (y) => (y / JUMP_HEIGHT * CM_PER_JUMP) / BG_SPACE_CM; // 高さ → 背景の進み具合

// layer: 'all'＝全部 / 'blur'＝ぼかす遠景（空・太陽・月・宇宙・雲） / 'sharp'＝くっきり描くもの（星・ゾーン表示）
function drawLowerSky(c, layer = 'all') {
  const far = layer !== 'sharp', near = layer !== 'blur';
  const f = fracOf(game.camY);
  const [top, bot] = skyAt(f);
  if (far) {
    const g = c.createLinearGradient(0, 0, 0, viewH);
    g.addColorStop(0, rgb(top)); g.addColorStop(1, rgb(bot));
    c.fillStyle = g;
    c.fillRect(-20, -20, WORLD_WIDTH + 40, viewH + 40);
    gameEl.style.background = rgb(top);
  }
  const W = WORLD_WIDTH;

  // 太陽（昼は白っぽく、夕方は大きく赤く沈む）
  const sunA = !far ? 0 : 1 - clamp((f - 0.5) / 0.15, 0, 1);
  if (sunA > 0) {
    const sp = clamp((f - 0.15) / 0.35, 0, 1);
    const sx = lerp(W * 0.78, W * 0.7, sp), sy = lerp(viewH * 0.16, viewH * 0.62, sp), sr = lerp(26, 40, sp);
    const sc = sp < 0.5 ? '#fff6c8' : '#ffb15a';
    const halo = c.createRadialGradient(sx, sy, sr * 0.5, sx, sy, sr * 3);
    halo.addColorStop(0, sp < 0.5 ? 'rgba(255,250,210,.6)' : 'rgba(255,150,80,.55)'); halo.addColorStop(1, 'rgba(255,200,120,0)');
    c.globalAlpha = sunA;
    c.fillStyle = halo; c.beginPath(); c.arc(sx, sy, sr * 3, 0, Math.PI * 2); c.fill();
    c.fillStyle = sc; c.beginPath(); c.arc(sx, sy, sr, 0, Math.PI * 2); c.fill();
    c.globalAlpha = 1;
  }
  // 星（夕暮れから増え、宇宙で満天に）
  if (near) drawStars(c, clamp((f - 0.5) / 0.3, 0, 1));
  // 月（夜）
  const moonA = !far ? 0 : clamp((f - 0.6) / 0.1, 0, 1) * (1 - clamp((f - 0.9) / 0.1, 0, 1));
  if (moonA > 0) {
    const mx = W * 0.22, my = viewH * 0.18;
    c.globalAlpha = moonA;
    const mh = c.createRadialGradient(mx, my, 10, mx, my, 60);
    mh.addColorStop(0, 'rgba(255,250,220,.35)'); mh.addColorStop(1, 'rgba(255,250,220,0)');
    c.fillStyle = mh; c.beginPath(); c.arc(mx, my, 60, 0, Math.PI * 2); c.fill();
    c.save(); // 三日月：外の円から内の円をくり抜く
    c.beginPath(); c.arc(mx, my, 20, 0, Math.PI * 2); c.clip();
    c.fillStyle = '#fff4c4';
    c.beginPath(); c.rect(mx - 30, my - 30, 60, 60); c.arc(mx + 9, my - 6, 18, 0, Math.PI * 2); c.fill('evenodd');
    c.restore();
    c.globalAlpha = 1;
  }
  // 宇宙：星雲・惑星・地球・流れ星
  const spaceA = !far ? 0 : clamp((f - 0.8) / 0.2, 0, 1);
  if (spaceA > 0) {
    c.globalAlpha = spaceA * 0.55;
    for (const [nx, ny, nr, col] of [[0.25, 0.25, 150, '120,60,200'], [0.8, 0.6, 170, '30,140,190'], [0.4, 0.85, 120, '200,60,140']]) {
      const ng = c.createRadialGradient(W * nx, viewH * ny, 0, W * nx, viewH * ny, nr);
      ng.addColorStop(0, `rgba(${col},.55)`); ng.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = ng; c.fillRect(W * nx - nr, viewH * ny - nr, nr * 2, nr * 2);
    }
    c.globalAlpha = spaceA;
    const span = viewH * 1.6;
    for (const o of SPACE_OBJS) {
      const ox = o.x * W;
      const oy = (((o.y * span + game.camY * 0.04) % span) + span) % span - viewH * 0.3;
      drawSpaceObj(c, o, ox, oy);
    }
    // 流れ星
    const ph = (game.time % 5) / 5;
    if (ph < 0.18) {
      const k = ph / 0.18, x0 = W * 0.9 - k * W * 0.7, y0 = viewH * 0.08 + k * viewH * 0.25;
      const lg = c.createLinearGradient(x0, y0, x0 + 60, y0 - 22);
      lg.addColorStop(0, 'rgba(255,255,255,.95)'); lg.addColorStop(1, 'rgba(255,255,255,0)');
      c.strokeStyle = lg; c.lineWidth = 2; c.lineCap = 'round';
      c.beginPath(); c.moveTo(x0, y0); c.lineTo(x0 + 60, y0 - 22); c.stroke();
    }
    c.globalAlpha = 1;
  }
  // 雲（昼〜夕方）
  const cloudA = !far ? 0 : 1 - clamp((f - 0.45) / 0.2, 0, 1);
  if (cloudA > 0) {
    c.globalAlpha = cloudA * 0.85;
    c.fillStyle = f > 0.35 ? '#ffe2cf' : '#ffffff';
    const span = viewH * 1.4;
    for (const cl of CLOUDS) {
      const sy = (((cl.y * span + game.camY * 0.3) % span) + span) % span - viewH * 0.2;
      const cx = (cl.x + game.time * 6 * cl.s) % (WORLD_WIDTH + 120) - 60;
      drawCloud(c, cx, sy, cl.s);
    }
    c.globalAlpha = 1;
  }

}
function drawStars(c, a) {
  if (a <= 0) return;
  const span = viewH * 1.5;
  for (const s of STARS) {
    const sy = (((s.y * span + game.camY * 0.05) % span) + span) % span - viewH * 0.25;
    c.globalAlpha = a * (0.55 + 0.45 * Math.sin(game.time * 2 + s.tw));
    c.fillStyle = s.hue < 0.15 ? '#ffd9a0' : s.hue < 0.3 ? '#a9d4ff' : '#ffffff';
    c.beginPath(); c.arc(s.x, sy, s.r, 0, Math.PI * 2); c.fill();
  }
  c.globalAlpha = 1;
}
function drawZoneMsg(c) {
  if (game.zoneMsgT > 0) {
    const a = clamp(game.zoneMsgT, 0, 1) * clamp((2.6 - game.zoneMsgT) * 3, 0, 1);
    c.globalAlpha = a;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '900 30px system-ui, -apple-system, sans-serif';
    c.lineWidth = 6; c.strokeStyle = 'rgba(0,0,0,.45)';
    c.strokeText(game.zoneMsg, WORLD_WIDTH / 2, viewH * 0.3);
    c.fillStyle = '#fff'; c.fillText(game.zoneMsg, WORLD_WIDTH / 2, viewH * 0.3);
    c.globalAlpha = 1;
  }
}

/* ---------- 宇宙より上の背景（月面 → 木星 → 土星 → 太陽 → 太陽系 → 銀河系 → 闇 → 白 → 赤 → 紫） ---------- */
// cm = その背景になる高さ、stars = 星の濃さ、base = 画面外の色
const DEEP_STAGES = [
  { cm: 1500, key: 'moon',    name: '月面に到着！',       stars: 1,   base: '#03040a' },
  { cm: 2000, key: 'jupiter', name: '木星に接近！',       stars: 1,   base: '#050308' },
  { cm: 2500, key: 'saturn',  name: '土星に接近！',       stars: 1,   base: '#040308' },
  { cm: 3000, key: 'sun',     name: '太陽に接近！',       stars: 0.2, base: '#2a0500' },
  { cm: 3500, key: 'solar',   name: '太陽系を見下ろす！', stars: 1,   base: '#020208' },
  { cm: 4000, key: 'galaxy',  name: '銀河系の外へ！',     stars: 0.6, base: '#02010a' },
  { cm: 4500, key: 'dark',    name: '闇の世界',           stars: 0,   base: '#000000' },
  { cm: 5000, key: 'white',   name: '白の世界',           stars: 0,   base: '#ffffff' },
  { cm: 5500, key: 'red',     name: '赤の世界',           stars: 0,   base: '#b0001a' },
  { cm: 6000, key: 'purple',  name: '紫の世界',           stars: 0,   base: '#4b1680' },
];
const DEEP_FADE_CM = 200; // 背景が切り替わるときのフェード幅(cm)
ZONES.push(...DEEP_STAGES.map(st => ({ at: st.cm / BG_SPACE_CM, name: st.name })));
const CRATERS = Array.from({ length: 16 }, () => ({ x: Math.random(), d: Math.random(), r: rand(10, 34) }));
const GRANULES = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), r: rand(4, 12), ph: Math.random() * 6 }));
const BELT = Array.from({ length: 90 }, () => ({ a: Math.random() * Math.PI * 2, r: rand(104, 114), s: rand(0.6, 1.6) }));
const GALAXY_GROUPS = makeGalaxyGroups();
const cmOf = (y) => y / JUMP_HEIGHT * CM_PER_JUMP;

function makeGalaxyGroups() {
  const groups = new Map();
  const opacitySteps = 7;
  for (let i = 0; i < 1100; i++) {
    const t = Math.pow(Math.random(), 0.8);
    const angle = (i % 3) * Math.PI * 2 / 3 + t * Math.PI * 3.4 + rand(-0.35, 0.35) * (1.2 - t);
    const radius = t * 200 + rand(-10, 10);
    const size = rand(0.8, 2.2);
    const pink = Math.random() < 0.06;
    const color = pink ? '#ff8ac8' : t < 0.25 ? '#fff0c8' : t < 0.6 ? '#d8e2ff' : '#8fb0ff';
    const step = Math.round(t * opacitySteps);
    const key = color + ':' + step;
    if (!groups.has(key)) groups.set(key, { color, opacity: 1 - step / opacitySteps * 0.5, particles: [] });
    groups.get(key).particles.push({ x: radius * Math.cos(angle), y: radius * Math.sin(angle), size });
  }
  return [...groups.values()];
}

function drawGalaxyParticles(c, cx, cy, rotation, tilt, alpha) {
  const cosRotation = Math.cos(rotation), sinRotation = Math.sin(rotation);
  const cosTilt = Math.cos(tilt), sinTilt = Math.sin(tilt);
  // 色と明るさの近い粒をまとめて塗り、回転は各フレームの位置に反映する。
  for (const group of GALAXY_GROUPS) {
    c.fillStyle = group.color;
    c.globalAlpha = alpha * group.opacity;
    c.beginPath();
    for (const p of group.particles) {
      const x = p.x * cosRotation - p.y * sinRotation;
      const y = (p.x * sinRotation + p.y * cosRotation) * 0.55;
      c.rect(cx + x * cosTilt - y * sinTilt, cy + x * sinTilt + y * cosTilt, p.size, p.size);
    }
    c.fill();
  }
  c.globalAlpha = alpha;
}

function drawBackground(c, layer = 'all') {
  const far = layer !== 'sharp', near = layer !== 'blur';
  const cm = cmOf(game.camY);
  let i = -1;
  for (let k = 0; k < DEEP_STAGES.length; k++) if (cm >= DEEP_STAGES[k].cm) i = k;
  if (i < 0) {
    if (far && gameEl.classList.contains('bright')) gameEl.classList.remove('bright');
    drawLowerSky(c, layer);
  } else {
    const st = DEEP_STAGES[i];
    const t = clamp((cm - st.cm) / DEEP_FADE_CM, 0, 1);
    if (far) {
      if (t < 1) { if (i === 0) drawLowerSky(c, 'blur'); else drawDeepStage(c, DEEP_STAGES[i - 1], 1, cm); }
      drawDeepStage(c, st, t, cm);
      gameEl.style.background = t > 0.5 ? st.base : (i === 0 ? '#01010a' : DEEP_STAGES[i - 1].base);
      const bright = (t > 0.5 ? st.key : (i === 0 ? '' : DEEP_STAGES[i - 1].key)) === 'white';
      if (gameEl.classList.contains('bright') !== bright) gameEl.classList.toggle('bright', bright); // 白い背景では HUD を黒文字に
    }
    if (near) drawStars(c, lerp(i === 0 ? 1 : DEEP_STAGES[i - 1].stars, st.stars, t));
  }
  if (near) drawZoneMsg(c);
}
function fillGrad(c, top, bot) {
  const g = c.createLinearGradient(0, 0, 0, viewH);
  g.addColorStop(0, top); g.addColorStop(1, bot);
  c.fillStyle = g; c.fillRect(-20, -20, WORLD_WIDTH + 40, viewH + 40);
}
function shadeSphere(c, x, y, r, edge) { // 球体の陰影（左上が明るい）
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
  g.addColorStop(0, 'rgba(255,255,255,.18)'); g.addColorStop(0.6, 'rgba(0,0,0,0)'); g.addColorStop(1, edge || 'rgba(0,0,0,.7)');
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
}
function drawDeepStage(c, st, alpha, cm) {
  if (alpha <= 0) return;
  const W = WORLD_WIDTH, H = viewH, T = game.time;
  const dy = clamp(cm - st.cm, -200, 700) * 0.12;   // 登るにつれて少しずつ下へ流れる
  c.save();
  c.globalAlpha = alpha;
  switch (st.key) {
    case 'moon': {
      fillGrad(c, '#020308', '#11131c');
      drawSpaceObj(c, { kind: 'earth', r: 38 }, W * 0.26, H * 0.2 + dy * 0.6);
      const y0 = H * 0.66 + dy * 1.4, R = 1600;
      c.save();
      c.beginPath(); c.arc(W / 2, y0 + R, R, 0, Math.PI * 2); c.clip();
      const g = c.createLinearGradient(0, y0, 0, H);
      g.addColorStop(0, '#b4b6bd'); g.addColorStop(1, '#55575f');
      c.fillStyle = g; c.fillRect(-20, y0 - 10, W + 40, H - y0 + 40);
      for (const cr of CRATERS) {
        const cy = y0 + 18 + cr.d * (H - y0 + 40), cx = cr.x * W, k = 0.6 + cr.d * 0.6;
        c.fillStyle = 'rgba(70,72,80,.55)';
        c.beginPath(); c.ellipse(cx, cy, cr.r * k, cr.r * k * 0.32, 0, 0, Math.PI * 2); c.fill();
        c.strokeStyle = 'rgba(225,227,233,.55)'; c.lineWidth = 2;
        c.beginPath(); c.ellipse(cx, cy + 1, cr.r * k, cr.r * k * 0.32, 0, 0.1, Math.PI - 0.1); c.stroke();
      }
      c.restore();
      c.strokeStyle = 'rgba(200,220,255,.35)'; c.lineWidth = 3;
      c.beginPath(); c.arc(W / 2, y0 + R, R, Math.PI * 1.4, Math.PI * 1.6); c.stroke();
      break;
    }
    case 'jupiter': {
      fillGrad(c, '#030206', '#100a07');
      const cx = W * 0.6, cy = H * 0.6 + dy, R = 300;
      c.save();
      c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.clip();
      c.translate(cx, cy); c.rotate(-0.12);
      const bands = ['#e9d6b8', '#c99a6b', '#f3e6cf', '#b5774a', '#ead0a8', '#a8683f', '#f0dfc0', '#c28a5c', '#e2c29a'];
      const bh = (R * 2) / 22;
      for (let k = 0; k < 22; k++) {
        c.fillStyle = bands[k % bands.length];
        const y = -R + k * bh, wob = Math.sin(T * 0.5 + k) * 3;
        c.beginPath(); c.moveTo(-R, y + wob);
        for (let x = -R; x <= R; x += 40) c.lineTo(x, y + Math.sin(x * 0.03 + k + T * 0.3) * 3 + wob);
        c.lineTo(R, y + bh + 4); c.lineTo(-R, y + bh + 4); c.closePath(); c.fill();
      }
      c.fillStyle = '#c4553a'; c.beginPath(); c.ellipse(-70, 80, 58, 28, 0, 0, Math.PI * 2); c.fill();   // 大赤斑
      c.strokeStyle = '#eba585'; c.lineWidth = 5; c.stroke();
      c.restore();
      shadeSphere(c, cx, cy, R, 'rgba(0,0,0,.8)');
      c.fillStyle = '#e8d36a'; c.beginPath(); c.arc(W * 0.14, H * 0.2 + dy * 0.5, 7, 0, Math.PI * 2); c.fill(); // イオ
      c.fillStyle = '#dcd4c2'; c.beginPath(); c.arc(W * 0.3, H * 0.1 + dy * 0.5, 5, 0, Math.PI * 2); c.fill();  // エウロパ
      break;
    }
    case 'saturn': {
      fillGrad(c, '#020206', '#0b0814');
      const cx = W * 0.5, cy = H * 0.5 + dy, R = 120;
      const rings = [[1.35, '#cdb890', 9, 0.8], [1.55, '#e6d3ae', 16, 0.95], [1.78, '#bfa57c', 12, 0.85], [2.05, '#d9c49c', 18, 0.7], [2.3, '#a8916c', 6, 0.5]];
      const ringPass = (front) => {
        for (const [k, col, w, a] of rings) {
          c.save(); c.globalAlpha = alpha * a; c.translate(cx, cy); c.rotate(-0.32);
          c.strokeStyle = col; c.lineWidth = w;
          c.beginPath(); c.ellipse(0, 0, R * k, R * k * 0.26, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2); c.stroke();
          c.restore();
        }
      };
      ringPass(false);
      c.save();
      c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.clip();
      const sb = ['#efdcb2', '#e0c690', '#f5e7c6', '#d4b47c', '#ead7ad'];
      for (let k = 0; k < 12; k++) { c.fillStyle = sb[k % sb.length]; c.fillRect(cx - R, cy - R + k * (R / 6), R * 2, R / 6 + 1); }
      c.restore();
      shadeSphere(c, cx, cy, R);
      ringPass(true);
      c.fillStyle = '#e0b060'; c.beginPath(); c.arc(W * 0.85, H * 0.18 + dy * 0.5, 6, 0, Math.PI * 2); c.fill(); // タイタン
      break;
    }
    case 'sun': {
      fillGrad(c, '#1a0300', '#ff6a10');
      const R = 760, cx = W / 2, cy = H * 0.58 + R + dy * 0.6;
      const glow = c.createRadialGradient(cx, cy, R * 0.9, cx, cy, R * 1.35);
      glow.addColorStop(0, 'rgba(255,190,60,.9)'); glow.addColorStop(1, 'rgba(255,120,0,0)');
      c.fillStyle = glow; c.beginPath(); c.arc(cx, cy, R * 1.35, 0, Math.PI * 2); c.fill();
      const g = c.createRadialGradient(cx, cy, R * 0.75, cx, cy, R);
      g.addColorStop(0, '#fff7c8'); g.addColorStop(0.9, '#ffc21a'); g.addColorStop(1, '#ff7a00');
      c.fillStyle = g; c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.fill();
      c.save(); c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.clip();
      const top = cy - R;
      for (const gr of GRANULES) {
        c.globalAlpha = alpha * (0.25 + 0.2 * Math.sin(T * 2 + gr.ph));
        c.fillStyle = gr.ph > 3 ? '#fff3a0' : '#ff8c00';
        c.beginPath(); c.arc(gr.x * W, top + 10 + gr.y * (H - top), gr.r, 0, Math.PI * 2); c.fill();
      }
      c.globalAlpha = alpha * 0.7; c.fillStyle = '#7a2a00';
      c.beginPath(); c.ellipse(W * 0.3, top + 70, 16, 7, 0, 0, Math.PI * 2); c.fill();  // 黒点
      c.restore();
      // プロミネンス（炎の弧）
      c.globalAlpha = alpha * 0.8; c.strokeStyle = '#ff4a1a'; c.lineCap = 'round';
      for (const [px, h, w] of [[0.2, 70, 60], [0.62, 110, 80], [0.88, 60, 40]]) {
        const x0 = W * px, yb = cy - Math.sqrt(Math.max(0, R * R - (x0 - cx) ** 2)) + 4, hh = h + Math.sin(T * 1.5 + px * 9) * 12;
        c.lineWidth = 7; c.beginPath(); c.moveTo(x0 - w / 2, yb); c.bezierCurveTo(x0 - w / 2, yb - hh, x0 + w / 2, yb - hh, x0 + w / 2, yb); c.stroke();
      }
      break;
    }
    case 'solar': {
      fillGrad(c, '#010106', '#06061a');
      const cx = W / 2, cy = H * 0.42 + dy, tilt = -0.18, flat = 0.36;
      const sg = c.createRadialGradient(cx, cy, 2, cx, cy, 70);
      sg.addColorStop(0, 'rgba(255,240,180,1)'); sg.addColorStop(0.25, 'rgba(255,190,60,.8)'); sg.addColorStop(1, 'rgba(255,140,0,0)');
      c.fillStyle = sg; c.beginPath(); c.arc(cx, cy, 70, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#fff3b0'; c.beginPath(); c.arc(cx, cy, 14, 0, Math.PI * 2); c.fill();
      const P = [[34, 2.5, '#b0a090', 0.24], [50, 4, '#e8c070', 0.6], [68, 4.5, '#4a90e2', 1], [86, 3.5, '#d0603a', 1.9],
                 [138, 10, '#d9b58a', 11.9], [168, 8.5, '#e8d3a0', 29], [196, 6.5, '#9fe0f0', 84], [222, 6.5, '#4f6fe0', 165]];
      const pos = (a, ang) => {
        const x = a * Math.cos(ang), y = a * flat * Math.sin(ang);
        return [cx + x * Math.cos(tilt) - y * Math.sin(tilt), cy + x * Math.sin(tilt) + y * Math.cos(tilt)];
      };
      c.strokeStyle = 'rgba(255,255,255,.16)'; c.lineWidth = 1;
      for (const [a] of P) { c.beginPath(); c.ellipse(cx, cy, a, a * flat, tilt, 0, Math.PI * 2); c.stroke(); }
      c.fillStyle = 'rgba(200,190,170,.7)';
      for (const b of BELT) { const [x, y] = pos(b.r, b.a + T * 0.05); c.fillRect(x, y, b.s, b.s); }
      P.forEach(([a, r, col, per], k) => {
        const [x, y] = pos(a, k * 1.7 + T * 0.9 / Math.sqrt(per));
        c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
        if (k === 5) { c.strokeStyle = 'rgba(240,220,170,.8)'; c.lineWidth = 2; c.beginPath(); c.ellipse(x, y, r * 2, r * 0.6, -0.3, 0, Math.PI * 2); c.stroke(); }
        if (k === 2) { c.fillStyle = '#ccc'; c.beginPath(); c.arc(x + 7, y - 2, 1.5, 0, Math.PI * 2); c.fill(); }
      });
      break;
    }
    case 'galaxy': {
      fillGrad(c, '#010008', '#0a0420');
      const cx = W / 2, cy = H * 0.45 + dy, tilt = -0.35;
      const halo = c.createRadialGradient(cx, cy, 5, cx, cy, 230);
      halo.addColorStop(0, 'rgba(160,140,255,.35)'); halo.addColorStop(1, 'rgba(60,40,140,0)');
      c.fillStyle = halo; c.beginPath(); c.arc(cx, cy, 230, 0, Math.PI * 2); c.fill();
      drawGalaxyParticles(c, cx, cy, T * 0.04, tilt, alpha);
      const core = c.createRadialGradient(cx, cy, 2, cx, cy, 60);
      core.addColorStop(0, 'rgba(255,250,225,1)'); core.addColorStop(0.4, 'rgba(255,220,160,.5)'); core.addColorStop(1, 'rgba(255,200,120,0)');
      c.fillStyle = core; c.beginPath(); c.ellipse(cx, cy, 60, 40, tilt, 0, Math.PI * 2); c.fill();
      break;
    }
    case 'dark':   fillGrad(c, '#000000', '#000000'); break;
    case 'white':  fillGrad(c, '#ffffff', '#eeeef4'); break;
    case 'red':    fillGrad(c, '#6e0010', '#e3102c'); break;
    case 'purple': fillGrad(c, '#22063e', '#7a2ac0'); break;
  }
  c.restore();
}
function drawSpaceObj(c, o, x, y) {
  if (o.kind === 'earth') {
    const eg = c.createRadialGradient(x - 15, y - 15, 5, x, y, o.r);
    eg.addColorStop(0, '#6fc3ff'); eg.addColorStop(0.7, '#1e6fd0'); eg.addColorStop(1, '#0b3170');
    c.fillStyle = eg; c.beginPath(); c.arc(x, y, o.r, 0, Math.PI * 2); c.fill();
    c.save(); c.beginPath(); c.arc(x, y, o.r, 0, Math.PI * 2); c.clip();
    c.fillStyle = '#4caf50';
    c.beginPath(); c.ellipse(x - 14, y - 8, 16, 11, 0.5, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.ellipse(x + 18, y + 14, 12, 18, -0.4, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(255,255,255,.7)';
    c.beginPath(); c.ellipse(x + 4, y - 22, 20, 4, 0.1, 0, Math.PI * 2); c.ellipse(x - 10, y + 24, 16, 3.5, -0.1, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(0,0,20,.35)'; c.beginPath(); c.arc(x + 18, y + 12, o.r, 0, Math.PI * 2); c.fill(); // 影
    c.restore();
    c.strokeStyle = 'rgba(140,200,255,.6)'; c.lineWidth = 3;
    c.beginPath(); c.arc(x, y, o.r + 1.5, 0, Math.PI * 2); c.stroke(); // 大気
    return;
  }
  if (o.kind === 'ringed') {
    c.strokeStyle = o.ring; c.lineWidth = 5;
    c.beginPath(); c.ellipse(x, y, o.r * 1.7, o.r * 0.4, -0.35, Math.PI, Math.PI * 2); c.stroke();
  }
  const pg = c.createRadialGradient(x - o.r * 0.4, y - o.r * 0.4, o.r * 0.1, x, y, o.r);
  pg.addColorStop(0, o.c1); pg.addColorStop(1, o.c2);
  c.fillStyle = pg; c.beginPath(); c.arc(x, y, o.r, 0, Math.PI * 2); c.fill();
  if (o.kind === 'ringed') {
    c.strokeStyle = 'rgba(0,0,0,.12)'; c.lineWidth = 3;
    c.beginPath(); c.ellipse(x, y - 6, o.r * 0.95, 4, 0, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = o.ring; c.lineWidth = 5;
    c.beginPath(); c.ellipse(x, y, o.r * 1.7, o.r * 0.4, -0.35, 0, Math.PI); c.stroke();
  }
}
function drawCloud(c, x, y, s) {
  c.beginPath();
  c.arc(x, y, 18 * s, 0, Math.PI * 2);
  c.arc(x + 20 * s, y - 8 * s, 22 * s, 0, Math.PI * 2);
  c.arc(x + 44 * s, y, 16 * s, 0, Math.PI * 2);
  c.rect(x, y, 44 * s, 16 * s);
  c.fill();
}
const toScreenY = (y) => viewH - (y - game.camY);

function drawBranchShape(w, color, dark, leaves, jagLeft, jagRight) {
  // 原点 = 上面の中央。y下向き
  const t = BAR_THICKNESS, hw = w / 2;
  ctx.fillStyle = color;
  ctx.beginPath();
  if (jagLeft) { ctx.moveTo(-hw, 0); ctx.lineTo(-hw + 4, t * 0.3); ctx.lineTo(-hw - 2, t * 0.6); ctx.lineTo(-hw + 3, t); }
  else { ctx.moveTo(-hw + t / 2, 0); ctx.arc(-hw + t / 2, t / 2, t / 2, -Math.PI / 2, Math.PI / 2, true); }
  if (jagRight) { ctx.lineTo(hw - 3, t); ctx.lineTo(hw + 2, t * 0.6); ctx.lineTo(hw - 4, t * 0.3); ctx.lineTo(hw, 0); }
  else { ctx.lineTo(hw - t / 2, t); ctx.arc(hw - t / 2, t / 2, t / 2, Math.PI / 2, -Math.PI / 2, true); }
  ctx.closePath();
  ctx.fill();
  // 木目
  ctx.strokeStyle = dark; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-hw * 0.7, t * 0.55); ctx.lineTo(-hw * 0.2, t * 0.55);
  ctx.moveTo(hw * 0.05, t * 0.4); ctx.lineTo(hw * 0.6, t * 0.4);
  ctx.stroke();
  // 葉っぱ
  for (const l of leaves) {
    const lx = l.t * w;
    if (lx < -hw + 6 || lx > hw - 6) continue;
    ctx.save();
    ctx.translate(lx, l.up ? 0 : t);
    ctx.rotate((l.up ? -0.6 : 0.6) + l.rot);
    ctx.fillStyle = '#4caf50';
    ctx.beginPath(); ctx.ellipse(0, l.up ? -7 * l.s : 7 * l.s, 4 * l.s, 8 * l.s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#2e7d32'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, l.up ? -13 * l.s : 13 * l.s); ctx.stroke();
    ctx.restore();
  }
}
function mixHex(c1, c2, t) {
  const a = [1, 3, 5].map(i => parseInt(c1.substr(i, 2), 16));
  const b = [1, 3, 5].map(i => parseInt(c2.substr(i, 2), 16));
  return rgb(a.map((v, i) => lerp(v, b[i], t)));
}
function drawBars() {
  const bt = currentBreakTime();
  for (const b of game.bars) {
    const sy = toScreenY(b.y);
    if (b.ground) {
      if (sy > viewH + 20) continue;
      ctx.fillStyle = '#6b4a2b'; ctx.fillRect(-10, sy + 10, WORLD_WIDTH + 20, viewH);
      ctx.fillStyle = '#5cbf4a'; ctx.fillRect(-10, sy, WORLD_WIDTH + 20, 14);
      ctx.fillStyle = '#4aa83a';
      for (let x = 0; x < WORLD_WIDTH; x += 14) { ctx.beginPath(); ctx.moveTo(x, sy + 1); ctx.lineTo(x + 5, sy - 7); ctx.lineTo(x + 9, sy + 1); ctx.fill(); }
      continue;
    }
    if (b.state === 'ok') {
      if (sy < -40 || sy > viewH + 40) continue;
      // 警告：時間経過で 茶 → 赤 に変色し、だんだん激しく揺れる
      const k = clamp((b.standT / bt - (1 - BAR_WARN_RATIO)) / BAR_WARN_RATIO, 0, 1);
      const shakeX = k > 0 ? Math.sin(game.time * 55 + b.seed) * 2.8 * k : 0;
      const shakeY = k > 0 ? Math.cos(game.time * 47 + b.seed) * 1.2 * k : 0;
      ctx.save();
      ctx.translate(b.x + shakeX, sy + shakeY);
      drawBranchShape(b.w, mixHex('#9a6534', '#e0452e', k), mixHex('#6d4522', '#8e1e12', k), b.leaves, false, false);
      if (k > 0.3) { // ひび
        ctx.strokeStyle = 'rgba(40,10,0,' + (k * 0.9) + ')'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(3, 4); ctx.lineTo(-2, 7); ctx.lineTo(2, BAR_THICKNESS); ctx.stroke();
      }
      ctx.restore();
    } else {
      // 折れたバー：真ん中から割れて回転しながら落ちる
      const alpha = clamp(1 - (b.breakT - 1.2) / 1, 0, 1);
      ctx.globalAlpha = alpha;
      for (const p of b.pieces) {
        const py = toScreenY(p.y);
        if (py > viewH + 60) continue;
        ctx.save();
        ctx.translate(p.x, py);
        ctx.rotate(p.rot * 0.25);
        drawBranchShape(p.w, '#7d5230', '#4f3218', [], p.side === 1, p.side === -1);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    }
  }
}
/* ---------- アイテムアイコン（ゲーム中とタイトル画面の説明で共通） ---------- */
function shadeHex(hex, amt) { // amt > 0 で白に、< 0 で黒に近づける
  const c = [1, 3, 5].map(i => parseInt(hex.substr(i, 2), 16));
  const to = amt > 0 ? 255 : 0, a = Math.abs(amt);
  return rgb(c.map(v => lerp(v, to, a)));
}
function roundRectPath(c, x, y, w, h, r) {
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
function itemShapePath(c, square, r) {
  c.beginPath();
  if (square) roundRectPath(c, -r, -r, r * 2, r * 2, r * 0.28);
  else c.arc(0, 0, r, 0, Math.PI * 2);
}
function sparkle(c, x, y, r) { // 4方向のきらめき
  c.beginPath();
  c.moveTo(x, y - r); c.quadraticCurveTo(x, y, x + r, y); c.quadraticCurveTo(x, y, x, y + r);
  c.quadraticCurveTo(x, y, x - r, y); c.quadraticCurveTo(x, y, x, y - r); c.fill();
}
// 原点中心・半径 R に描く。t = ITEM_TYPES の要素、time = アニメーション用の時間
function drawItemIcon(c, t, R, time) {
  const square = t.group === 'bar';
  const base = t.color, light = shadeHex(base, 0.5), dark = shadeHex(base, -0.45);
  c.save();
  c.scale(R / 16, R / 16);
  // 白いふち＋濃い外線
  itemShapePath(c, square, 17.6); c.fillStyle = dark; c.fill();
  itemShapePath(c, square, 16.4); c.fillStyle = '#fff'; c.fill();
  // 本体（グラデーション）
  const g = c.createLinearGradient(-8, -15, 8, 15);
  g.addColorStop(0, light); g.addColorStop(0.45, base); g.addColorStop(1, dark);
  itemShapePath(c, square, 14.6); c.fillStyle = g; c.fill();
  c.save();
  itemShapePath(c, square, 14.6); c.clip();
  // 内側の放射状の光
  const rg = c.createRadialGradient(0, -4, 1, 0, -4, 14);
  rg.addColorStop(0, 'rgba(255,255,255,.45)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = rg; c.fillRect(-16, -16, 32, 32);

  if (!square) {
    // ── グラビティ：環のある惑星が浮かぶ ──
    const py = -4 + Math.sin(time * 2.2) * 0.8;   // ふわふわ上下
    const tilt = -0.38;
    c.lineWidth = 1.7; c.strokeStyle = 'rgba(255,255,255,.95)';
    c.beginPath(); c.ellipse(0, py, 11.5, 3.6, tilt, Math.PI, Math.PI * 2); c.stroke(); // 環（奥）
    const pg = c.createRadialGradient(-2, py - 2.5, 0.5, 0, py, 6.2);
    pg.addColorStop(0, '#ffffff'); pg.addColorStop(0.55, light); pg.addColorStop(1, shadeHex(base, -0.15));
    c.fillStyle = pg; c.beginPath(); c.arc(0, py, 6, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(0,0,0,.12)';
    c.beginPath(); c.arc(2.2, py + 1.5, 1.3, 0, Math.PI * 2); c.arc(-1.5, py + 2.8, 0.8, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.ellipse(0, py, 11.5, 3.6, tilt, 0, Math.PI); c.stroke();            // 環（手前）
    // 上向きの矢印（重力が弱い＝浮く）
    c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 1.4; c.lineCap = 'round'; c.lineJoin = 'round';
    for (const ax of [-9.5, 9.5]) {
      const ay = 1 + ((time * 6 + (ax > 0 ? 2 : 0)) % 4) * -0.5;
      c.beginPath(); c.moveTo(ax - 2, ay); c.lineTo(ax, ay - 2.2); c.lineTo(ax + 2, ay); c.stroke();
    }
    c.fillStyle = '#fff';
    const tw = 0.6 + 0.4 * Math.sin(time * 5);
    sparkle(c, -8, -11, 2.2 * tw); sparkle(c, 9, -10, 1.5 * (1.4 - tw));
  } else {
    // ── 枝強化：つやのある大きな葉っぱ ──
    c.save();
    c.translate(0, -3.5 + Math.sin(time * 2.4) * 0.5);
    c.rotate(-0.55 + Math.sin(time * 1.8) * 0.06);   // そよそよ揺れる
    const leaf = () => {
      c.beginPath();
      c.moveTo(0, 9);                                   // 付け根
      c.bezierCurveTo(-9.5, 4, -9, -6, 0, -12.5);       // 左の縁
      c.bezierCurveTo(9, -6, 9.5, 4, 0, 9);             // 右の縁
      c.closePath();
    };
    // 影
    c.save(); c.translate(1.2, 1.4); leaf(); c.fillStyle = 'rgba(0,0,0,.25)'; c.fill(); c.restore();
    // 葉の本体
    leaf();
    const lg = c.createLinearGradient(-8, -12, 8, 9);
    lg.addColorStop(0, '#b6f27a'); lg.addColorStop(0.5, '#4cbb4a'); lg.addColorStop(1, '#1f7a32');
    c.fillStyle = lg; c.fill();
    c.lineWidth = 1.1; c.strokeStyle = '#ffffff'; c.stroke();
    // 葉脈
    c.strokeStyle = 'rgba(230,255,200,.9)'; c.lineCap = 'round';
    c.lineWidth = 1.1;
    c.beginPath(); c.moveTo(0, 8); c.quadraticCurveTo(0.6, -2, 0, -10.5); c.stroke();
    c.lineWidth = 0.75;
    c.beginPath();
    for (const [y0, dy] of [[4, 3.2], [-0.5, 3.4], [-5, 3]]) {
      c.moveTo(0.3, y0); c.quadraticCurveTo(3, y0 - 1.2, 5.2, y0 - dy);
      c.moveTo(0.1, y0); c.quadraticCurveTo(-2.8, y0 - 1.2, -5, y0 - dy);
    }
    c.stroke();
    // 茎
    c.strokeStyle = '#6b4a1f'; c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(0, 8.5); c.quadraticCurveTo(-0.6, 11, -2, 12.5); c.stroke();
    // 葉のつや
    c.fillStyle = 'rgba(255,255,255,.45)';
    c.beginPath(); c.ellipse(-3.2, -4, 1.3, 3.6, 0.35, 0, Math.PI * 2); c.fill();
    c.restore();
    // きらめき
    c.fillStyle = 'rgba(255,255,255,.95)';
    const tw = 0.5 + 0.5 * Math.sin(time * 4);
    sparkle(c, 10, -11, 2.4 * tw + 0.6);
    sparkle(c, -10.5, 1, 1.6 * (1 - tw) + 0.4);
  }
  // 上部のツヤ
  c.fillStyle = 'rgba(255,255,255,.22)';
  c.beginPath(); c.ellipse(-3, -12, 12, 5, -0.2, 0, Math.PI * 2); c.fill();
  c.restore(); // clip 解除

  // 効果値のラベル（下部のピル）
  c.font = '800 7.6px system-ui, -apple-system, sans-serif';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  const w = c.measureText(t.label).width + 6;
  c.beginPath(); roundRectPath(c, -w / 2, 6.6, w, 8.6, 4.3);
  c.fillStyle = 'rgba(0,0,0,.55)'; c.fill();
  c.lineWidth = 0.8; c.strokeStyle = 'rgba(255,255,255,.7)'; c.stroke();
  c.fillStyle = '#fff'; c.fillText(t.label, 0, 11.1);
  c.restore();
}
function drawItems() {
  for (const it of game.items) {
    const sy = toScreenY(it.y) + Math.sin(game.time * 3 + it.phase) * 5;
    if (sy < -30 || sy > viewH + 30) continue;
    const t = it.type;
    const square = t.group === 'bar';
    const pulse = 1 + Math.sin(game.time * 5 + it.phase) * 0.1;
    ctx.save();
    ctx.translate(it.x, sy);
    // 後光
    const glow = ctx.createRadialGradient(0, 0, 8, 0, 0, 27 * pulse);
    glow.addColorStop(0, t.color + 'aa'); glow.addColorStop(1, t.color + '00');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(0, 0, 27 * pulse, 0, Math.PI * 2); ctx.fill();
    if (square) ctx.rotate(Math.sin(game.time * 2 + it.phase) * 0.08);
    drawItemIcon(ctx, t, 19, game.time + it.phase);
    ctx.restore();
  }
}
function drawStar(x, y, r, rot) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = rot + i * Math.PI / 5 - Math.PI / 2;
    const rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath(); ctx.fill();
}
function drawFrog(sx, sy) {
  const e = frog.legExt;
  const ext = clamp(e, 0, 1);
  const crouch = clamp(-e, 0, 1);
  const dead = frog.state === 'dead';
  const bodyOff = 16 + 26 * ext - 8 * crouch;   // 足元から体の下端までの高さ
  const sq = frog.squash;
  const rx = 21 * (1 + sq * 0.15 + crouch * 0.12);
  const ry = 17 * (1 - sq * 0.15 - crouch * 0.1 + ext * 0.04);
  const by = sy - bodyOff - ry + 4;            // 体の中心

  // 後ろ足（太もも → すね → 足先）
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const s of [-1, 1]) {
    const hipX = sx + s * 11, hipY = by + ry * 0.55;
    const footX = sx + s * lerp(17, 7, ext), footY = sy - 2;
    const midX = (hipX + footX) / 2, midY = (hipY + footY) / 2;
    const kneeFoldX = sx + s * (27 + crouch * 6), kneeFoldY = midY - 3;
    const kneeX = lerp(kneeFoldX, midX + s * 2, ext), kneeY = lerp(kneeFoldY, midY, ext);
    ctx.strokeStyle = '#2f8a3a'; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(hipX, hipY); ctx.lineTo(kneeX, kneeY); ctx.lineTo(footX, footY); ctx.stroke();
    ctx.strokeStyle = '#46b04f'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(hipX, hipY); ctx.lineTo(kneeX, kneeY); ctx.lineTo(footX, footY); ctx.stroke();
    // 水かき
    ctx.fillStyle = '#2f8a3a';
    ctx.beginPath(); ctx.ellipse(footX + s * 5, footY + 1, 8, 3.5, 0, 0, Math.PI * 2); ctx.fill();
  }
  // 前足の腕（体の後ろに描き、肩は体で隠す）
  ctx.strokeStyle = '#3fa548'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(sx + s * 10, by + 4); ctx.lineTo(sx + s * 13, by + ry + 2 - ext * 3); ctx.stroke();
  }
  // 体
  ctx.fillStyle = '#5cc85c';
  ctx.beginPath(); ctx.ellipse(sx, by, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#2f8a3a'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#d4f5b0';
  ctx.beginPath(); ctx.ellipse(sx, by + ry * 0.3, rx * 0.6, ry * 0.55, 0, 0, Math.PI * 2); ctx.fill();
  // 前足の手（体の下からのぞく、指つきの水かき）
  for (const s of [-1, 1]) {
    const hx = sx + s * 13, hy = by + ry + 2 - ext * 3;
    ctx.fillStyle = '#3fa548';
    ctx.beginPath(); ctx.ellipse(hx, hy, 5.5, 3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#5cc85c';
    for (const fx of [-3.5, 0, 3.5]) { ctx.beginPath(); ctx.arc(hx + fx, hy + 2.2, 1.7, 0, Math.PI * 2); ctx.fill(); }
  }
  // 目
  const look = clamp(frog.vx / MOVE_SPEED, -1, 1) * 2.5;
  const lookY = frog.state === 'air' ? clamp(-frog.vy / 600, -1, 1) * 2 : 0;
  for (const s of [-1, 1]) {
    const ex = sx + s * 10, ey = by - ry + 1;
    ctx.fillStyle = '#5cc85c';
    ctx.beginPath(); ctx.arc(ex, ey, 10, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#2f8a3a'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(ex, ey - 1, 7.5, 0, Math.PI * 2); ctx.fill();
    if (dead) {
      // 目を回す（ぐるぐる）
      ctx.strokeStyle = '#222'; ctx.lineWidth = 1.6;
      ctx.beginPath();
      const rot = game.time * 8 * s;
      for (let a = 0; a < Math.PI * 5; a += 0.3) {
        const r = a * 1.1 / Math.PI * 1.2;
        ctx.lineTo(ex + Math.cos(a + rot) * r, ey - 1 + Math.sin(a + rot) * r);
      }
      ctx.stroke();
    } else {
      ctx.fillStyle = '#1b1b1b';
      ctx.beginPath(); ctx.arc(ex + look, ey - 1 + lookY, 3.8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(ex + look + 1.3, ey - 2.5 + lookY, 1.3, 0, Math.PI * 2); ctx.fill();
    }
  }
  // ほっぺ・口
  ctx.fillStyle = 'rgba(255,120,140,.55)';
  ctx.beginPath(); ctx.ellipse(sx - 14, by + 2, 4, 2.5, 0, 0, Math.PI * 2); ctx.ellipse(sx + 14, by + 2, 4, 2.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#1f5f26'; ctx.lineWidth = 2;
  ctx.beginPath();
  if (dead) { ctx.moveTo(sx - 7, by + 2); ctx.quadraticCurveTo(sx - 3.5, by - 1, sx, by + 2); ctx.quadraticCurveTo(sx + 3.5, by + 5, sx + 7, by + 2); }
  else if (frog.state === 'air' && frog.jumping) { ctx.ellipse(sx, by + 2, 3, 2.5, 0, 0, Math.PI * 2); }
  else ctx.arc(sx, by - 1, 6, 0.2 * Math.PI, 0.8 * Math.PI);
  ctx.stroke();
  // 死亡：頭の上をまわる星
  if (dead) {
    ctx.fillStyle = '#ffe066';
    for (let i = 0; i < 3; i++) {
      const a = game.time * 4 + i * Math.PI * 2 / 3;
      drawStar(sx + Math.cos(a) * 24, by - ry - 14 + Math.sin(a) * 6, 5, game.time * 3);
    }
  }
}
function drawParticles() {
  for (const p of game.particles) {
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, toScreenY(p.y) - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

// 遠景を縮小したキャンバスに描き、ぼかして拡大して貼る（縮小で処理を軽くし、拡大の補間でもぼける）
const bgCv = document.createElement('canvas');
const bgCtx = bgCv.getContext('2d');
const CAN_FILTER = typeof ctx.filter === 'string';
function drawBlurredBackdrop(ox, oy) {
  const down = 4;                                    // 縮小率
  const w = Math.max(1, Math.ceil(cv.width / down)), h = Math.max(1, Math.ceil(cv.height / down));
  if (bgCv.width !== w || bgCv.height !== h) { bgCv.width = w; bgCv.height = h; }
  const k = scale * dpr / down;
  bgCtx.setTransform(k, 0, 0, k, 0, 0);
  drawBackground(bgCtx, 'blur');
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, ox * dpr, oy * dpr);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  if (CAN_FILTER) ctx.filter = `blur(${BG_BLUR * scale * dpr * 0.5}px)`;
  const m = BG_BLUR * scale * dpr * 1.5;             // 端がぼけて透けないよう少し大きめに貼る
  ctx.drawImage(bgCv, -m, -m, cv.width + m * 2, cv.height + m * 2);
  ctx.restore();
}
function render() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  const s = scale * dpr;
  let ox = 0, oy = 0;
  if (game.shake > 0) { const k = game.shake * 16; ox = rand(-k, k); oy = rand(-k, k); }
  ctx.setTransform(s, 0, 0, s, ox * dpr, oy * dpr);

  if (BG_BLUR > 0) {
    drawBlurredBackdrop(ox, oy);
    drawBackground(ctx, 'sharp');
  } else drawBackground(ctx);
  drawRankLines();
  drawBars();
  drawItems();
  drawParticles();
  // カエル（左右がつながっているので、端では反対側にも描く）
  const sy = toScreenY(frog.y);
  drawFrog(frog.x, sy);
  if (frog.x < 45) drawFrog(frog.x + WORLD_WIDTH, sy);
  if (frog.x > WORLD_WIDTH - 45) drawFrog(frog.x - WORLD_WIDTH, sy);
  drawPopTexts();
  drawRankMessage();
}
function drawPopTexts() {
  for (const p of game.popTexts) {
    const sy = toScreenY(p.y) - 20 - p.t * 40;
    ctx.globalAlpha = clamp(1.6 - p.t * 1.5, 0, 1);
    ctx.font = '900 16px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.strokeText(p.text, p.x, sy);
    ctx.fillStyle = '#fff'; ctx.fillText(p.text, p.x, sy);
  }
  ctx.globalAlpha = 1;
}
function drawRankLines() {
  for (const l of game.rankLines) {
    const sy = toScreenY(l.y);
    if (sy < -20 || sy > viewH + 20) continue;
    const col = l.passed ? 'rgba(255,255,255,.45)' : l.rank <= 3 ? '#ffd23f' : '#ff9f5a';
    ctx.save();
    ctx.strokeStyle = col; ctx.lineWidth = l.passed ? 1.5 : 2.5;
    ctx.setLineDash([10, 7]); ctx.lineDashOffset = -game.time * 20;
    ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(WORLD_WIDTH, sy); ctx.stroke();
    ctx.setLineDash([]);
    // ラベル：［順位バッジ］名前　記録
    ctx.globalAlpha = l.passed ? 0.6 : 1;
    let name = l.name;
    ctx.font = '800 13px system-ui, -apple-system, sans-serif';
    while (ctx.measureText(name).width > 150 && name.length > 1) name = name.slice(0, -1);
    if (name !== l.name) name += '…';
    const rankTxt = `${l.rank}位`, scoreTxt = `${l.score}cm`;
    ctx.font = '900 12px system-ui, -apple-system, sans-serif';
    const rw = ctx.measureText(rankTxt).width + 12;
    ctx.font = '800 13px system-ui, -apple-system, sans-serif';
    const nw = ctx.measureText(name).width;
    ctx.font = '700 11px system-ui, -apple-system, sans-serif';
    const sw = ctx.measureText(scoreTxt).width;
    const w = 4 + rw + 6 + nw + 8 + sw + 10, h = 22;
    const ly = sy < 90 ? sy + 15 : sy - 15; // 画面上端付近では HUD と重ならないよう線の下に出す
    let x = WORLD_WIDTH - w - 4;
    ctx.fillStyle = 'rgba(0,0,0,.62)';
    ctx.beginPath(); roundRectPath(ctx, x, ly - h / 2, w, h, h / 2); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.stroke();
    // 順位バッジ
    x += 4;
    ctx.fillStyle = l.passed ? 'rgba(255,255,255,.5)' : col;
    ctx.beginPath(); roundRectPath(ctx, x, ly - 8, rw, 16, 8); ctx.fill();
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#2a1a00'; ctx.font = '900 12px system-ui, -apple-system, sans-serif';
    ctx.fillText(rankTxt, x + 6, ly + 0.5);
    x += rw + 6;
    ctx.fillStyle = '#fff'; ctx.font = '800 13px system-ui, -apple-system, sans-serif';
    ctx.fillText(name, x, ly + 0.5);
    x += nw + 8;
    ctx.fillStyle = l.passed ? '#ddd' : col; ctx.font = '700 11px system-ui, -apple-system, sans-serif';
    ctx.fillText(scoreTxt, x, ly + 0.5);
    ctx.restore();
  }
}
function drawRankMessage() {
  if (game.rankMsgT <= 0) return;
  const a = clamp(game.rankMsgT, 0, 1) * clamp((2.8 - game.rankMsgT) * 4, 0, 1);
  const y = viewH * 0.4, pop = 1 + Math.max(0, 0.25 - (2.8 - game.rankMsgT)) * 1.2;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(WORLD_WIDTH / 2, y); ctx.scale(pop, pop);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '900 19px system-ui, -apple-system, sans-serif';
  const w1 = ctx.measureText(game.rankMsg).width;
  ctx.font = '800 14px system-ui, -apple-system, sans-serif';
  const w2 = ctx.measureText(game.rankMsgSub || '').width;
  const w = Math.min(WORLD_WIDTH - 16, Math.max(w1, w2) + 34);
  ctx.fillStyle = 'rgba(0,0,0,.65)';
  ctx.beginPath(); roundRectPath(ctx, -w / 2, -30, w, 60, 22); ctx.fill();
  ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = '#ffe066'; ctx.font = '900 19px system-ui, -apple-system, sans-serif';
  ctx.fillText(game.rankMsg, 0, -9, w - 20);
  ctx.fillStyle = '#fff'; ctx.font = '800 14px system-ui, -apple-system, sans-serif';
  ctx.fillText(game.rankMsgSub || '', 0, 15, w - 20);
  ctx.restore();
}

/* ---------------- ループ ---------------- */
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); // タブ復帰時などの巨大 dt を抑制
  last = now;
  update(dt);
  render();
  if (game.state === 'title') drawLegendIcons(game.time);
  drawStockIcons();
  requestAnimationFrame(loop);
}

/* ---------------- グラビティのストック ---------------- */
function renderStock(added) {
  const slots = $('stockSlots');
  slots.textContent = '';
  game.gravStock.forEach((t, i) => {
    const b = document.createElement('button');
    b.className = 'stockbtn' + (added && i === game.gravStock.length - 1 ? ' new' : '');
    b.setAttribute('aria-label', `${t.name} を使う`);
    const c = document.createElement('canvas'); c.dataset.idx = i;
    const k = document.createElement('span'); k.className = 'key'; k.textContent = i === 0 ? 'Shift' : i + 1;
    b.append(c, k);
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); useStock(i); });
    slots.append(b);
  });
  $('stock').classList.toggle('hidden', !(game.state === 'playing' && game.gravStock.length));
  drawStockIcons();
}
function drawStockIcons() {
  if ($('stock').classList.contains('hidden')) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 3), size = 58;
  for (const c of $('stockSlots').querySelectorAll('canvas')) {
    const t = game.gravStock[+c.dataset.idx];
    if (!t) continue;
    if (c.width !== size * ratio) { c.width = size * ratio; c.height = size * ratio; }
    const x = c.getContext('2d');
    x.setTransform(ratio, 0, 0, ratio, size / 2 * ratio, size / 2 * ratio);
    x.clearRect(-size, -size, size * 2, size * 2);
    drawItemIcon(x, t, 24, game.time);
  }
}
function useStock(i) {
  if (game.state !== 'playing' || !game.gravStock[i]) return;
  const t = game.gravStock.splice(i, 1)[0];
  game.fx.gravity = { type: t, remain: t.duration }; // 今のグラビティ効果と入れ替え
  track('stock_use', { item: itemKey(t) });
  renderStock();
  for (let k = 0; k < 18; k++) {
    const a = (k / 18) * Math.PI * 2;
    spawnParticle(frog.x, frog.y + 30, Math.cos(a) * 180, Math.sin(a) * 180, t.color, 0.55, 3.5);
  }
  game.popTexts.push({ x: frog.x, y: frog.y + 40, text: t.name + '！', color: t.color, t: 0 });
}

/* ---------------- ランキング ---------------- */
const ranking = { list: [], online: false, error: false, myId: null };
const sortRank = (a, b) => b.score - a.score || a.time - b.time;
function loadLocalRanking() {
  try { const l = JSON.parse(localStorage.getItem(RANK_LOCAL_KEY) || '[]'); return Array.isArray(l) ? l.sort(sortRank).slice(0, RANK_MAX) : []; }
  catch (e) { return []; }
}
async function fetchRanking() {
  if (location.protocol !== 'file:') {
    try {
      const r = await fetch(RANK_API, { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      ranking.list = (j.ranking || []).sort(sortRank); ranking.online = true; ranking.error = false;
      renderTop10();
      return ranking.list;
    } catch (e) {
      // Web で公開している時は端末内ランキングに切り替えない（全端末で同じランキングを見せるため）
      ranking.online = false; ranking.error = true;
      renderTop10();
      return ranking.list;
    }
  }
  // ファイルを直接開いた時（file://）だけ、この端末内のランキングを使う
  ranking.list = loadLocalRanking(); ranking.online = false; ranking.error = false;
  renderTop10();
  return ranking.list;
}
function qualifies(score) {
  return score > 0 && (ranking.list.length < RANK_MAX || score > ranking.list[RANK_MAX - 1].score);
}
function expectedRank(score) { return ranking.list.filter(e => e.score >= score).length + 1; }
// ゲーム開始時にサーバーから登録用トークンをもらう（改ざん対策：トークンが無い記録は登録できない）
async function requestRankToken() {
  game.rankToken = null;
  if (location.protocol === 'file:') return;
  const round = game.round;
  try {
    const r = await fetch(RANK_API + '?action=start', { method: 'POST' });
    if (!r.ok) return;
    const j = await r.json();
    if (game.round === round && typeof j.token === 'string') game.rankToken = j.token;
  } catch (e) { /* 取れなければこのプレイは登録不可 */ }
}
async function postScore(name, score) {
  if (location.protocol !== 'file:') {
    let r;
    if (!game.rankToken) throw Object.assign(new Error('このプレイは開始時にサーバーへ接続できなかったため、登録できません'), { fatal: true });
    try {
      r = await fetch(RANK_API, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, score, token: game.rankToken }) });
    } catch (e) { throw new Error('ランキングサーバーに接続できません'); }
    if (r.status === 429) throw new Error('少し待ってからもう一度お試しください');
    if (r.status === 403 || r.status === 422) { game.rankToken = null; throw Object.assign(new Error('この記録は登録できませんでした'), { fatal: true }); }
    if (!r.ok) throw new Error('ランキングサーバーに接続できません');
    const j = await r.json();
    ranking.list = (j.ranking || []).sort(sortRank); ranking.online = true; ranking.error = false;
    renderTop10();
    return { rank: j.rank, id: j.id, offerClaim: j.offerClaim || null, offerNote: j.offerNote || null };
  }
  const entry = { id: Math.random().toString(36).slice(2, 14), name, score, time: Date.now() };
  const list = loadLocalRanking(); list.push(entry); list.sort(sortRank);
  const kept = list.slice(0, RANK_MAX);
  try { localStorage.setItem(RANK_LOCAL_KEY, JSON.stringify(kept)); } catch (e) {}
  ranking.list = kept;
  const idx = kept.findIndex(e => e.id === entry.id);
  return { rank: idx < 0 ? null : idx + 1, id: entry.id };
}
function setupRankLines() {
  game.rankLines = ranking.list.slice(0, RANK_LINE_COUNT).map((e, i) => ({
    rank: i + 1, name: e.name, score: e.score, y: e.score / CM_PER_JUMP * JUMP_HEIGHT, passed: false,
  }));
}
function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
/* ---- 名前（この端末に保存。未登録なら空） ---- */
function getName() { try { return (localStorage.getItem(NAME_KEY) || '').trim(); } catch (e) { return ''; } }
function setName(n) { try { localStorage.setItem(NAME_KEY, n); } catch (e) {} updateNameLabel(); }
function updateNameLabel() { /* トップ画面の名前表示は廃止 */ }

/* ---- ゲームオーバー時のランキング欄 ---- */
function renderRankBox() {
  const box = $('rankBox'); box.textContent = '';
  const score = game.lastScore;
  const scope = ranking.online ? '' : '（この端末だけのランキング）';
  if (game.submitted) return;
  if (ranking.error) {
    box.append(el('div', null, 'ランキングサーバーに接続できません'));
    const retry = el('button', 'btn3', 'もう一度試す');
    retry.addEventListener('click', () => { box.textContent = 'ランキングを確認中…'; fetchRanking().then(renderRankBox); });
    box.append(retry);
    return;
  }
  if (!qualifies(score)) {
    const last = ranking.list[RANK_MAX - 1];
    box.append(el('div', null, 'ランキング圏外'));
    if (last) box.append(el('div', 'sub2', `100位は ${last.score} cm`));
    if (scope) box.append(el('div', 'sub2', scope));
    return;
  }
  game.expectedRank = expectedRank(score);
  // ランクインしたら毎回名前を入力してもらう。登録が終わるまでトップへは戻らない
  game.awaitingName = true;
  clearTimeout(game.overTimer); game.overTimer = null;
  const head = el('div'); head.append('ランキング '); head.append(el('b', null, game.expectedRank + '位')); head.append(' に入りました！');
  const btn = el('button', 'btn3', '名前を登録してランキングに載せる');
  btn.addEventListener('click', () => openNameModal('rank'));
  box.append(head, btn);
  if (scope) box.append(el('div', 'sub2', scope));
  if (game.state === 'over') openNameModal('rank');
  else if (game.state === 'dying') game.pendingNameModal = true;
}
async function registerScore() {
  if (game.submitted || game.submitting) return;
  const box = $('rankBox');
  const round = game.round;
  const name = getName();
  game.submitting = true;
  box.textContent = 'ランキングに登録中…';
  try {
    const res = await postScore(name, game.lastScore);
    ranking.myId = res.id;
    renderTop10();
    if (game.round !== round) return;
    game.submitted = true;
    game.awaitingName = false;
    scheduleReturnToTitle();
    box.textContent = '';
    track('rank_register', { rank: res.rank || 0, score_cm: game.lastScore });
    if (res.rank) {
      const m = el('div'); m.append(el('b', null, res.rank + '位')); m.append(' に登録しました！'); box.append(m);
      box.append(el('div', 'sub2', `なまえ：${name}`));
      if (res.rank === 1 && res.offerClaim) showOfferCode(res.offerClaim, round);
      else if (res.rank === 1 && res.offerNote) {   // 1位だがコードを渡せなかった理由を表示
        const why = { soldout: 'オファーコードは配布終了しました', already: 'オファーコードはお一人様1回までです（受け取り済み）' }[res.offerNote]
          || 'オファーコードを発行できませんでした';
        box.append(el('div', 'sub2', why));
      }
    } else box.append(el('div', null, 'ほかの記録に抜かれて、圏外になりました'));
    if (!ranking.online) box.append(el('div', 'sub2', '（この端末だけのランキング）'));
  } catch (e) {
    if (game.round !== round) return;
    box.textContent = '';
    box.append(el('div', null, e.message || '登録に失敗しました'));
    if (!e.fatal) { const retry = el('button', 'btn3', 'もう一度登録する'); retry.addEventListener('click', registerScore); box.append(retry); }
    else { game.awaitingName = false; scheduleReturnToTitle(); } // 登録できない記録は待たずに戻る
  } finally { if (game.round === round) game.submitting = false; }
}

/* ---- 1位の特典：オファーコード ---- */
const OFFER_API = '/api/fklvugb.php';
async function showOfferCode(claim, round) {
  const wrap = el('div', 'offerbox');
  wrap.append(el('div', 'offerhead', '★ 1位の特典：オファーコード'));
  const status = el('div', 'sub2', 'オファーコードを取得中…');
  wrap.append(status);
  $('rankBox').append(wrap);
  game.holdOver = true; clearTimeout(game.overTimer); game.overTimer = null; // コードを見ている間はトップへ戻らない
  let code = null, soldOut = false;
  for (let i = 0; i < 3 && !code && !soldOut; i++) {
    try {
      const r = await fetch(OFFER_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ claim }) });
      if (r.status === 403) break;
      if (r.ok) { const j = await r.json(); code = j.code || null; soldOut = !!j.soldOut; }
    } catch (e) {}
    if (!code && !soldOut) await new Promise(res => setTimeout(res, 1000));
  }
  if (game.round !== round) return;
  if (!code) {
    status.textContent = soldOut ? 'オファーコードは配布終了しました' : 'オファーコードを取得できませんでした';
    game.holdOver = false; scheduleReturnToTitle();
    return;
  }
  track('offer_code_get');
  status.remove();
  const btn = el('button', 'offercode', code);
  btn.dataset.track = 'OFFER_CODE_COPY';
  btn.setAttribute('aria-label', 'オファーコードをコピー');
  const hint = el('div', 'offerhint', 'タップしてコピー');
  btn.addEventListener('click', async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(code); ok = true; } catch (e) {
      const ta = document.createElement('textarea'); ta.value = code; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.append(ta); ta.select(); try { ok = document.execCommand('copy'); } catch (e2) {} ta.remove();
    }
    hint.textContent = ok ? 'コピーしました！' : 'コピーできませんでした。長押しで選択してください';
    btn.classList.toggle('copied', ok);
    if (ok) track('offer_code_copy');
  });
  wrap.append(btn, hint,
    el('div', 'offerhow', '「くらしメモ」アプリの「設定 ＞ プレミアム ＞ オファーコード」で登録すると、シフト管理と出費管理が使えるようになります。'),
    el('div', 'offerios', '※ オファーコードは iPhone（iOS）・iPad（iPadOS）でのみ利用できます。Android やパソコンでは利用できません。'));
  const more = el('button', 'btn3', 'くわしい使い方'); more.dataset.track = 'OFFER_DETAIL'; more.addEventListener('click', openOffer); wrap.append(more);
}

/* ---- 名前登録モーダル ---- */
let modalMode = 'rank'; // 'rank' = ランクイン時の登録 / 'edit' = タイトル画面からの名前変更
function openNameModal(mode) {
  modalMode = mode;
  const inp = $('mName');
  if (mode === 'rank') {
    $('mTitle').textContent = '';
    $('mTitle').append('ランキング', el('b', null, (game.expectedRank || '?') + '位'), 'に入りました！');
    $('mMsg').textContent = `記録 ${game.lastScore} cm をランキングに載せる名前を入力してください。`;
    $('mCancel').hidden = true;          // 登録が終わるまで閉じられない
  } else {
    $('mTitle').textContent = getName() ? '名前の変更' : '名前の登録';
    $('mMsg').textContent = '100位以内に入ると、この名前でランキングに登録されます。';
    $('mCancel').textContent = 'キャンセル';
    $('mCancel').hidden = false;
  }
  inp.value = getName() || DEFAULT_NAME;
  $('mErr').textContent = '';
  $('mOk').disabled = false;
  updateCount();
  $('nameModal').classList.remove('hidden');
  setTimeout(() => { if (!$('nameModal').classList.contains('hidden')) inp.focus(); }, 50);
}
function closeNameModal() { $('nameModal').classList.add('hidden'); $('mName').blur(); }
function updateCount() { $('mCount').textContent = `${[...$('mName').value].length} / ${RANK_NAME_MAX}`; }
async function modalOk() {
  let name = $('mName').value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!name) { $('mName').value = DEFAULT_NAME; name = DEFAULT_NAME; } // 空欄なら初期設定の名前
  if ([...name].length > RANK_NAME_MAX) { $('mErr').textContent = `${RANK_NAME_MAX}文字以内で入力してください`; return; }
  setName(name);
  closeNameModal();
  if (modalMode === 'rank') await registerScore();
}
$('mName').addEventListener('input', updateCount);
$('mOk').addEventListener('click', modalOk);
$('mCancel').addEventListener('click', closeNameModal);
// ランキング1位特典（オファーコード）の説明
function openOffer() { $('offerModal').classList.remove('hidden'); $('offerModal').querySelector('.mcard').scrollTop = 0; track('offer_info_open'); }
function closeOffer() { $('offerModal').classList.add('hidden'); }
$('offerBtn').addEventListener('click', openOffer);
$('offerClose').addEventListener('click', closeOffer);
$('offerModal').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeOffer(); }); // 外側タップで閉じる
if (BANNER_URL) $('offerAppLink').href = BANNER_URL; else $('offerAppLink').remove();
$('offerAppLink')?.addEventListener('click', () => track('offer_app_link'));
function openHowto() { $('howtoModal').classList.remove('hidden'); $('howtoModal').querySelector('.mcard').scrollTop = 0; drawLegendIcons(game.time); }
function closeHowto() { $('howtoModal').classList.add('hidden'); }
$('howtoBtn').addEventListener('click', openHowto);
$('howtoClose').addEventListener('click', closeHowto);
$('howtoModal').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeHowto(); }); // 外側タップで閉じる
updateNameLabel();

async function openRanking() {
  $('rankScreen').classList.remove('hidden');
  const list = $('rankList'); list.textContent = '';
  list.append(el('li', 'empty', '読み込み中…'));
  await fetchRanking();
  list.textContent = '';
  $('rankNote').textContent = ranking.error ? 'ランキングサーバーに接続できません' : (ranking.online ? 'みんなのランキング' : 'この端末だけのランキング') + `（上位${RANK_MAX}位まで）`;
  if (!ranking.list.length) list.append(el('li', 'empty', 'まだ記録がありません'));
  ranking.list.forEach((e, i) => {
    const li = el('li', e.id === ranking.myId ? 'me' : '');
    li.append(el('span', 'rk', String(i + 1)), el('span', 'nm', e.name), el('span', 'sc', e.score + ' cm'));
    list.append(li);
  });
  const me = list.querySelector('.me'); if (me) me.scrollIntoView({ block: 'center' });
}
function renderTop10() {
  const list = $('top10List'); list.textContent = '';
  $('top10Scope').textContent = ranking.online ? 'みんなの記録' : ranking.error ? '' : 'この端末の記録';
  const top = ranking.list.slice(0, 10);
  if (ranking.error && !top.length) { list.append(el('li', 'empty', 'ランキングサーバーに接続できません')); return; }
  if (!top.length) { list.append(el('li', 'empty', 'まだ記録がありません。1位を目指そう！')); return; }
  top.forEach((e, i) => {
    const li = el('li', e.id === ranking.myId ? 'me' : '');
    li.append(el('span', 'rk', String(i + 1)), el('span', 'nm', e.name), el('span', 'sc', e.score + ' cm'));
    list.append(li);
  });
}
function closeRanking() { $('rankScreen').classList.add('hidden'); }
$('rankScreen').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeRanking(); }); // 外側タップで閉じる
$('rankBtnTitle').addEventListener('click', openRanking);
$('top10More').addEventListener('click', openRanking);
$('rankBtnOver').addEventListener('click', openRanking);
$('rankClose').addEventListener('click', closeRanking);
fetchRanking();

// ゲームオーバー画面からトップへ自動で戻る（ランキングの名前登録が終わるまでは戻らない）
function scheduleReturnToTitle() {
  clearTimeout(game.overTimer);
  game.overTimer = null;
  if (game.state === 'over' && !game.awaitingName && !game.holdOver) game.overTimer = setTimeout(returnToTitle, OVER_SCREEN_MS);
}
function returnToTitle() {
  game.overTimer = null;
  if (game.awaitingName || game.holdOver) return;
  closeNameModal();
  closeRanking();
  $('overScreen').classList.add('hidden');
  $('titleScreen').classList.remove('hidden');
  game.state = 'title';
  resetWorld();
}

function startGame() {
  game.awaitingName = false;
  game.holdOver = false;
  clearTimeout(game.overTimer);
  game.overTimer = null;
  game.round++;
  closeNameModal();
  $('titleScreen').classList.add('hidden');
  $('overScreen').classList.add('hidden');
  game.state = 'playing';
  resetWorld();
  game.startTime = game.time;
  requestRankToken();
  track('game_start', { round: game.round });
  fetchRanking().then(() => { if (game.state === 'playing') { setupRankLines(); markPassedSilently(); } });
}
function markPassedSilently() { // 取得が遅れた場合、すでに超えている分はメッセージを出さない
  const cm = toCm(game.bestY);
  for (const l of game.rankLines) if (cm > l.score) l.passed = true;
}
$('startBtn').addEventListener('click', async () => {
  track('start_button', { via: 'click' });    // スタートを押した回数
  await enableTilt(); // iOS はここで傾きの許可を取る（ユーザー操作が必要）
  startGame();
});
// 「さいしょから」：トップ画面に戻る（名前の登録中は押せない）
function backToTop() {
  if (game.state !== 'over' || game.awaitingName) return;
  game.holdOver = false;
  clearTimeout(game.overTimer); game.overTimer = null;
  returnToTitle();
}
$('retryBtn').addEventListener('click', () => {
  track('retry_button', { via: 'click' });    // 「さいしょから」を押した回数
  backToTop();
});

// タイトル画面のアイテム説明（ITEM_TYPES から自動生成）
function buildLegend() {
  const esc = (x) => String(x).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const groupTotal = { gravity: 0, bar: 0 };
  for (const t of Object.values(ITEM_TYPES)) groupTotal[t.group] += t.weight;
  for (const [group, el] of [['gravity', $('legendGravity')], ['bar', $('legendBar')]]) {
    el.innerHTML = Object.values(ITEM_TYPES).filter(t => t.group === group).map(t => {
      const pct = Math.round(t.weight / groupTotal[group] * 100);
      const icon = `<canvas class="licon" data-item="${Object.keys(ITEM_TYPES).find(k => ITEM_TYPES[k] === t)}"></canvas>`;
      const effect = group === 'gravity' ? `重力が ${esc(t.label)} に` : `枝が折れるまで ${BAR_BREAK_TIME + t.breakExtend} 秒（+${t.breakExtend}秒）`;
      return `<div class="litem">${icon}<div class="lname"><b>${esc(t.name)}</b><small>${effect}</small></div><div class="lpct">${pct}%</div></div>`;
    }).join('');
  }
  drawLegendIcons(0);
  $('ruleBreak').textContent = BAR_BREAK_TIME;
  $('ruleDur').textContent = ITEM_DURATION;
}
function drawLegendIcons(time) {
  const ratio = Math.min(window.devicePixelRatio || 1, 3);
  for (const cvs of document.querySelectorAll('canvas.licon')) {
    const size = 38;
    if (cvs.width !== size * ratio) { cvs.width = size * ratio; cvs.height = size * ratio; }
    const c = cvs.getContext('2d');
    c.setTransform(ratio, 0, 0, ratio, size / 2 * ratio, size / 2 * ratio);
    c.clearRect(-size, -size, size * 2, size * 2);
    drawItemIcon(c, ITEM_TYPES[cvs.dataset.item], 17, time);
  }
}
buildLegend();

resetWorld();
$('bestVal').textContent = best + ' cm';
requestAnimationFrame(loop);
