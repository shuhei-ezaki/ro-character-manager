import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mdNameTemplates } from './anchors/mdNames';
import { cancelEntry, deleteMd, loadMdOverview, nextEntryAt, registerMdSightings, resetMdDetection, saveMdSettings } from './mdRegistry';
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
    expect(loadMdOverview().items[0].rows).toEqual([a, { ...b, record: undefined, nextAt: undefined }]);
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
    expect(loadMdOverview().items[0].rows).toEqual([before, legacy]);
  });

  it('自キャラを特定できない行や他人の行は記録しない', () => {
    registerMdSightings(frame(null, first));
    registerMdSightings(frame(null, first + 5000));
    registerMdSightings(frame(1, first + minute, [{ ...sighting, isSelf: false }]));
    expect(storage.loadData().records).toHaveLength(0);
    expect(storage.loadData().characters).toHaveLength(0);
  });

  it('入場行が流れていても基本情報の名前が2回一致したらMD未登録の一覧に出す', () => {
    expect(registerMdSightings(frame(1, first, [])).characterAdded).toBe(false);
    expect(registerMdSightings(frame(2, first + 5000, [])).characterAdded).toBe(false);
    expect(registerMdSightings(frame(2, first + 10000, [])).characterAdded).toBe(true);
    const { characters, items } = loadMdOverview();
    expect(characters).toHaveLength(1);
    expect(items).toHaveLength(0);
    const foreign = [{ ...sighting, isSelf: false }];
    registerMdSightings(frame(2, first + 15000, foreign));
    registerMdSightings(frame(2, first + 20000, foreign));
    expect(loadMdOverview().items[0].rows[0].id).toBe(characters[0].id);
    expect(storage.loadData().records).toHaveLength(0);
    resetMdDetection();
    expect(registerMdSightings(frame(2, first + 25000, [])).characterAdded).toBe(false);
    expect(loadMdOverview().characters).toEqual(characters);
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
