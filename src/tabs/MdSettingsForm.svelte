<script lang="ts">
  import { untrack } from 'svelte';
  import { findPreset, mdCatalog } from '../mdCatalog';
  import { saveMdSettings } from '../mdRegistry';
  import type { AccountLimit, MdEntry } from '../storage';

  let { md, onsaved }: { md: MdEntry; onsaved: () => void } = $props();
  const initial = untrack(() => md);
  let catalog = $state(initial.catalogName ?? '');
  let name = $state(initial.name);
  let mode = $state(initial.resetMode ?? 'daily');
  let count = $state<number | undefined>(initial.resetCount ?? 1);
  let hours = $state<number | undefined>(initial.minimumHours ?? 0);
  let period = $state<AccountLimit['period'] | ''>(initial.accountLimit?.period ?? '');
  let limit = $state<number | undefined>(initial.accountLimit?.count ?? 1);
  let accountHours = $state<number | undefined>(initial.accountLimit?.minimumHours ?? 0);
  const source = $derived(findPreset(catalog)?.source);
  let error = $state('');

  function selectPreset(value: string) {
    const preset = findPreset(value);
    if (!preset) return;
    if (!name.trim() || name === catalog) name = preset.name;
    catalog = preset.name;
    mode = preset.resetMode ?? 'daily';
    count = preset.resetCount;
    hours = preset.minimumHours;
    period = preset.accountLimit?.period ?? '';
    limit = preset.accountLimit?.count ?? 1;
    accountHours = preset.accountLimit?.minimumHours ?? 0;
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    const repeats = mode === 'threeDays' || mode === 'none' ? 1 : count;
    if (repeats === undefined || hours === undefined || (period && (limit === undefined || accountHours === undefined))) return;
    const account = period ? { period, count: limit!, minimumHours: accountHours } : null;
    if (saveMdSettings(md.id, name, repeats, hours, mode, catalog, account)) onsaved();
    else error = '設定を保存できませんでした。回数と最低時間を確認してください。';
  }
</script>

<form onsubmit={save}>
  <label>MDの初期設定
    <select value={catalog} onchange={(e) => selectPreset(e.currentTarget.value)}>
      <option value="" disabled>MDを選択</option>
      {#if catalog && !mdCatalog.some((p) => p.name === catalog)}<option value={catalog}>{catalog}（登録済み）</option>{/if}
      <optgroup label="午前5時に更新">
        {#each mdCatalog.filter((p) => p.resetMode !== 'weekly') as preset}<option value={preset.name}>{preset.name}</option>{/each}
      </optgroup>
      <optgroup label="火曜正午に更新">
        {#each mdCatalog.filter((p) => p.resetMode === 'weekly') as preset}<option value={preset.name}>{preset.name}</option>{/each}
      </optgroup>
    </select>
  </label>
  {#if source}<a href={source} target="_blank" rel="noreferrer">公式の入場条件を確認</a>{/if}
  <label>ダンジョン名（略称可）<input bind:value={name} placeholder={catalog || '表示する名前'} /></label>
  <label>キャラのリセット時刻（日本時間）
    <select bind:value={mode}>
      <option value="daily">毎日 午前5時</option>
      <option value="weekly">毎週火曜日 正午</option>
      <option value="threeDays">3日後（入場から72時間）</option>
      <option value="none">個別リセットなし</option>
    </select>
  </label>
  {#if mode === 'daily' || mode === 'weekly'}<label>{mode === 'weekly' ? '週の入場可能回数' : '午前5時を迎える回数'}
    <input type="number" min="1" step="1" required bind:value={count} />
  </label>{/if}
  <label>入場からの最低時間（時間）<input type="number" min="0" step="any" required bind:value={hours} /></label>
  <label>アカウント共通の回数制限
    <select bind:value={period}>
      <option value="">なし</option>
      <option value="daily">毎日 午前5時に回復</option>
      <option value="weekly">毎週火曜日 正午に回復</option>
      <option value="threeDays">各入場から3日後に1回分回復</option>
    </select>
  </label>
  {#if period}
    <label>アカウント全体の入場可能回数<input type="number" min="1" step="1" required bind:value={limit} /></label>
    <label>アカウントの最終入場からの最低時間（時間）<input type="number" min="0" step="any" required bind:value={accountHours} /></label>
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
  <button class="primary" type="submit">設定を保存</button>
</form>

<style>
  form { display: grid; gap: .85rem; margin-top: 1rem; }
  label { display: grid; gap: .3rem; font-size: .87rem; }
  select, input { width: 100%; min-width: 0; }
  a { color: var(--accent); font-size: .85rem; }
</style>
