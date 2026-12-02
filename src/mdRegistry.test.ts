import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mdNameTemplates } from './anchors/mdNames';
import { cancelEntry, deleteCharacter, deleteMd, leaveMd, loadMdOverview, nextEntryAt, registerMdSightings, resetMdDetection, saveCharacterSettings, saveMdSettings, setCharacterAccount } from './mdRegistry';
import { encodeBits, storage, type MdEntry } from './storage';
import type { MdNameResultMessage, MdNameSighting } from './worker/protocol';

const first = Date.parse('2026-12-01T04:50:00+09:00');
const minute = 60_000;
const day = 1440 * minute;
const md: MdEntry = { id: 'md', name: 'MD', recordOn: 'enter' };
const sighting: MdNameSighting = {
  width: 8, height: 1, bits: Uint8Array.of(255), isSelf: true, selfScore: 1,
  score: 1, x: 0, y: 0, thumbnail: { width: 1, height: 1, data: new Uint8ClampedArray(4) },
};

function frame(char: number | null, at: number, sightings = [sighting]): MdNameResultMessage {
  return {
    type: 'md-name-result', at, sightings, currentCharacter: null,
    characterPrint: char === null ? null : { width: 8, height: 1, bits: Uint8Array.of(char) },
  };
}

describe('キャラ別のMD入場', () => {
  beforeEach(() => {
    localStorage.clear();
    resetMdDetection();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  it('Aと20分後のBを別々に記録し、Bだけを取り消しても監視再開時に復活しない', () => {
    registerMdSightings(frame(1, first));
    registerMdSightings(frame(1, first + 5000));
    registerMdSightings(frame(2, first + 20 * minute));
    const [a, b] = loadMdOverview().items[0].rows;
    expect(a.record?.at).toBe(first);
    expect(b.record?.at).toBe(first + 20 * minute);
    expect(a.id).not.toBe(b.id);
    expect(a.nextAt).toBe(first + 10 * minute);
    expect(b.nextAt).toBe(first + 10 * minute + day);
    cancelEntry(b.record!.id);
    resetMdDetection();
    registerMdSightings(frame(2, first + 21 * minute));
    expect(loadMdOverview().items[0].rows).toEqual([a]);
    expect(loadMdOverview().enteredCharacters.map((c) => c.id)).toEqual([a.id]);
    expect(storage.loadData().records).toEqual([a.record]);
  });

  it('記録の取り消し後は前回の時刻を表示し、古いキャラ不明の記録も残す', () => {
    registerMdSightings(frame(1, first));
    registerMdSightings(frame(1, first + 5000));
    const [before] = loadMdOverview().items[0].rows;
    const data = storage.loadData();
    data.records.push({ ...before.record!, id: 'legacy', characterId: '' });
    storage.saveData(data);
    registerMdSightings(frame(1, first + minute, []));
    registerMdSightings(frame(1, first + day));
    const [after, legacy] = loadMdOverview().items[0].rows;
    expect(after.record?.at).toBe(first + day);
    expect(legacy.record?.id).toBe('legacy');
    cancelEntry(after.record!.id);
    expect(loadMdOverview().items[0].rows).toEqual([{ ...before, inside: false }, legacy]);
  });

  it('自キャラを特定できない行や他人の行は記録しない', () => {
    registerMdSightings(frame(null, first));
    registerMdSightings(frame(null, first + 5000));
    registerMdSightings(frame(1, first + minute, [{ ...sighting, isSelf: false }]));
    expect(storage.loadData().records).toHaveLength(0);
    expect(storage.loadData().characters).toHaveLength(0);
  });

  it('名前欄からキャラを識別し、本人のMD入場を記録した時点で一覧に出す', () => {
    expect(registerMdSightings(frame(1, first, [])).characterAdded).toBe(false);
    expect(registerMdSightings(frame(2, first + 5000, [])).characterAdded).toBe(false);
    expect(registerMdSightings(frame(2, first + 10000, [])).characterAdded).toBe(true);
    const { characters, items } = loadMdOverview();
    expect(characters).toHaveLength(1);
    expect(items).toHaveLength(0);
    expect(loadMdOverview().enteredCharacters).toHaveLength(0);
    const foreign = [{ ...sighting, isSelf: false }];
    registerMdSightings(frame(2, first + 15000, foreign));
    registerMdSightings(frame(2, first + 20000, foreign));
    expect(loadMdOverview().items[0].rows).toHaveLength(0);
    expect(storage.loadData().records).toHaveLength(0);
    resetMdDetection();
    expect(registerMdSightings(frame(2, first + 25000, [])).characterAdded).toBe(false);
    expect(loadMdOverview().characters).toEqual(characters);
    registerMdSightings(frame(1, first + 30000));
    expect(loadMdOverview().enteredCharacters.map((c) => c.id)).not.toContain(characters[0].id);
    registerMdSightings(frame(2, first + 35000));
    const overview = loadMdOverview();
    expect(overview.enteredCharacters).toHaveLength(2);
    expect(overview.items[0].rows.map((row) => row.id)).toEqual(overview.enteredCharacters.map((c) => c.id));
  });

  it('確認済みの自キャラの入場行が1回だけ見えても、そのキャラのマスに記録する', () => {
    registerMdSightings(frame(1, first, []));
    const result = registerMdSightings(frame(1, first + 5000));
    expect(result.recorded).toHaveLength(1);
    registerMdSightings(frame(1, first + 10000, []));
    const { characters, items } = loadMdOverview();
    expect(items[0].rows[0].record).toMatchObject({ characterId: characters[0].id, at: first + 5000 });
    expect(storage.loadData().records).toHaveLength(1);
  });

  it('監視開始やキャラ切替の最初の1フレームでだけ見えた新規MDを記録する', () => {
    const otherMd = { ...sighting, width: 16, bits: Uint8Array.of(15, 240) };
    expect(registerMdSightings(frame(1, first)).recorded).toHaveLength(1);
    expect(registerMdSightings(frame(2, first + 20 * minute, [otherMd])).recorded).toHaveLength(1);
    registerMdSightings(frame(2, first + 20 * minute + 5000, []));
    const { items } = loadMdOverview();
    expect(items.map((i) => i.rows.map((row) => row.record?.at))).toEqual([
      [first, undefined], [undefined, first + 20 * minute],
    ]);
  });

  it('MD別の条件変更を保存し、過去の入場についても再計算する', () => {
    registerMdSightings(frame(1, first));
    registerMdSightings(frame(1, first + 5000));
    saveMdSettings(loadMdOverview().items[0].md.id, 'MD', 1, 1);
    expect(loadMdOverview().items[0].rows[0].nextAt).toBe(first + 60 * minute);
    registerMdSightings(frame(1, first + 15 * minute, []));
    registerMdSightings(frame(1, first + 20 * minute));
    expect(storage.loadData().records).toHaveLength(1);
    saveMdSettings(loadMdOverview().items[0].md.id, 'MD', 3, 0);
    expect(loadMdOverview().items[0].rows[0].nextAt).toBe(first + 10 * minute + 2 * day);
  });

  it('午前5時ちょうどの入場は翌日の5時から再入場できる', () => {
    const five = first + 10 * minute;
    expect(nextEntryAt(md, five)).toBe(five + day);
  });

  it('3日後は入場から72時間を満了した時刻に再入場できる', () => {
    const result = registerMdSightings(frame(1, first));
    saveMdSettings(result.recorded[0].id, '72時間', 1, 0, 'threeDays');
    expect(loadMdOverview(first).items[0].rows[0].nextAt).toBe(first + 3 * day);
    expect(nextEntryAt({ ...md, resetCount: 3 }, first)).toBe(first + 2 * day + 10 * minute);
    expect(nextEntryAt({ ...md, resetMode: 'threeDays', minimumHours: 96 }, first)).toBe(first + 4 * day);
    registerMdSightings(frame(1, first + day, []));
    expect(registerMdSightings(frame(1, first + 3 * day - 1)).recorded).toHaveLength(0);
    registerMdSightings(frame(1, first + 3 * day - 1, []));
    expect(registerMdSightings(frame(1, first + 3 * day)).recorded).toHaveLength(1);
  });

  it('日次枠を同じアカウントで共有し、別アカウントは独立し、取り消しと朝5時の回復を反映する', () => {
    const target = registerMdSightings(frame(1, first));
    const id = target.recorded[0].id;
    const other = [{ ...sighting, width: 16, bits: Uint8Array.of(15, 240) }];
    const people = [2, 3, 4].map((n) => registerMdSightings(frame(n, first, other)).characterId!);
    const [second, separate, fourth] = people;
    for (const person of [target.characterId!, second, fourth]) setCharacterAccount(person, ' A ');
    setCharacterAccount(separate, 'B');
    saveMdSettings(id, '対象', 1, 0, 'none', undefined, { period: 'daily', count: 2 });
    expect(registerMdSightings(frame(2, first + minute)).recorded).toHaveLength(1);
    expect(registerMdSightings(frame(4, first + 2 * minute)).recorded).toHaveLength(0);
    const rows = loadMdOverview(first + 2 * minute).items[0].rows;
    expect(rows.map((r) => r.quota?.remaining)).toEqual([0, 0, 2, 0]);
    expect(rows[3].record).toBeUndefined();
    expect(rows[3].nextAt).toBe(first + 10 * minute);
    expect(registerMdSightings(frame(3, first + 3 * minute)).recorded).toHaveLength(1);
    deleteCharacter(second);
    expect(loadMdOverview(first + 3 * minute).items[0].rows.map((r) => r.quota?.remaining)).toEqual([0, 1, 0]);
    cancelEntry(rows[1].record!.id);
    expect(loadMdOverview(first + 3 * minute).items[0].rows.map((r) => r.quota?.remaining)).toEqual([1, 1, 1]);
    expect(loadMdOverview(first + 10 * minute).items[0].rows.map((r) => r.quota?.remaining)).toEqual([2, 2, 2]);
  });

  it('未設定キャラは同一アカウントにまとめ、3日制の共通枠は各入場から72時間後に1回ずつ回復する', () => {
    const firstVisit = registerMdSightings(frame(1, first));
    const id = firstVisit.recorded[0].id;
    saveMdSettings(id, '対象', 1, 0, 'none', undefined, { period: 'threeDays', count: 2 });
    registerMdSightings(frame(1, first + minute, []));
    expect(registerMdSightings(frame(1, first + 2 * minute)).recorded).toHaveLength(0);
    registerMdSightings(frame(2, first + 60 * minute));
    const quota = (at: number) => loadMdOverview(at).items[0].rows[0].quota!;
    const reset = first + 3 * day;
    expect(quota(reset - 1)).toMatchObject({ remaining: 0, availableAt: reset, refreshAt: reset });
    expect(quota(reset)).toMatchObject({ remaining: 1, refreshAt: reset + 60 * minute });
    expect(quota(reset + 60 * minute).remaining).toBe(2);
  });

  it('同じ公式枠の難易度をまとめ、火曜正午の枠回復と入場からの最低時間の両方を満たす', () => {
    const noon = Date.parse('2026-12-01T12:00:00+09:00');
    const data = storage.loadData();
    data.mds = ['ノーマル', 'ハード'].map((mode) => ({ ...md, id: mode, name: 'ファロス燈台地下迷宮（' + mode + '）' }));
    for (const entry of data.mds) {
      data.characters.push({ id: entry.id, name: entry.id, printId: entry.id });
      data.records.push({ at: noon - minute, characterId: entry.id, targetId: entry.id, id: entry.id, targetType: 'md', source: 'auto' });
    }
    storage.saveData(data);
    const [group] = loadMdOverview(noon - 1).items;
    expect(group.md.accountLimit).toEqual({ period: 'weekly', count: 15 });
    expect(group.rows.map((r) => r.quota?.remaining)).toEqual([13, 13]);
    saveMdSettings(group.md.id, 'ファロス', 1, 0, 'weekly', undefined, { period: 'weekly', count: 2, minimumHours: 3 });
    const after = loadMdOverview(noon).items[0].rows;
    expect(after[0].quota).toMatchObject({ remaining: 2, availableAt: noon - minute + 180 * minute });
    expect(after[1].nextAt).toBe(after[0].nextAt);
    saveMdSettings(group.md.id, 'ファロス', 1, 0, 'weekly', undefined, null);
    expect(loadMdOverview(noon).items[0].rows[0].quota).toBeUndefined();
  });

  it('同じキャラが入場前の景色に2回続けて戻った時だけ退出を推定する', () => {
    const outside = Uint8Array.from({ length: 96 }, (_, i) => i + 30);
    const inside = outside.map((v) => v + 100);
    function observe(tick: number, scene: Uint8Array | undefined, sightings: MdNameSighting[] = [], char: number | null = 1) {
      return registerMdSightings({ ...frame(char, first + tick * 5000, sightings), scene });
    }
    observe(0, outside);
    observe(1, outside);
    observe(2, undefined, [], null); // 入場時のロード画面
    observe(3, inside, [sighting]);
    observe(4, inside);
    expect(loadMdOverview().items[0].rows[0].inside).toBe(true);
    observe(5, outside);
    observe(6, undefined, [], null);
    expect(observe(7, outside).exited).toBe(false);
    expect(observe(8, outside, [], 2).exited).toBe(false);
    resetMdDetection(); // 監視再開後も、確認済みの屋外・屋内の状態を使う
    expect(observe(9, outside).exited).toBe(false);
    expect(observe(10, outside).exited).toBe(true);
    const { rows } = loadMdOverview().items[0];
    expect(rows[0].inside).toBe(false);
    expect(rows[0].record).toMatchObject({ at: first + 15000, exit: { source: 'scene', at: first + 50000 } });
    expect(rows[0].nextAt).toBe(first + 10 * minute);
    expect(storage.loadData().records).toHaveLength(1);
  });

  it('週枠が残っていても入場中を保持し、退出後の新しい入場だけを次の1回に数える', () => {
    const hits = [{ ...sighting, ...mdNameTemplates[0] }];
    registerMdSightings(frame(1, first, hits));
    registerMdSightings(frame(1, first + minute, []));
    registerMdSightings(frame(1, first + 2 * minute, hits));
    const firstVisit = loadMdOverview().items[0].rows[0];
    expect(firstVisit).toMatchObject({ inside: true, nextAt: first });
    expect(storage.loadData().records).toHaveLength(1);
    leaveMd(firstVisit.record!.id);
    expect(loadMdOverview().items[0].rows[0]).toMatchObject({ inside: false, nextAt: first });
    registerMdSightings(frame(1, first + 3 * minute, []));
    registerMdSightings(frame(1, first + 4 * minute, hits));
    leaveMd(firstVisit.record!.id); // 古い詳細画面から新しい入場を終了できない
    const secondVisit = loadMdOverview().items[0].rows[0];
    expect(secondVisit.inside).toBe(true);
    leaveMd(secondVisit.record!.id);
    expect(loadMdOverview().items[0].rows[0]).toMatchObject({
      inside: false, nextAt: Date.parse('2026-12-01T12:00:00+09:00'),
    });
  });

  it('仮名の画像を登録名に切り替え、再検出や履歴表示でも同じ登録を使う', () => {
    registerMdSightings(frame(1, first));
    const prints = storage.loadPrints();
    prints.characterPrints[0].thumbnail = 'character-image';
    prints.mdPrints[0].thumbnail = 'md-image';
    storage.savePrints(prints);
    const before = loadMdOverview();
    expect(before.characters[0].thumbnail).toBe('character-image');
    expect(before.items[0].thumbnail).toBe('md-image');
    expect(before.history[0].md.thumbnail).toBe('md-image');
    saveCharacterSettings(before.characters[0].id, 'キャラ1', 'アリテア', '');
    saveMdSettings(before.items[0].md.id, '周回MD', 1, 0);
    resetMdDetection();
    expect(registerMdSightings(frame(1, first + minute)).added).toHaveLength(0);
    const after = loadMdOverview();
    expect(after.characters).toHaveLength(1);
    expect(after.characters[0]).toMatchObject({ name: 'キャラ1', jobName: 'アリテア', nameRegistered: true });
    expect(after.characters[0].thumbnail).toBeUndefined();
    expect(after.items[0].thumbnail).toBeUndefined();
    expect(after.history[0].md.thumbnail).toBeUndefined();
    deleteMd(before.items[0].md.id);
    expect(loadMdOverview().history[0].md).toEqual({ name: '周回MD' });
  });

  it('同じ略称を付けた別モードを区別し、過去の入場と編集済みのキャラ名を削除後も履歴に残す', () => {
    const hits = mdNameTemplates.map((t) => ({ ...sighting, ...t }));
    registerMdSightings(frame(1, first, hits));
    const initial = loadMdOverview();
    const [fourth, story] = initial.items;
    expect(story.rows[0].nextAt).toBe(first + 60 * minute);
    saveCharacterSettings(initial.characters[0].id, 'ルナ', 'アークメイジ', '魔法型');
    saveMdSettings(fourth.md.id, '研究所', 2, 0, 'weekly');
    saveMdSettings(story.md.id, '研究所', 1, 2, 'daily');
    registerMdSightings(frame(1, first + minute, []));
    registerMdSightings(frame(1, first + day, [hits[1]]));
    const saved = loadMdOverview();
    expect(saved.characters[0]).toMatchObject({ name: 'ルナ', jobName: 'アークメイジ', memo: '魔法型' });
    expect(saved.items.map((i) => i.md.catalogName)).toEqual(mdNameTemplates.map((t) => t.name));
    expect(saved.items[1].rows[0].nextAt).toBe(first + day + 120 * minute);
    expect(saved.history.map((h) => h.record.at)).toEqual([first + day, first, first]);
    deleteCharacter(initial.characters[0].id);
    deleteMd(story.md.id);
    registerMdSightings(frame(1, first + day + minute, [hits[1]]));
    const deleted = loadMdOverview();
    expect(deleted.characters).toHaveLength(0);
    expect(deleted.items).toHaveLength(1);
    expect(deleted.items[0].rows).toHaveLength(0);
    expect(deleted.history).toEqual(saved.history);
  });

  it('4thモードの入場枠はキャラごとに2回あり、火曜正午に回復する', () => {
    const hit = [{ ...sighting, ...mdNameTemplates[0] }];
    const noon = Date.parse('2026-12-01T12:00:00+09:00');
    registerMdSightings(frame(1, noon - day, hit));
    leaveMd(storage.loadData().records[0].id);
    registerMdSightings(frame(1, noon - day + minute, []));
    registerMdSightings(frame(1, noon - 30 * minute, hit));
    registerMdSightings(frame(2, noon - 29 * minute, hit));
    expect(loadMdOverview().items[0].rows.map((r) => r.nextAt)).toEqual([noon, noon - 29 * minute]);
    registerMdSightings(frame(1, noon - 25 * minute, []));
    expect(registerMdSightings(frame(1, noon - 10 * minute, hit)).recorded).toHaveLength(0);
    registerMdSightings(frame(1, noon - minute, []));
    expect(registerMdSightings(frame(1, noon, hit)).recorded).toHaveLength(1);
    expect(loadMdOverview().items[0].rows[0].nextAt).toBe(noon);
  });

  it('新規入場をテキスト名で保存し、旧登録と手入力の表記揺れも同じ列に表示する', () => {
    const [fourth, story] = mdNameTemplates;
    const hits = [fourth, story].map((t) => ({ ...sighting, ...t }));
    registerMdSightings(frame(1, first, hits));
    registerMdSightings(frame(1, first + 5000, hits));
    const data = storage.loadData();
    expect(data.mds.map((m) => m.name)).toEqual([fourth.name, story.name]);
    data.mds[0].name = '';
    data.mds.push({ ...md, id: 'manual', name: '生体工学研究所の記録 (４ＴＨモード) ', resetCount: 3 });
    data.records.push({ ...data.records[0], characterId: 'legacy-person', targetId: 'manual', id: 'legacy' });
    storage.saveData(data);
    const prints = storage.loadPrints();
    delete prints.mdPrints[0].textKey;
    storage.savePrints(prints);
    const [group, other] = loadMdOverview().items;
    expect(group.md).toMatchObject({ name: fourth.name, id: 'manual', resetCount: 3 });
    expect(group.rows.map((row) => row.record?.id)).toEqual([data.records[0].id, 'legacy']);
    expect(other.md.name).toBe(story.name);
    expect(registerMdSightings(frame(2, first + 20 * minute, hits)).added).toEqual([]);
    expect(loadMdOverview().items).toHaveLength(2);
  });

  it('名前を手動で付けたMDに、同じモードの旧登録をまとめる', () => {
    const [template] = mdNameTemplates;
    const data = storage.loadData(), prints = storage.loadPrints();
    for (const [id, name] of [['old', ''], ['named', '研究所周回']]) {
      data.mds.push({ ...md, id, name, printId: id });
      prints.mdPrints.push({ id, width: template.width, height: template.height, bits: encodeBits(template.bits) });
    }
    storage.saveData(data);
    storage.savePrints(prints);
    expect(loadMdOverview().items.map((i) => i.md.name)).toEqual(['研究所周回']);
  });

  it('同名の保存済みMDを1列にまとめ、各キャラの最新記録と取り消しを維持する', () => {
    const data = storage.loadData();
    data.mds = [
      { ...md, id: 'old', name: '試練（Ａ）' },
      { ...md, id: 'duplicate', name: ' 試練(A) ' },
      { ...md, id: 'other', name: '試練（Ｂ）' },
    ];
    const base = { targetType: 'md' as const, source: 'auto' as const, at: first };
    data.records = [
      { ...base, id: 'a1', targetId: 'old', characterId: 'a' },
      { ...base, id: 'b1', targetId: 'duplicate', characterId: 'b' },
      { ...base, id: 'a2', targetId: 'duplicate', characterId: 'a', at: first + day },
    ];
    storage.saveData(data);
    const overview = loadMdOverview();
    expect(overview.items.map((item) => item.md.id)).toEqual(['old', 'other']);
    expect(overview.items[0].rows.map((r) => r.record?.id)).toEqual(['a2', 'b1']);
    expect(storage.loadData()).toEqual(data);
    cancelEntry('a2');
    expect(loadMdOverview().items[0].rows.map((r) => r.record?.id)).toEqual(['a1', 'b1']);
    saveMdSettings('old', '新しい名前', 3, 1);
    expect(loadMdOverview().items).toHaveLength(2);
    expect(storage.loadData().mds.slice(0, 2)).toEqual([
      { ...md, id: 'old', name: '新しい名前', resetCount: 3, minimumHours: 1 },
      { ...md, id: 'duplicate', name: '新しい名前', resetCount: 3, minimumHours: 1 },
    ]);
    deleteMd('old');
    expect(loadMdOverview().items.map((item) => item.md.id)).toEqual(['other']);
  });

  it('位置が1px違う未命名の指紋と名前付き登録をまとめ、旧IDの入場を二重記録しない', () => {
    const original = { ...sighting, width: 6, bits: Uint8Array.of(0b111011) };
    const shifted = { ...sighting, width: 7, bits: Uint8Array.of(0b1110110) };
    registerMdSightings(frame(1, first, [original]));
    registerMdSightings(frame(1, first + 5000, [shifted]));
    const data = storage.loadData();
    expect(data.mds).toHaveLength(1);
    const prints = storage.loadPrints();
    prints.mdPrints.push({ id: 'named', bits: btoa(String.fromCharCode(original.bits[0])), width: 6, height: 1 });
    data.mds.push({ ...md, id: 'named', printId: 'named' });
    storage.saveData(data);
    storage.savePrints(prints);
    expect(loadMdOverview().items.map((item) => item.md.id)).toEqual(['named']);
    // チャットには同じ入場行がリセット後まで残っている。
    expect(registerMdSightings(frame(1, first + day, [original, shifted])).recorded).toHaveLength(0);
    expect(storage.loadData().records).toHaveLength(1);
    expect(loadMdOverview().items[0].rows[0].record?.at).toBe(first);
  });
});
