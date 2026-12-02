<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { cancelEntry, leaveMd, saveCharacterSettings, type MdListItem, type MdOverview } from '../mdRegistry';
  import MdSettingsForm from './MdSettingsForm.svelte';
  import { fourthJobGroups } from '../fourthJobs';
  import { createSampleMdList } from '../sampleMdList';

  type Character = MdListItem['rows'][number];
  type MatrixRow = Character & { cells: Map<string, Character> };
  type Selection = { mdId?: string; characterId?: string; recordId?: string };

  let { saved, refresh }: { saved: MdOverview; refresh: () => void } = $props();
  let showingSample = $state(false);
  const items = $derived(showingSample ? createSampleMdList(Date.now()) : saved.items.filter((item) => item.entered));
  let now = $state(Date.now());
  let dialog: HTMLDialogElement;
  let selection = $state<Selection>();
  const columns = $derived(items.map(({ md, thumbnail }, i) => ({
    md, thumbnail, label: md.name || saved.items.find((item) => item.md.id === md.id)?.label || `未識別MD ${i + 1}`,
  })));
  const people = $derived.by(() => {
    const rows = new Map<string, MatrixRow>();
    if (!showingSample) {
      for (const character of saved.enteredCharacters) {
        rows.set(character.id, { ...character, cells: new Map() });
      }
    }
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
    const updateTime = () => { now = Date.now(); if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', updateTime);
    return () => document.removeEventListener('visibilitychange', updateTime);
  });

  $effect(() => {
    let reset = Infinity;
    for (const { rows } of items) {
      for (const row of rows) reset = Math.min(reset, row.quota?.refreshAt ?? Infinity);
    }
    if (Number.isFinite(reset)) {
      const timer = window.setTimeout(() => { now = Date.now(); refresh(); }, Math.max(0, reset - Date.now()));
      return () => window.clearTimeout(timer);
    }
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

  async function openDetail(target: Selection): Promise<void> {
    selection = target;
    await tick();
    dialog.showModal();
  }

  function saveCharacter(event: SubmitEvent, id: string): void {
    event.preventDefault();
    const form = new FormData(event.currentTarget as HTMLFormElement);
    saveCharacterSettings(id, String(form.get('name')), String(form.get('jobName')), String(form.get('memo')));
    refresh();
    dialog.close();
  }
</script>

<div class="list">
  <header class="heading">
    <div><h2>MD進捗</h2><p>{showingSample ? 'サンプル · ' : ''}{people.length} キャラ <span> / </span> {columns.length} ダンジョン</p></div>
    <div class="actions">
      <label class="sample-switch"><input type="checkbox" checked={showingSample}
        onchange={(e) => { showingSample = e.currentTarget.checked; now = Date.now(); }} /> サンプル表示</label>
      {#if !showingSample}<button class="reload" type="button" onclick={refresh}>再読み込み</button>{/if}
    </div>
  </header>

  {#if columns.length}
    <div class="key">
      <span><b class="inside-mark">●</b> 入場中</span>
      <span><b class="available-mark">✓</b> 入場可</span>
      <span><b class="waiting-mark">×</b> 待機中</span>
      <span><b>—</b> 未記録</span>
      <span class="timezone">表示時刻は日本時間</span>
    </div>
  {/if}
  {#if columns.length || people.length}
    <div class="table-wrap" role="region" aria-label="キャラ別のダンジョン入場一覧">
      <table aria-label="MD進捗">
        <thead><tr>
          <th scope="col" class="corner">キャラクター</th>
          {#each columns as col (col.md.id)}
            <th scope="col">
              {#if showingSample}
                <span class="column">{col.label}</span>
              {:else}
              <button class="column" type="button" aria-label={col.label + 'の設定'}
                onclick={() => openDetail({ mdId: col.md.id })}>
                {#if col.thumbnail}<img src={col.thumbnail} alt="ゲーム内のMD名" />{/if}
                {#if col.md.name || !col.thumbnail}{col.label}{/if}
              </button>
              {/if}
            </th>
          {/each}
        </tr></thead>
        <tbody>
          {#each people as person (person.id)}
            <tr>
              <th scope="row" class="person">
                {#if !showingSample && saved.characters.some((c) => c.id === person.id)}
                  <button class="profile" type="button" aria-label={person.name + 'のキャラクター設定'}
                    onclick={() => openDetail({ characterId: person.id })}>
                    {person.name}
                    {#if person.thumbnail}<img src={person.thumbnail} alt="ゲーム内のキャラ名" />{/if}
                    {#if person.jobName}<small>{person.jobName}</small>{/if}
                    {#if person.memo}<small>{person.memo}</small>{/if}
                  </button>
                {:else}{person.name}{/if}
              </th>
              {#each columns as col (col.md.id)}
                {@const cell = person.cells.get(col.md.id)}
                {#if cell?.record && cell.nextAt !== undefined}
                  {@const record = cell.record}
                  {@const ready = cell.nextAt <= now}
                  {@const status = cell.inside ? '入場中' : ready ? '入場可' : '待機中'}
                  <td class={cell.inside ? 'inside' : ready ? 'ready' : 'waiting'}>
                    <button class="cell" type="button" aria-label={person.name + '・' + col.label + '・' + status + '。入場記録を表示'}
                      onclick={() => openDetail({ mdId: col.md.id, characterId: person.id, recordId: record.id })}>
                      <strong><span aria-hidden="true">{cell.inside ? '●' : ready ? '✓' : '×'}</span> {status}</strong>
                      {#if cell.inside}
                        <time datetime={new Date(record.at).toISOString()}>入場 {shortTime.format(record.at)}</time>
                      {:else}
                        <time datetime={new Date(cell.nextAt).toISOString()} title={'次回入場 ' + dateTime.format(cell.nextAt)}>{shortTime.format(cell.nextAt)}</time>
                      {/if}
                      {#if cell.quota}<small>共通 残り{cell.quota.remaining}/{cell.quota.limit}回</small>{/if}
                    </button>
                  </td>
                {:else if cell?.quota}
                  {@const locked = cell.quota.availableAt > now}
                  <td class:waiting={locked}><div class="cell">
                    <strong>{locked ? '× 待機中' : '— 未記録'}</strong>
                    {#if locked}<time datetime={new Date(cell.quota.availableAt).toISOString()}>{shortTime.format(cell.quota.availableAt)}</time>{/if}
                    <small>共通 残り{cell.quota.remaining}/{cell.quota.limit}回</small>
                  </div></td>
                {:else}
                  <td class="empty-cell"><span aria-hidden="true">—</span><span class="sr-only">未記録</span></td>
                {/if}
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if !people.length}<p class="empty">MDへの入場を初めて記録すると、ここにキャラが追加されます。</p>{/if}
  {/if}
  {#if !columns.length}
    <p class="empty">監視中に自キャラのMD入場を記録すると、キャラとダンジョンが一覧に表示されます。</p>
  {/if}
</div>

<dialog bind:this={dialog} onclose={() => selection = undefined} aria-labelledby="detail-title">
  <header class="dialog-head">
    <h2 id="detail-title">{selection?.recordId ? (showingSample ? 'サンプルの入場記録' : '入場記録') : selection?.characterId ? 'キャラクター設定' : 'ダンジョン設定'}</h2>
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
          {#if selectedCell.quota}<dt>アカウント共通枠</dt><dd>残り {selectedCell.quota.remaining} / {selectedCell.quota.limit} 回</dd>{/if}
          {#if record.exit}
            <dt>退出{record.exit.source === 'scene' ? '（景色から推定）' : '（手動）'}</dt>
            <dd>{dateTime.format(record.exit.at)} JST</dd>
          {/if}
          <dt>{selectedCell.inside ? '退出後の再入場' : '次回入場'}</dt>
          <dd>{selectedCell.inside && selectedCell.nextAt <= now ? 'すぐに入場可' : dateTime.format(selectedCell.nextAt) + ' JST'}</dd>
        </dl>
        {#if !showingSample}
          {#if selectedCell.inside}
            <button class="primary" type="button" onclick={() => { leaveMd(record.id); refresh(); dialog.close(); }}>退出を記録</button>
          {/if}
          <button class="danger" type="button" onclick={() => { cancelEntry(record.id); refresh(); dialog.close(); }}>この入場を取り消す</button>
        {/if}
      {:else}
        <p>この入場記録は更新されました。</p>
      {/if}
    {:else}
      {#if selectedMd.thumbnail}<img src={selectedMd.thumbnail} alt="ゲーム内のMD名" />{/if}
      <MdSettingsForm md={selectedMd.md} onsaved={() => { refresh(); dialog.close(); }} />
    {/if}
  {:else if selectedPerson}
    {@const jobName = selectedPerson.jobName ?? ''}
    <form onsubmit={(e) => saveCharacter(e, selectedPerson!.id)}>
      <label>名前<input name="name" required pattern=".*\S.*" value={selectedPerson.name} /></label>
      <label>職業（ジョブ）
        <select name="jobName" value={jobName}>
          <option value="">未設定</option>
          {#if jobName && !fourthJobGroups.some((group) => group.jobs.includes(jobName))}
            <option value={jobName}>{jobName}（以前の登録）</option>
          {/if}
          {#each fourthJobGroups as group}
            <optgroup label={group.label}>
              {#each group.jobs as job}<option value={job}>{job}</option>{/each}
            </optgroup>
          {/each}
        </select>
      </label>
      <label>一言メモ<input name="memo" value={selectedPerson.memo ?? ''} placeholder="魔法型、ファーストキャラなど" /></label>
      <button type="submit" class="primary">設定を保存</button>
    </form>
  {/if}
</dialog>

<style>
  .list { min-width: 0; }
  .heading, .dialog-head, .actions { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: .75rem; }
  .heading p, .key, .corner, dialog dt { color: var(--soft); font-size: .82rem; }
  .heading p { margin-top: .3rem; }
  .heading p span { padding: 0 .3rem; }
  .sample-switch { display: inline-flex; align-items: center; gap: .35rem; font-size: .9rem; cursor: pointer; }
  .key { display: flex; flex-wrap: wrap; align-items: center; gap: .3rem 1rem; margin: 1rem 0 .6rem; }
  .key b { margin-right: .2rem; }
  .timezone { margin-left: auto; }
  .available-mark, .ready strong { color: var(--ready); }
  .inside-mark, .inside strong { color: #8ecfff; }
  .waiting-mark, .waiting strong { color: var(--wait); }
  .table-wrap { overflow: auto; max-height: 70vh; border: 1px solid var(--line); }
  table { border-collapse: separate; border-spacing: 0; width: 100%; font-size: .85rem; text-align: center; }
  th, td { border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); padding: 0; }
  tr > :last-child { border-right: 0; }
  tbody tr:last-child > * { border-bottom: 0; }
  thead th { position: sticky; top: 0; z-index: 2; background: var(--panel); }
  .person, .corner { position: sticky; left: 0; text-align: left; padding: .55rem .8rem; min-width: 7rem; max-width: 12rem; overflow-wrap: anywhere; }
  .corner { z-index: 3; }
  .person { z-index: 1; background: var(--panel); }
  .profile { display: block; width: 100%; padding: .2rem 0; border: 0; text-align: left; overflow-wrap: anywhere; font-weight: 650; }
  .profile small { display: block; color: var(--soft); font-weight: normal; }
  img { display: block; max-width: 100%; height: auto; image-rendering: pixelated; }
  .person img, dd img { margin-top: .25rem; }
  .column, .cell { width: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; background: transparent; border: 0; border-radius: 0; }
  .column { min-width: 6.5rem; min-height: 2.6rem; padding: .4rem .6rem; overflow-wrap: anywhere; font-weight: 650; }
  .cell { min-height: 2.8rem; gap: .1rem; padding: .25rem; }
  .cell strong { font-weight: 550; font-size: .85rem; }
  .cell time { color: var(--soft); font: .76rem/1.3 var(--numbers); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .cell:focus-visible, .column:focus-visible { outline-offset: -2px; }
  .empty-cell { color: var(--soft); height: 2.8rem; }
  .empty { padding: 1.25rem; background: var(--panel); border: 1px solid var(--line); margin-top: 1rem; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  dialog { background: var(--panel); color: var(--ink); border: 1px solid var(--line); border-top: 2px solid var(--accent); border-radius: 4px; padding: 1.25rem; width: min(27rem, calc(100% - 2rem)); }
  dialog::backdrop { background: #05070bd6; }
  .dialog-head { margin-bottom: 1.2rem; }
  dialog form { display: grid; gap: .85rem; margin-top: 1rem; }
  dialog label { display: grid; gap: .3rem; font-size: .87rem; }
  dialog input, dialog select { width: 100%; }
  dialog dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: .85rem 1rem; margin-bottom: 1.2rem; font-size: .92rem; font-variant-numeric: tabular-nums; }
  dialog dd { overflow-wrap: anywhere; }
  @media (max-width: 550px) { .timezone { margin-left: 0; } .person, .corner { min-width: 5rem; max-width: 8rem; } }
</style>
