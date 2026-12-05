function html(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value ?? '').replace(/[&<>"']/g, (character) => entities[character]);
}

const dateFormatter = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo', dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23',
});
const date = (time) => time == null ? '-' : dateFormatter.format(time);

function form(csrf, action, fields, { tab = 'ranking', inline = true, confirm = '' } = {}) {
  return `<form method="post" action="/admin"${inline ? ' class="inline"' : ''}
    ${confirm ? `data-confirm="${html(confirm)}"` : ''}>
    <input type="hidden" name="csrf" value="${html(csrf)}">
    <input type="hidden" name="action" value="${action}">
    <input type="hidden" name="tab" value="${tab}">
    ${fields}
  </form>`;
}

const recordId = (id) => `<input type="hidden" name="id" value="${html(id)}">`;
const confirmInput = '<input type="text" name="confirm" placeholder="DELETE と入力" autocomplete="off" required>';

function rankingView(csrf, ranking) {
  const rows = ranking.map((entry, index) => `<tr>
    <td class="num">${index + 1}</td>
    <td>${form(csrf, 'rank_update', `
      ${recordId(entry.id)}
      <input class="name" type="text" name="name" aria-label="名前" value="${html(entry.name)}" required>
      <input class="score" type="number" name="score" aria-label="記録(cm)" value="${entry.score}" min="0" max="1000000" required>
      <button>保存</button>`)}</td>
    <td class="num">${html(entry.play ?? '-')}</td>
    <td class="mono muted">${html(entry.ip ?? '-')}</td>
    <td class="muted">${date(entry.time)}</td>
    <td>${form(csrf, 'rank_delete', `${recordId(entry.id)}<button class="danger">削除</button>`,
      { confirm: 'この記録を削除しますか？' })}</td>
  </tr>`);

  return `<section class="card">
    <h2>ランキング（${ranking.length} 件）</h2>
    <p class="muted">名前・記録を書き換えて「保存」。記録を変えると順位は自動で並び替わります。</p>
    <div class="scroll"><table>
      <thead><tr><th>順位</th><th>名前 / 記録(cm)</th><th>プレイ秒数</th><th>接続元</th><th>登録日時</th><th></th></tr></thead>
      <tbody>${rows.join('') || '<tr><td colspan="6" class="muted">まだ記録がありません。</td></tr>'}</tbody>
    </table></div>
  </section>
  <section class="card danger-zone">
    <h2>ランキングを全件削除</h2>
    ${form(csrf, 'rank_clear', `${confirmInput}<button class="danger">全件削除</button>`,
      { confirm: 'ランキングを全件削除します。元に戻せません。よろしいですか？' })}
  </section>`;
}

function offerView(csrf, { total, used }, offers, filter) {
  const filters = Object.entries({ all: 'すべて', used: '利用済み', unused: '未使用' }).map(([key, label]) =>
    `<a href="?tab=offer&amp;f=${key}"${filter === key ? ' aria-current="true"' : ''}>${filter === key ? `<b>${label}</b>` : label}</a>`);
  const rows = offers.map((offer) => {
    const label = offer.used ? '未使用に戻す' : '利用済みにする';
    return `<tr>
      <td class="num">${offer.id}</td>
      <td class="mono">${html(offer.code)}</td>
      <td>${offer.used ? '<span class="badge used">利用済み</span>' : '<span class="badge unused">未使用</span>'}</td>
      <td class="muted">${date(offer.used_at)}</td>
      <td class="muted mono">${html(offer.ranking_id ?? '-')}${offer.score == null ? '' : ` / ${offer.score}cm`}</td>
      <td style="white-space:nowrap">
        ${form(csrf, offer.used ? 'offer_reset' : 'offer_mark_used',
          `${recordId(offer.id)}<button class="ghost">${label}</button>`,
          { tab: 'offer', confirm: `このコードを${label}操作を実行しますか？` })}
        ${form(csrf, 'offer_delete', `${recordId(offer.id)}<button class="danger">削除</button>`,
          { tab: 'offer', confirm: 'このコードを削除しますか？' })}
      </td>
    </tr>`;
  });

  return `<section class="card">
    <h2>発行状況</h2>
    <div class="stats">
      <div class="stat">登録済み<b>${total}</b></div>
      <div class="stat">発行済み（利用済み）<b>${used}</b></div>
      <div class="stat">残り（未使用）<b>${total - used}</b></div>
    </div>
    <div class="bar"><span style="width:${total ? (used / total * 100).toFixed(1) : 0}%"></span></div>
  </section>
  <section class="card">
    <h2>コードを追加</h2>
    ${form(csrf, 'offer_add', `
      <textarea name="codes" aria-label="オファーコード" placeholder="1行に1コード（スペース・カンマ区切りも可）" required></textarea>
      <p><button>追加する</button> <span class="muted">登録済みのコードは無視されます。</span></p>`,
      { tab: 'offer', inline: false })}
  </section>
  <section class="card">
    <h2>コード一覧</h2>
    <p class="filters">${filters.join('')}</p>
    <div class="scroll"><table>
      <thead><tr><th>ID</th><th>コード</th><th>状態</th><th>利用日時</th><th>渡した記録</th><th></th></tr></thead>
      <tbody>${rows.join('') || '<tr><td colspan="6" class="muted">該当するコードはありません。</td></tr>'}</tbody>
    </table></div>
  </section>
  <section class="card danger-zone">
    <h2>未使用のコードを全件削除</h2>
    ${form(csrf, 'offer_delete_unused', `${confirmInput}<button class="danger">未使用を全件削除</button>`,
      { tab: 'offer', confirm: '未使用のコードをすべて削除します。よろしいですか？' })}
  </section>`;
}

export function adminDocument({ csrf, configured, tab, ranking, offers, stats, filter, flash }) {
  const signedIn = Boolean(tab);
  const body = signedIn ? `
    <nav class="tabs" aria-label="管理メニュー">
      <a href="?tab=ranking" class="${tab === 'ranking' ? 'on' : ''}">ランキング</a>
      <a href="?tab=offer" class="${tab === 'offer' ? 'on' : ''}">オファーコード</a>
    </nav>
    ${tab === 'offer' ? offerView(csrf, stats, offers, filter) : rankingView(csrf, ranking)}
  ` : `<section class="card login">
    <h2>ログイン</h2>
    ${configured ? form(csrf, 'login', `
      <label>パスワード<input type="password" name="password" autocomplete="current-password" required autofocus></label>
      <button>ログイン</button>`, { inline: false }) : '<p>管理画面を有効にするには、Worker のシークレットに ADMIN_PASSWORD を設定してください。</p>'}
  </section>`;

  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>ケロジャンプ 管理画面</title>
  <link rel="stylesheet" href="/admin.css">
  <script src="/admin.js" defer></script>
</head>
<body>
  <header><h1>ケロジャンプ 管理画面</h1>
    ${signedIn ? form(csrf, 'logout', '<button class="ghost">ログアウト</button>') : ''}
  </header>
  <main>${flash ? `<div role="status" class="flash ${html(flash.type)}">${html(flash.message)}</div>` : ''}${body}</main>
</body>
</html>`;
}
