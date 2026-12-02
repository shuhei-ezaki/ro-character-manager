import { nextEntryAt, type MdListItem } from './mdRegistry';
import type { MdEntry } from './storage';

const DAY = 24 * 60 * 60 * 1000;
const characters = ['ルナ', 'アッシュ', 'ミオ', 'セレス'];

// 各キャラが何日前のリセット枠で入場したか。null は未記録。
const dungeons = [
  { name: '星座の塔', resetCount: 1, daysAgo: [1, 0, null, 2] },
  { name: '地下排水路', resetCount: 1, daysAgo: [0, 2, 1, null] },
  { name: '過去の儀式の間', resetCount: 3, daysAgo: [null, 1, 0, 4] },
  { name: 'サラの記憶', resetCount: 1, daysAgo: [2, null, 1, 0] },
  { name: '最後の部屋', resetCount: 3, daysAgo: [1, 4, null, 2] },
];

export function createSampleMdList(now: number): MdListItem[] {
  return dungeons.map(({ name, resetCount, daysAgo }, column) => {
    const md: MdEntry = { id: `sample-md-${column}`, name, resetCount, recordOn: 'enter' };
    const lastReset = nextEntryAt({ ...md, resetCount: 1 }, now) - DAY;
    const rows = characters.map((name, index) => {
      const character = { id: `sample-character-${index}`, name };
      const days = daysAgo[index];
      if (days === null) return character;
      const at = Math.min(now, lastReset + (column + index + 1) * 30 * 60_000) - days * DAY;
      return {
        ...character,
        record: {
          id: `${md.id}-${character.id}`, characterId: character.id, targetId: md.id,
          targetType: 'md' as const, source: 'auto' as const, at,
        },
        nextAt: nextEntryAt(md, at),
      };
    });
    return { md, rows };
  });
}
