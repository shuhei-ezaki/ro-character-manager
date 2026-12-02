<script lang="ts">
  import type { MdOverview } from '../mdRegistry';
  let { history }: { history: MdOverview['history'] } = $props();
  const date = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', dateStyle: 'short', timeStyle: 'medium' });
</script>

<h2>入場履歴</h2>
{#if history.length}
  <div class="scroll">
    <table>
      <thead><tr><th>入場日時（日本時間）</th><th>キャラクター</th><th>MD</th><th>記録方法</th></tr></thead>
      <tbody>
        {#each history as { record, character, md } (record.id)}
          <tr>
            <td><time datetime={new Date(record.at).toISOString()}>{date.format(record.at)}</time></td>
            <td>{character}</td>
            <td>{md.name}{#if md.thumbnail}<img src={md.thumbnail} alt="ゲーム内のMD名" />{/if}</td>
            <td>{record.source === 'auto' ? '自動' : '手動'}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{:else}
  <p>まだMDへの入場記録はありません。</p>
{/if}

<style>
  p, .scroll { margin-top: 1rem; }
  .scroll { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; text-align: left; font-size: .9rem; }
  th, td { border-bottom: 1px solid var(--line); padding: .65rem .8rem; }
  th { background: var(--panel); color: var(--soft); white-space: nowrap; }
  time { white-space: nowrap; font-variant-numeric: tabular-nums; }
  img { display: block; max-width: 16rem; image-rendering: pixelated; }
</style>
