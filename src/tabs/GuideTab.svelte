<script lang="ts">
  const windowsDownloadUrl = 'https://github.com/shuhei-ezaki/ro-character-manager/releases/latest/download/RoCaptureApp-win-x64.zip';
  type GuidePart = 'キャラ名' | 'MD名' | '入場中' | '待機中' | '入場可' | '未記録';
  let picked = $state('luna-sara');
  let left = $state(false);
  const parts: Record<string, GuidePart> = {
    ルナ: 'キャラ名', ミオ: 'キャラ名', サラの記憶: 'MD名', 魔神の塔: 'MD名',
    'luna-tower': '入場可', 'mio-sara': '未記録', 'mio-tower': '待機中',
  };
  const selected = $derived<GuidePart>(
    picked === 'luna-sara' ? (left ? '待機中' : '入場中') : parts[picked]
  );
  const hints: Record<GuidePart, string> = {
    'キャラ名': '左端の名前を押すと、名前・職業・一言メモを編集できます。職業は4次職・拡張4次職から選び、「設定を保存」を押します。',
    'MD名': '上のMD名や画像を押すと、略称とクールタイムを編集できます。「MDの初期設定」で対象を選び、リセット時刻・回数・最低時間を調整して「設定を保存」を押します。',
    '入場中': 'マスの日時は入場時刻です。退出後もこの表示が続くときは、マスを開いて「退出を記録」を押します。',
    '待機中': 'マスの日時が次に入れる目安です。クールタイムは入場時刻から計算し、再入場条件を満たすと「入場可」に変わります。',
    '入場可': 'このキャラは再入場条件を満たしています。週の入場枠が残っていれば、退出してすぐにこの表示になることもあります。',
    '未記録': 'このキャラとMDの組み合わせには、まだ入場記録がありません。',
  };
</script>

{#snippet exampleCell(id: string, label: string, time?: string)}
  <button type="button" aria-pressed={picked === id} aria-label={label === '—' ? '未記録の説明' : undefined}
    class:inside={label === '● 入場中'} class:ready={label === '✓ 入場可'} class:waiting={label === '× 待機中'}
    onclick={() => picked = id}>{label}{#if time}<small>{time}</small>{/if}</button>
{/snippet}

<article aria-labelledby="guide-title">
  <h2 id="guide-title">使い方</h2>

  <section>
    <h3>Windowsアプリ「ROキャプチャ」を使う</h3>
    <a class="download" href={windowsDownloadUrl}>
      <strong>ROキャプチャをダウンロード（Windows x64・ZIP）</strong>
      <span>{windowsDownloadUrl}</span>
    </a>
    <p>ダウンロードしたZIPを右クリックして<strong>「すべて展開」</strong>を選び、展開先の <code>RoCaptureApp.exe</code> を起動します。.NETランタイムは同梱されています。</p>
    <ol class="steps">
      <li>
        <h4>ROの画面を準備</h4>
        <div class="mini game" aria-hidden="true">
          <div class="titlebar">Ragnarok</div>
          <div class="game-field"><span class="nameplate">基本情報<br /><b>ルナ</b></span>
            <span class="chat">チャット欄<br /><i>MDの入場メッセージ</i></span></div>
        </div>
        <p>基本情報の<strong>キャラ名</strong>と、入場メッセージが流れる<strong>チャット欄</strong>を表示します。</p>
      </li>
      <li>
        <h4>取り込み対象を選ぶ</h4>
        <div class="mini capture" aria-hidden="true">
          <div class="titlebar">ROキャプチャ</div>
          <div class="controls"><small>取り込み対象のウィンドウ</small>
            <div class="picker"><span>Ragnarok ▾</span><span>一覧を更新</span></div>
            <b class="highlight">このウィンドウを使う</b></div>
        </div>
        <p>Windowsアプリ「ROキャプチャ」で一覧を更新し、ROを選んで<strong>「このウィンドウを使う」</strong>を押します。</p>
      </li>
      <li>
        <h4>監視を開始</h4>
        <div class="mini monitor" aria-hidden="true">
          <div class="titlebar">クールタイム帳</div>
          <div class="controls"><small>画面監視</small>
            <span class="radio">◉ Windowsキャプチャアプリ</span>
            <b class="highlight">監視を開始</b></div>
        </div>
        <p>このサイトの「監視」で「Windowsキャプチャアプリ」を選び、<strong>「監視を開始」</strong>を押します。右上に「監視中」と表示されます。</p>
      </li>
    </ol>
    <p class="note">ブラウザがローカルネットワークへの接続許可を求めたら「許可」を選びます。監視中はROキャプチャとこのサイトを開いたままにしてください。</p>
    <details>
      <summary>ブラウザの画面共有を使う場合</summary>
      <p>「監視」で「ブラウザの画面共有」を選び、「監視を開始」を押します。ブラウザの共有画面でROのウィンドウを選んでください。</p>
    </details>
  </section>

  <section>
    <h3>一覧の見方と操作</h3>
    <p>初めてMDに入ったキャラが行に、入ったMDが列に追加されます。下の練習用の表で、キャラ名・MD名・状態を押すと説明が切り替わります。</p>
    <div class="example">
      <table aria-label="MD進捗の操作例">
        <thead><tr><th scope="col">キャラクター</th>
          {#each ['サラの記憶', '魔神の塔'] as md}
            <th scope="col">{@render exampleCell(md, md)}</th>
          {/each}
        </tr></thead>
        <tbody>
          <tr><th scope="row">{@render exampleCell('ルナ', 'ルナ')}</th>
            <td>{@render exampleCell('luna-sara', left ? '× 待機中' : '● 入場中', left ? '12/3 05:00' : '入場 12/2 20:00')}</td>
            <td>{@render exampleCell('luna-tower', '✓ 入場可', '12/2 05:00')}</td>
          </tr>
          <tr><th scope="row">{@render exampleCell('ミオ', 'ミオ')}</th>
            <td>{@render exampleCell('mio-sara', '—')}</td>
            <td>{@render exampleCell('mio-tower', '× 待機中', '12/3 05:00')}</td>
          </tr>
        </tbody>
      </table>
      <div class="hint">
        <div aria-live="polite"><strong>{selected}</strong><p>{hints[selected]}</p></div>
        {#if selected === '入場中' || left}
          <button type="button" onclick={() => { left = !left; picked = 'luna-sara'; }}>
            {left ? '操作例を最初に戻す' : '退出を記録してみる'}
          </button>
        {/if}
      </div>
    </div>
    <p class="note">時刻は日本時間です。実際の監視では入場前の景色に戻ると退出を推定します。別の町にワープしたときなどは、一覧の「入場中」から「退出を記録」を選べます。</p>
  </section>

  <section>
    <h3>キャラとアカウントで入場回数を管理する</h3>
    <p>一覧の上にあるMD名を押し、「MDの初期設定」でダンジョンを選ぶと、キャラのクールタイムとアカウント共通の回数が入ります。必要な項目を調整して<strong>「設定を保存」</strong>を押します。</p>
    <p>「3日後」は入場から<strong>72時間後</strong>です。「3回目の午前5時」に戻るMDには、「毎日 午前5時」を選び、回数を「3」にします。</p>
    <p>アカウントが1つなら、キャラの設定は空欄のままで使えます。複数ある場合は、「設定」の「キャラクター」で、同じアカウントのキャラに同じ呼び名を入力します。</p>
    <p>たとえば「星座の塔」では、週の最初にルナが入ると、同じアカウントのミオのマスにも<strong>「共通 残り14/15回」</strong>と表示されます。枠を使い切ると、そのアカウントの全キャラで次の回復時刻を確認できます。</p>
  </section>

  <section>
    <h3>履歴を見る・記録を直す</h3>
    <p>「履歴」には入場日時・キャラ・MDが新しい順に並びます。誤って記録された入場は、「一覧」の該当するマスから<strong>「この入場を取り消す」</strong>を選んで取り消せます。</p>
    <p>キャラやMDの登録を削除するときは「設定」で対象を選びます。登録を削除しても過去の入場履歴は残ります。設定と記録は、利用中のブラウザに保存されます。</p>
  </section>

  <details>
    <summary>入場しても一覧に出てこないとき</summary>
    <p>「監視」で「プレビューを表示」をオンにして、キャラ名と入場メッセージが写っているか確認します。Windowsアプリを使っている場合は「状態を確認」で取り込み対象を確認できます。「一覧」の「サンプル表示」がオンなら、オフにして自分の記録に戻してください。</p>
  </details>
</article>

<style>
  article { max-width: 62rem; line-height: 1.65; }
  section { margin-top: 1.25rem; border-top: 1px solid var(--line); padding-top: 1rem; }
  h3 { font-size: 1.06rem; }
  .download { display: block; width: fit-content; max-width: 100%; margin-top: .65rem; padding: .65rem 1rem; border: 1px solid var(--line); border-radius: 5px; background: var(--panel); color: var(--accent); text-decoration: none; }
  .download:hover, .download:focus-visible { border-color: var(--accent); background: var(--raised); }
  .download strong { color: inherit; text-decoration: underline; text-underline-offset: .2em; }
  .download span { display: block; margin-top: .2rem; font: .8rem/1.5 var(--numbers); color: var(--soft); overflow-wrap: anywhere; }
  p, details { margin: .65rem 0 0; }
  .steps { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 1rem; padding: 0; list-style: none; counter-reset: step; }
  .steps li { counter-increment: step; }
  h4 { display: flex; align-items: center; gap: .5rem; margin: 0 0 .5rem; font-size: .95rem; }
  h4::before { content: counter(step); display: grid; place-items: center; width: 1.45rem; height: 1.45rem; border: 1px solid var(--accent); border-radius: 50%; color: var(--accent); font: .8rem var(--numbers); }
  .steps p, .note { color: var(--soft); font-size: .88rem; }
  strong { color: var(--ink); }
  .mini { height: 8.6rem; border: 1px solid var(--line); background: var(--panel); border-radius: 5px; overflow: hidden; font-size: .78rem; }
  .titlebar { padding: .2rem .65rem; border-bottom: 1px solid var(--line); font-weight: 650; background: var(--raised); }
  .game-field { height: 100%; padding: .4rem .6rem; background: repeating-linear-gradient(135deg,#28352f 0 10px,#2b3933 10px 11px); }
  .nameplate, .chat { width: fit-content; display: block; padding: .12rem .5rem; font-size: .68rem; line-height: 1.25; }
  .nameplate { background: #dbe0da; color: #17211c; }
  .chat { margin-top: .6rem; background: #101814ed; border-left: 2px solid #8cbda1; color: #ecf5ee; }
  .chat i { color: #94ddb5; font-style: normal; }
  .controls { padding: .45rem .65rem; display: grid; justify-items: start; gap: .3rem; }
  .controls small { color: var(--soft); }
  .picker { display: flex; gap: .35rem; }
  .picker span { padding: .08rem .4rem; background: var(--base); border: 1px solid var(--line); }
  .highlight { padding: .1rem .5rem; border: 1px solid var(--accent); color: var(--accent); border-radius: 3px; }
  .example { margin-top: .8rem; border: 1px solid var(--line); border-radius: 5px; overflow: hidden; max-width: 46rem; }
  table { table-layout: fixed; border-collapse: collapse; width: 100%; text-align: center; }
  th, td { padding: 0; border: 1px solid var(--line); }
  th { background: var(--panel); font-size: .87rem; }
  table button { width: 100%; min-height: 3rem; padding: .3rem; background: transparent; border: 0; font-weight: 650; }
  table button small { display: block; font: .75rem/1.3 var(--numbers); color: var(--soft); }
  table button[aria-pressed="true"] { box-shadow: inset 0 0 0 1px var(--accent); background: var(--raised); }
  table button:focus-visible { outline-offset: -3px; }
  .inside { color: #8ecfff; } .waiting { color: var(--wait); } .ready { color: var(--ready); }
  .hint { padding: .8rem 1rem; background: var(--panel); border-left: 3px solid var(--accent); }
  .hint p { margin: .2rem 0 0; }
  .hint button { margin-top: .65rem; color: var(--accent); }
  @media (max-width: 800px) {
    .steps { grid-template-columns: 1fr; }
    .steps li { display: grid; grid-template-columns: minmax(10rem, 40%) 1fr; column-gap: .8rem; align-items: center; }
    .steps h4 { grid-column: 1 / -1; }
    .steps p { margin: 0; }
  }
  @media (max-width: 400px) {
    .steps li { display: block; }
    .steps p { margin-top: .4rem; }
  }
  details { padding: .55rem .8rem; border: 1px solid var(--line); background: var(--panel); border-radius: 4px; }
  summary { cursor: pointer; font-weight: 600; }
  code { overflow-wrap: anywhere; }
</style>
