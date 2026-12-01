<script lang="ts">
  import ListTab from './tabs/ListTab.svelte';
  import MonitorTab from './tabs/MonitorTab.svelte';
  import PlaceholderTab from './tabs/PlaceholderTab.svelte';

  type TabId = 'list' | 'monitor' | 'review' | 'history' | 'settings';

  const tabs: { id: TabId; label: string }[] = [
    { id: 'list', label: '一覧' },
    { id: 'monitor', label: '監視' },
    { id: 'review', label: '確認待ち' },
    { id: 'history', label: '履歴' },
    { id: 'settings', label: '設定' },
  ];

  let active = $state<TabId>('monitor');
  let listTab = $state<ListTab>();

  // 監視中に新しいMDが見つかったら、一覧タブを開いた時に最新の内容が出るようにする
  function handleMdAdded(): void {
    listTab?.refresh();
  }
</script>

<main>
  <h1>クールタイム帳 (画面認識版)</h1>

  <nav class="tabs">
    {#each tabs as tab (tab.id)}
      <button class:active={active === tab.id} onclick={() => (active = tab.id)}>
        {tab.label}
      </button>
    {/each}
  </nav>

  <section class="panel">
    <!-- タブを切り替えても監視を止めないため、表示を切り替えるだけにする -->
    <div hidden={active !== 'monitor'}>
      <MonitorTab onMdAdded={handleMdAdded} />
    </div>
    <div hidden={active !== 'list'}>
      <ListTab bind:this={listTab} />
    </div>
    {#if active !== 'monitor' && active !== 'list'}
      <PlaceholderTab label={tabs.find((t) => t.id === active)?.label ?? ''} />
    {/if}
  </section>
</main>

<style>
  main {
    max-width: 960px;
    margin: 0 auto;
    padding: 1rem;
    font-family: system-ui, sans-serif;
  }
  .tabs {
    display: flex;
    gap: 0.5rem;
    border-bottom: 1px solid #ccc;
    margin-bottom: 1rem;
  }
  .tabs button {
    padding: 0.5rem 1rem;
    border: none;
    background: none;
    cursor: pointer;
    border-bottom: 2px solid transparent;
  }
  .tabs button.active {
    border-bottom-color: #2563eb;
    font-weight: bold;
  }
</style>
