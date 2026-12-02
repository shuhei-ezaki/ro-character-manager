<script lang="ts">
  import { deleteCharacter, deleteMd, setCharacterAccount, type MdOverview } from '../mdRegistry';
  let { overview, refresh }: { overview: MdOverview; refresh: () => void } = $props();

  function remove(kind: 'character' | 'md', id: string, name: string) {
    if (!window.confirm(`「${name}」を削除しますか？ 過去の入場履歴は残ります。`)) return;
    if (kind === 'character') deleteCharacter(id);
    else deleteMd(id);
    refresh();
  }
</script>

<h2>設定</h2>
<section>
  <h3>キャラクター</h3>
  <p>同じアカウントのキャラには同じ呼び名を設定します。空欄のキャラはひとつのアカウントとして集計します。</p>
  <datalist id="account-names">{#each [...new Set(overview.characters.map((c) => c.account).filter(Boolean))] as name}<option value={name}></option>{/each}</datalist>
  <ul>
    {#each overview.characters as person (person.id)}
      <li>
        <div>{person.name}{#if person.jobName}<small>{person.jobName}</small>{/if}
          {#if person.thumbnail}<img src={person.thumbnail} alt="ゲーム内のキャラ名" />{/if}
        </div>
        <label>アカウントの呼び名<input list="account-names" value={person.account ?? ''} placeholder="共通（未設定）"
          onchange={(e) => { setCharacterAccount(person.id, e.currentTarget.value); refresh(); }} /></label>
        <button class="danger" aria-label={person.name + 'を削除'} onclick={() => remove('character', person.id, person.name)}>削除</button>
      </li>
    {:else}<li>登録されたキャラクターはありません。</li>{/each}
  </ul>
</section>
<section>
  <h3>ダンジョン</h3>
  <ul>
    {#each overview.items as { md, thumbnail, label } (md.id)}
      <li>
        <div>{label}{#if thumbnail}<img src={thumbnail} alt="ゲーム内のMD名" />{/if}</div>
        <button class="danger" aria-label={label + 'を削除'} onclick={() => remove('md', md.id, label)}>削除</button>
      </li>
    {:else}<li>登録されたMDはありません。</li>{/each}
  </ul>
</section>

<style>
  section { max-width: 42rem; margin-top: 1.5rem; }
  h3 { font-size: 1rem; }
  p, label { color: var(--soft); font-size: .86rem; }
  label { display: grid; margin-left: auto; }
  input { width: 12rem; max-width: 100%; }
  @media (max-width: 600px) { li { flex-wrap: wrap; } }
  ul { padding: 0; margin: .5rem 0; list-style: none; border-top: 1px solid var(--line); }
  li { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding: .65rem 0; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
  small { margin-left: .6rem; color: var(--soft); }
  img { display: block; max-width: 100%; image-rendering: pixelated; }
  button { flex-shrink: 0; }
</style>
