<script lang="ts">
  import { deleteMd, loadMdList, renameMd, type MdListItem } from '../mdRegistry';

  let items = $state<MdListItem[]>(loadMdList());

  export function refresh(): void {
    items = loadMdList();
  }

  function onRename(id: string, value: string): void {
    renameMd(id, value);
    refresh();
  }

  function onDelete(id: string): void {
    deleteMd(id);
    refresh();
  }
</script>

<div class="list">
  <div class="header">
    <h2>MD一覧</h2>
    <button onclick={refresh} type="button">再読み込み</button>
  </div>

  {#if items.length === 0}
    <p class="empty">
      まだMDが登録されていません。監視中にチャット欄へ「メモリアルダンジョン[〜]に入場しました」の行が出ると、
      MD名を切り出して自動で追加します。
    </p>
  {:else}
    <table>
      <thead>
        <tr>
          <th>MD名(画面から切り出し)</th>
          <th>名前</th>
          <th>自キャラの最終入場</th>
          <th>記録するタイミング</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {#each items as item (item.md.id)}
          <tr>
            <td>
              {#if item.print?.thumbnail}
                <img src={item.print.thumbnail} alt="MD名" />
              {:else}
                <span class="missing">(切り抜きなし)</span>
              {/if}
            </td>
            <td>
              <input
                type="text"
                value={item.md.name}
                placeholder="名前を付ける"
                onchange={(e) => onRename(item.md.id, e.currentTarget.value)}
              />
            </td>
            <td>
              {#if item.lastEntryAt}
                {new Date(item.lastEntryAt).toLocaleString()}
              {:else}
                <span class="missing">未入場</span>
              {/if}
            </td>
            <td>{item.md.recordOn === 'enter' ? '入場時' : item.md.recordOn}</td>
            <td>
              <button onclick={() => onDelete(item.md.id)} type="button">削除</button>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</div>

<style>
  .list {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .header {
    display: flex;
    align-items: center;
    gap: 1rem;
  }
  .header h2 {
    margin: 0;
    font-size: 1.1rem;
  }
  .empty {
    color: #666;
  }
  table {
    border-collapse: collapse;
  }
  th,
  td {
    border-bottom: 1px solid #ddd;
    padding: 0.4rem 0.6rem;
    text-align: left;
    vertical-align: middle;
  }
  th {
    font-size: 0.85rem;
    color: #555;
  }
  img {
    display: block;
    image-rendering: pixelated;
    transform: scale(1.5);
    transform-origin: left center;
    margin: 0.3rem 0;
  }
  .missing {
    color: #999;
  }
</style>
