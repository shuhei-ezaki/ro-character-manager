import { describe, expect, it } from 'vitest';
import { groupMds } from './mdGroups';
import { mdTextKey } from './mdTextKey';
import { encodeBits, type MdEntry, type PrintEntry } from '../storage';

const glyphs = ['1010110', '1010101', '1110110', '1010101', '1010110'];
function nameImage(padding: number, background: number, letters = glyphs) {
  const width = letters[0].length + padding * 2, height = letters.length + 2;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const ink = letters[Math.floor(i / width) - 1]?.[i % width - padding] === '1';
    data.set(ink ? [0, 255, 156, 255] : [background, background, background, 255], i * 4);
  }
  return { width, height, data };
}

describe('MD名の初期表示', () => {
  it('背景と余白が違っても文字の形が同じなら同じキーになる', () => {
    const key = mdTextKey(nameImage(2, 20));
    expect(key).toBeTruthy();
    expect(mdTextKey(nameImage(8, 200))).toBe(key);
    expect(mdTextKey(nameImage(8, 200, [...glyphs].reverse().map((row) => [...row].reverse().join(''))))).not.toBe(key);
    expect(mdTextKey(nameImage(1, 50, ['000', '000']))).toBeUndefined();
  });

  it('両方の旧指紋に一致する登録が最後に来ても先頭の2列をまとめる', () => {
    const mds: MdEntry[] = [];
    const prints: PrintEntry[] = [];
    for (const width of [8, 12, 10]) {
      const id = String(width);
      const bits = new Uint8Array(Math.ceil(width / 8));
      bits[0] = 0b110111;
      mds.push({ id, name: '', printId: id, recordOn: 'enter' });
      prints.push({ id, width, height: 1, bits: encodeBits(bits) });
    }
    for (const order of [mds, [...mds].reverse()]) {
      const groups = groupMds(order, prints);
      expect(groups).toHaveLength(1);
      expect(groups[0].ids.size).toBe(3);
    }
    mds[0].name = '通常';
    mds[1].name = '上級';
    expect(groupMds(mds, prints)).toHaveLength(2);
  });
});
