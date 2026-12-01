<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { cancelEntry, deleteMd, loadMdList, renameMd, setMdCooldown, type MdListItem } from '../mdRegistry';

  type Character = MdListItem['rows'][number];
  type MatrixRow = Pick<Character, 'id' | 'name' | 'thumbnail'> & { cells: Map<string, Character> };
  type Selection = { mdId: string; characterId?: string; recordId?: string };

  let items = $state(loadMdList());
  let now = $state(Date.now());
  let dialog: HTMLDialogElement;
  let selection = $state<Selection>();
  const columns = $derived(items.map(({ md, print }, i) => ({
    md, thumbnail: print?.thumbnail, label: md.name || `MD ${i + 1}`,
  })));
  const people = $derived.by(() => {
    const rows = new Map<string, MatrixRow>();
    for (const { md, rows: characters } of items) {
      for (const character of characters) {
        let row = rows.get(character.id);
        if (!row) {
          const { id, name, thumbnail } = character;
          row = { id, name, thumbnail, cells: new Map() };
          rows.set(id, row);
        }
        row.cells.set(md.id, character);
      }
    }
    return [...rows.values()];
  });
  const selectedMd = $derived(columns.find((col) => col.md.id === selection?.mdId));
  const selectedPerson = $derived(people.find((row) => row.id === selection?.characterId));
  const selectedCell = $derived(selectedMd && selectedPerson?.cells.get(selectedMd.md.id));
  const dateTime = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo', dateStyle: 'short', timeStyle: 'short',
  });
  const shortTime = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });

  onMount(() => {
    const updateTime = () => { now = Date.now(); };
    document.addEventListener('visibilitychange', updateTime);
    return () => document.removeEventListener('visibilitychange', updateTime);
  });

  $effect(() => {
    let next = Infinity;
    for (const { rows } of items) {
      for (const { nextAt } of rows) {
        if (nextAt !== undefined && nextAt > now && nextAt < next) next = nextAt;
      }
    }
    if (Number.isFinite(next)) {
      const delay = Math.min(2_147_483_647, Math.max(0, next - Date.now()));
      const timer = window.setTimeout(() => { now = Date.now(); }, delay);
      return () => window.clearTimeout(timer);
    }
  });

  export function refresh(): void {
    items = loadMdList();
    now = Date.now();
  }

  async function openDetail(target: Selection): Promise<void> {
    selection = target;
    await tick();
    dialog.showModal();
  }

  function saveMd(event: SubmitEvent, mdId: string): void {
    event.preventDefault();
    const form = new FormData(event.currentTarget as HTMLFormElement);
    renameMd(mdId, String(form.get('name')).trim());
    setMdCooldown(mdId, Number(form.get('resetCount')), Number(form.get('minimumHours')));
    refresh();
    dialog.close();
  }
</script>

<div class="list">
  <header class="heading">
    <div><h2>MD進捗</h2><p>{people.length} キャラ <span> / </span> {columns.length} ダンジョン</p></div>
    <button class="reload" type="button" onclick={refresh}>再読み込み</button>
  </header>

  {#if columns.length}
    <div class="key">
      <span><b class="green">✓</b> 入場可</span>
      <span><b class="red">×</b> 待機中</span>
      <span><b>—</b> 未記録</span>
      <span class="timezone">表示時刻は日本時間</span>
    </div>
    <div class="table-wrap" role="region" aria-label="キャラ別のダンジョン入場一覧">
      <table aria-label="MD進捗">
        <thead><tr>
          <th scope="col" class="corner">キャラクター</th>
          {#each columns as col (col.md.id)}
            <th scope="col">
              <button class="column" type="button" aria-label={col.label + 'の設定'}
                onclick={() => openDetail({ mdId: col.md.id })}>
                {#if !col.md.name && col.thumbnail}
                  <img src={col.thumbnail} alt={col.label + 'のゲーム内の名前'} />
                {:else}
                  {col.label}
                {/if}
              </button>
            </th>
          {/each}
        </tr></thead>
        <tbody>
          {#each people as person (person.id)}
            <tr>
              <th scope="row" class="person">
                {person.name}
                {#if person.thumbnail}<img src={person.thumbnail} alt="ゲーム内のキャラ名" />{/if}
              </th>
              {#each columns as col (col.md.id)}
                {@const cell = person.cells.get(col.md.id)}
                {#if cell?.record && cell.nextAt !== undefined}
                  {@const record = cell.record}
                  {@const ready = cell.nextAt <= now}
                  {@const status = ready ? '入場可' : '待機中'}
                  <td class={ready ? 'ready' : 'waiting'}>
                    <button class="cell" type="button" aria-label={person.name + '・' + col.label + '・' + status + '。入場記録を表示'}
                      onclick={() => openDetail({ mdId: col.md.id, characterId: person.id, recordId: record.id })}>
                      <strong aria-hidden="true">{ready ? '✓' : '×'}</strong>
                      <time datetime={new Date(cell.nextAt).toISOString()} title={'次回入場 ' + dateTime.format(cell.nextAt)}>{shortTime.format(cell.nextAt)}</time>
                    </button>
                  </td>
                {:else}
                  <td class="empty-cell"><span aria-hidden="true">—</span><span class="sr-only">未記録</span></td>
                {/if}
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if !people.length}<p class="empty">自キャラの入場を検出すると、ここにキャラが追加されます。</p>{/if}
  {:else}
    <p class="empty">まだダンジョンが登録されていません。監視中に入場メッセージを検出すると、ここに追加されます。</p>
  {/if}
</div>

<dialog bind:this={dialog} onclose={() => selection = undefined} aria-labelledby="detail-title">
  <header class="dialog-head">
    <h2 id="detail-title">{selection?.recordId ? '入場記録' : 'ダンジョン設定'}</h2>
    <button type="button" onclick={() => dialog.close()}>閉じる</button>
  </header>
  {#if selectedMd}
    {#if selection?.recordId}
      {#if selectedPerson && selectedCell?.record?.id === selection.recordId && selectedCell.nextAt !== undefined}
        {@const record = selectedCell.record}
        <dl>
          <dt>キャラ</dt><dd>{selectedPerson.name}{#if selectedPerson.thumbnail}<img src={selectedPerson.thumbnail} alt="ゲーム内のキャラ名" />{/if}</dd>
          <dt>ダンジョン</dt><dd>{selectedMd.label}{#if selectedMd.thumbnail}<img src={selectedMd.thumbnail} alt="ゲーム内のMD名" />{/if}</dd>
          <dt>最終入場</dt><dd>{dateTime.format(record.at)} JST</dd>
          <dt>次回入場</dt><dd>{dateTime.format(selectedCell.nextAt)} JST</dd>
        </dl>
        <button class="danger" type="button" onclick={() => { cancelEntry(record.id); refresh(); dialog.close(); }}>この入場を取り消す</button>
      {:else}
        <p>この入場記録は更新されました。</p>
      {/if}
    {:else}
      {#if selectedMd.thumbnail}<img src={selectedMd.thumbnail} alt="ゲーム内のMD名" />{/if}
      <form onsubmit={(e) => saveMd(e, selectedMd!.md.id)}>
        <label>ダンジョン名<input name="name" value={selectedMd.md.name} placeholder={selectedMd.label} /></label>
        <label>日本時間の午前5時を迎える回数<input name="resetCount" type="number" min="1" step="1" required value={selectedMd.md.resetCount ?? 1} /></label>
        <label>入場からの最低時間（時間）<input name="minimumHours" type="number" min="0" step="any" required value={selectedMd.md.minimumHours ?? 0} /></label>
        <p>記録するタイミング　{ { enter: '入場時', clear: 'クリア時', leave: '退出時' }[selectedMd.md.recordOn] }</p>
        <div class="actions">
          <button type="submit">設定を保存</button>
          <button class="danger" type="button" onclick={() => { deleteMd(selectedMd!.md.id); refresh(); dialog.close(); }}>MDを削除</button>
        </div>
      </form>
    {/if}
  {/if}
</dialog>

<style>
  .list, dialog { color-scheme: dark; color: #eeecfa; font-family: inherit; }
  .list { min-width: 0; }
  .heading, .dialog-head, .actions { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
  h2, p, dl, dd { margin: 0; }
  h2 { font-size: 1.2rem; }
  .heading p, .key { color: #b8b3cb; font-size: .8rem; }
  .heading p { margin-top: .3rem; }
  .heading p span { color: #736d8c; padding: 0 .3rem; }
  button { font: inherit; cursor: pointer; }
  .reload, dialog button { padding: .4rem .8rem; border: 1px solid #49425f; border-radius: .35rem; background: #272338; color: #ece8fc; font-size: .85rem; }
  button:focus-visible { outline: 2px solid #bdabff; outline-offset: -2px; }
  .key { display: flex; flex-wrap: wrap; align-items: center; gap: .3rem 1rem; margin: 1rem 0 .6rem; }
  .key b { margin-right: .2rem; }
  .timezone { margin-left: auto; }
  .green, .ready strong { color: #6ae2a0; }
  .red, .waiting strong { color: #ff8989; }
  .table-wrap { overflow: auto; max-height: 70vh; border: 1px solid #484258; }
  table { border-collapse: separate; border-spacing: 0; width: 100%; font-size: .85rem; text-align: center; }
  th, td { border-right: 1px solid #413b53; border-bottom: 1px solid #413b53; padding: 0; }
  tr > :last-child { border-right: 0; }
  tbody tr:last-child > * { border-bottom: 0; }
  thead th { position: sticky; top: 0; z-index: 2; background: #262337; }
  .person, .corner { position: sticky; left: 0; text-align: left; color: #eeeafa; padding: .65rem .85rem; min-width: 7rem; max-width: 12rem; overflow-wrap: anywhere; }
  .corner { z-index: 3; font-size: .76rem; color: #c2bcd7; }
  .person { z-index: 1; background: #232032; }
  img { display: block; max-width: 100%; height: auto; image-rendering: pixelated; }
  .person img, dd img { margin-top: .25rem; }
  .column, .cell { background: transparent; border: 0; color: inherit; width: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; }
  .column { min-width: 6.5rem; min-height: 3rem; padding: .45rem .6rem; overflow-wrap: anywhere; font-weight: 650; }
  .column img { max-width: 15rem; }
  .cell { min-height: 3.5rem; gap: .15rem; padding: .3rem; }
  .cell:hover, .column:hover { background: #ffffff0d; }
  .cell strong { font-size: 1.3rem; line-height: 1; }
  .cell time { color: #c3bfce; font-size: .71rem; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .ready { background: #152922; }
  .waiting { background: #322024; }
  .empty-cell { color: #807a94; background: #15131f; height: 3.5rem; }
  .empty { padding: 1.5rem 1rem; background: #211e2d; margin-top: .8rem; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  dialog { background: #211e2e; border: 1px solid #57506a; border-radius: .6rem; padding: 1.25rem; width: min(25rem, 85vw); box-sizing: border-box; }
  dialog::backdrop { background: #070610b8; }
  .dialog-head { margin-bottom: 1.1rem; }
  dialog form { display: grid; gap: .85rem; margin-top: 1rem; }
  dialog label { display: grid; gap: .3rem; font-size: .87rem; }
  dialog input { background: #14121e; color: #eee; border: 1px solid #57506a; border-radius: .25rem; padding: .45rem; font: inherit; }
  dialog dl { display: grid; grid-template-columns: auto 1fr; gap: .8rem 1.2rem; margin-bottom: 1.2rem; font-size: .9rem; }
  dialog dt, dialog form p { color: #c0b9d1; font-size: .82rem; }
  .danger { color: #ffadad; }
  @media (max-width: 550px) { .timezone { margin-left: 0; } .person, .corner { min-width: 5rem; max-width: 8rem; } }
</style>
