<script lang="ts">
  import { prepareMdThumbnails } from './lib/mdTextKey';
  import { storage } from './storage';
  import { loadMdOverview, type MdOverview } from './mdRegistry';
  import ListTab from './tabs/ListTab.svelte';
  import MonitorTab from './tabs/MonitorTab.svelte';
  import HistoryTab from './tabs/HistoryTab.svelte';
  import SettingsTab from './tabs/SettingsTab.svelte';
  import GuideTab from './tabs/GuideTab.svelte';

  type TabId = 'list' | 'monitor' | 'history' | 'settings' | 'guide';

  const tabs: { id: TabId; label: string }[] = [
    { id: 'list', label: '一覧' },
    { id: 'monitor', label: '監視' },
    { id: 'history', label: '履歴' },
    { id: 'settings', label: '設定' },
    { id: 'guide', label: '使い方' },
  ];

  let active = $state<TabId>('monitor');
  let monitoring = $state(false);
  let overview = $state.raw<MdOverview>();
  function refresh() { overview = loadMdOverview(); }
  const initialMdImages = prepareMdThumbnails(storage.loadPrints().mdPrints).then(refresh);

</script>

<header class="topbar">
  <h1><img src="/favicon.svg" width="24" height="24" alt="" />クールタイム帳</h1>
  <span class="state" class:live={monitoring} role="status">{monitoring ? '監視中' : '監視停止中'}</span>
</header>

<div class="layout">
  <nav aria-label="メインナビゲーション">
    {#each tabs as tab (tab.id)}
      <button type="button" aria-current={active === tab.id ? 'page' : undefined}
        onclick={() => (active = tab.id)}>{tab.label}</button>
    {/each}
  </nav>

  <main>
    {#await initialMdImages}
      <p role="status">MD一覧を読み込み中…</p>
    {:then}
      <!-- 別の画面を開いても監視セッションと一覧を保持する。 -->
      <div hidden={active !== 'monitor'}>
        <MonitorTab bind:monitoring characters={overview?.characters ?? []} onListChanged={refresh} />
      </div>
      {#if overview}
        <div hidden={active !== 'list'}>
          <ListTab saved={overview} {refresh} />
        </div>
        {#if active === 'history'}
          <HistoryTab history={overview.history} />
        {:else if active === 'settings'}
          <SettingsTab {overview} {refresh} />
        {:else if active === 'guide'}
          <GuideTab />
        {/if}
      {/if}
    {/await}
  </main>
</div>

<style>
  .topbar { display: flex; align-items: center; justify-content: space-between; gap: 1rem; min-height: 3.8rem; padding: .7rem clamp(1rem, 2vw, 2rem); border-bottom: 1px solid var(--line); }
  h1 { display: flex; align-items: center; gap: .65rem; font-size: 1.15rem; }
  .state { display: inline-flex; align-items: center; gap: .45rem; color: var(--soft); font-size: .82rem; white-space: nowrap; }
  .state::before { content: ''; width: .48rem; height: .48rem; background: currentColor; border-radius: 50%; }
  .state.live { color: var(--ready); }
  .layout { display: grid; grid-template-columns: clamp(7.5rem, 11vw, 11rem) minmax(0, 1fr); min-height: calc(100dvh - 3.8rem); }
  nav { display: flex; flex-direction: column; gap: .25rem; padding: 1.4rem .65rem; border-right: 1px solid var(--line); }
  nav button { text-align: left; background: transparent; border: 0; border-radius: 0; padding: .7rem 1rem; color: var(--soft); white-space: nowrap; }
  nav button[aria-current] { color: var(--accent); background: var(--panel); box-shadow: inset 2px 0 var(--accent); }
  main { min-width: 0; padding: clamp(1rem, 2vw, 2rem); }
  @media (max-width: 700px) {
    .layout { display: block; }
    nav { flex-direction: row; overflow-x: auto; border: 0; border-bottom: 1px solid var(--line); padding: .25rem .5rem 0; gap: 0; }
    nav button { padding: .65rem .6rem; font-size: .9rem; }
    nav button[aria-current] { box-shadow: inset 0 -2px var(--accent); }
  }
</style>
