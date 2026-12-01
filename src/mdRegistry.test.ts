import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cancelEntry, loadMdList, nextEntryAt, registerMdSightings, resetMdDetection, setMdCooldown } from './mdRegistry';
import { storage, type MdEntry } from './storage';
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
    const [a, b] = loadMdList()[0].rows;
    expect(a.record?.at).toBe(first);
    expect(b.record?.at).toBe(first + 20 * minute);
    expect(a.id).not.toBe(b.id);
    expect(a.nextAt).toBe(first + 10 * minute);
    expect(b.nextAt).toBe(first + 10 * minute + day);
    cancelEntry(b.record!.id);
    resetMdDetection();
    registerMdSightings(frame(2, first + 21 * minute));
    expect(loadMdList()[0].rows).toEqual([a, { ...b, record: undefined, nextAt: undefined }]);
    expect(storage.loadData().records).toEqual([a.record]);
  });

  it('記録の取り消し後は前回の時刻を表示し、古いキャラ不明の記録も残す', () => {
    registerMdSightings(frame(1, first));
    registerMdSightings(frame(1, first + 5000));
    const [before] = loadMdList()[0].rows;
    const data = storage.loadData();
    data.records.push({ ...before.record!, id: 'legacy', characterId: '' });
    storage.saveData(data);
    registerMdSightings(frame(1, first + minute, []));
    registerMdSightings(frame(1, first + day));
    const [after, legacy] = loadMdList()[0].rows;
    expect(after.record?.at).toBe(first + day);
    expect(legacy.record?.id).toBe('legacy');
    cancelEntry(after.record!.id);
    expect(loadMdList()[0].rows).toEqual([before, legacy]);
  });

  it('自キャラを特定できない行や他人の行は記録しない', () => {
    registerMdSightings(frame(null, first));
    registerMdSightings(frame(null, first + 5000));
    registerMdSightings(frame(1, first + minute, [{ ...sighting, isSelf: false }]));
    expect(storage.loadData().records).toHaveLength(0);
    expect(storage.loadData().characters).toHaveLength(0);
  });

  it('MD別の条件変更を保存し、過去の入場についても再計算する', () => {
    registerMdSightings(frame(1, first));
    registerMdSightings(frame(1, first + 5000));
    setMdCooldown(loadMdList()[0].md.id, 1, 1);
    expect(loadMdList()[0].rows[0].nextAt).toBe(first + 60 * minute);
    registerMdSightings(frame(1, first + 15 * minute, []));
    registerMdSightings(frame(1, first + 20 * minute));
    expect(storage.loadData().records).toHaveLength(1);
    setMdCooldown(loadMdList()[0].md.id, 3, 0);
    expect(loadMdList()[0].rows[0].nextAt).toBe(first + 10 * minute + 2 * day);
  });

  it('午前5時ちょうどの入場は翌日の5時から再入場できる', () => {
    const five = first + 10 * minute;
    expect(nextEntryAt(md, five)).toBe(five + day);
  });
});
