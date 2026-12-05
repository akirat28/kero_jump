export const gameMarkup = `
<div id="game">
  <canvas id="cv"></canvas>

  <button id="giveupBtn" class="hidden" aria-label="ギブアップ（ゲームを終了）">GIVEUP</button>
  <div id="hud">
    <div class="hudleft">
      <div class="label">HEIGHT</div>
      <div id="heightVal">0 cm</div>
    </div>
    <div>
      <div class="label" style="text-align:right">BEST</div>
      <div id="bestVal">0 cm</div>
    </div>
  </div>
  <div id="effects">
    <div class="effect" id="fxGravity"><div class="row"><span class="name"></span><span class="time"></span></div><div class="track"><div class="fill"></div></div></div>
    <div class="effect" id="fxBar"><div class="row"><span class="name"></span><span class="time"></span></div><div class="track"><div class="fill"></div></div></div>
  </div>

  <div id="stock" class="hidden">
    <div class="stocklabel">STOCK</div>
    <div id="stockSlots"></div>
  </div>

  <div class="screen" id="titleScreen">
    <div class="title" id="gameTitle">ケロジャンプ</div>
    <button class="offerthumb" id="offerBtn" aria-label="ランキング1位の特典について">
      <img src="/images/ranking_add.png" alt="ランキング1位達成で、くらしメモアプリのオファーコードをプレゼント" width="1536" height="1024">
    </button>
    <div class="sub">タップでジャンプ！ 傾けて移動！<br>枝が折れる前に、上へ上へ！</div>
    <div class="btnrow">
      <button class="btn" id="startBtn">スタート</button>
      <div class="btnpair">
        <button class="btn2" id="howtoBtn">あそびかた</button>
        <button class="btn2" id="rankBtnTitle">ランキング</button>
      </div>
      <a class="xshare" id="xShareBtn" target="_blank" rel="noopener" aria-label="X（旧Twitter）でポストする">
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
        <span>でポストする</span>
      </a>
    </div>
    <div class="top10">
      <div class="top10head"><span>TOP 10</span><span class="top10scope" id="top10Scope"></span></div>
      <ol class="top10list" id="top10List"><li class="empty">読み込み中…</li></ol>
      <button class="top10more" id="top10More">100位まで見る ›</button>
    </div>
  </div>

  <div class="screen hidden" id="overScreen">
    <div class="title" style="font-size:36px">ゲームオーバー</div>
    <div class="panel">
      <div class="small">今回の距離</div>
      <div class="big" id="resultVal">0 cm</div>
      <div class="newrec" id="newRec">★ ベスト更新！ ★</div>
      <div class="small" id="resultBest">ベスト 0 cm</div>
    </div>
    <div class="panel rankbox" id="rankBox"></div>
    <div class="btnrow">
      <button class="btn" id="retryBtn">さいしょから</button>
      <button class="btn2" id="rankBtnOver">ランキングを見る</button>
    </div>
  </div>

  <a id="adBanner" class="hidden" target="_blank" rel="noopener sponsored">
    <img src="/banner/banner-001.png" alt="広告" width="960" height="150">
    <span class="adlabel">広告</span>
  </a>

  <div class="modal hidden" id="rankScreen" role="dialog" aria-modal="true" aria-labelledby="rankTitle">
    <div class="mcard rankcard">
      <div class="htitle-main" id="rankTitle">ランキング</div>
      <div class="ranknote" id="rankNote"></div>
      <ol class="ranklist" id="rankList"></ol>
      <div class="mbtns"><button class="ok" id="rankClose">とじる</button></div>
    </div>
  </div>

  <div class="modal hidden" id="offerModal" role="dialog" aria-modal="true" aria-labelledby="offerTitle">
    <div class="mcard howtocard offercard">
      <div class="htitle-main" id="offerTitle">ランキング1位の特典</div>
      <img class="offerimg" src="/images/ranking_add.png" alt="" width="1536" height="1024">
      <p class="offerlead">ランキングで<b>1位</b>になると、「くらしメモ」アプリの機能が使えるようになる<b>オファーコード</b>をプレゼント！</p>
      <ol class="offersteps">
        <li><span class="stepno">1</span><div><b>ランキングで1位を取る</b><br>1位になると、ゲーム終了画面に「オファーコード」が表示されます。</div></li>
        <li><span class="stepno">2</span><div><b>オファーコードをコピー</b><br>表示されたオファーコードをタップすると、コピーできます。</div></li>
        <li><span class="stepno">3</span><div><b>くらしメモで登録</b><br>「くらしメモ」アプリを開き、<span class="path">設定 ＞ プレミアム ＞ オファーコード</span> を選んで、コピーしたコードを登録します。</div></li>
        <li><span class="stepno">4</span><div><b>機能が使えるようになる！</b><br>くらしメモの<b>「シフト管理」</b>と<b>「出費管理」</b>の機能が解放され、使えるようになります。</div></li>
      </ol>
      <div class="offerios"><b>ご注意</b>オファーコードは <b>iPhone（iOS）・iPad（iPadOS）</b>でのみ利用できます。Android やパソコンでは利用できません。</div>
      <p class="offernote">※ くらしメモは iOS・iPadOS 専用アプリです。<br>※ 特典は先着 50 名までです。</p>
      <div class="mbtns">
        <a class="ok applink" id="offerAppLink" target="_blank" rel="noopener">くらしメモを見る</a>
        <button class="cancel" id="offerClose">とじる</button>
      </div>
    </div>
  </div>

  <div class="modal hidden" id="howtoModal" role="dialog" aria-modal="true" aria-labelledby="howtoTitle">
    <div class="mcard howtocard">
      <div class="htitle-main" id="howtoTitle">あそびかた</div>
        <div class="howto">
          <div class="hsec">
            <div class="htitle">ルール</div>
            <ul class="rules">
              <li><b>タップ</b>でジャンプ。<b>スマホを傾ける</b>と左右に動く（空中でもOK）</li>
              <li>画面の左右はつながっている</li>
              <li>枝は <b id="ruleBreak">0.5</b> 秒で折れる。<span class="warnc">赤く揺れたら</span>すぐ跳ぼう</li>
              <li>足場から<b>1 画面以上落ちる</b>と落下ダメージでゲームオーバー（下の枝へ少しずつ降りるのはOK）</li>
              <li>1 ジャンプ分の高さ = 10 cm。最高到達点が記録</li>
              <li>高く登るほど 昼 → 夕焼け → 夜 → <b>宇宙</b> へ！</li>
            </ul>
          </div>
          <div class="hsec">
            <div class="htitle">アイテム（重なると取得・<span id="ruleDur">10</span> 秒間）</div>
            <div class="legend" id="legendGravity"></div>
            <div class="legend" id="legendBar"></div>
            <div class="lnote">● 惑星の丸＝グラビティ（重力が弱くなり高く飛べる）<br>■ 葉っぱの四角＝枝強化（枝が折れるまでの時間が延びる）<br>グラビティ中に別のグラビティを取ると<b>右下に1個だけストック</b>。タップ（PCは Shift キー）で好きな時に使える<br>枝強化は後から取った方で上書き。％は同じ系統の中での出やすさ</div>
          </div>
        </div>
      <div class="pcnote">PC：←→キー / マウスドラッグで移動、クリック・スペースでジャンプ、Shift キーでストック使用、Esc でゲームオーバー</div>
      <div class="mbtns"><button class="ok" id="howtoClose">とじる</button></div>
    </div>
  </div>

  <div class="modal hidden" id="nameModal" role="dialog" aria-modal="true" aria-labelledby="mTitle">
    <div class="mcard">
      <div class="mrank" id="mTitle"></div>
      <div class="mmsg" id="mMsg"></div>
      <input id="mName" maxlength="12" placeholder="なまえ（12文字まで）" autocomplete="nickname" enterkeyhint="done">
      <div class="mcount" id="mCount">0 / 12</div>
      <div class="merr" id="mErr"></div>
      <div class="mbtns">
        <button class="cancel" id="mCancel">あとで</button>
        <button class="ok" id="mOk">登録する</button>
      </div>
    </div>
  </div>
</div>
`;
