import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractCharacterName } from './charName';
import { fingerprintSimilarity } from './fingerprintMatch';
import type { GrayFrame } from './frameDiff';

describe('extractCharacterName', () => {
  // 基本情報ウィンドウ周辺(全体画像の 0,0 を原点とする 260x240)。
  // 歯車アイコンのアンカーはこの中の (9,191)。
  const frame: GrayFrame = {
    width: 260,
    height: 240,
    data: new Uint8Array(readFileSync(resolve(process.cwd(), 'src/lib/__fixtures__/info-window-260x240.gray'))),
  };
  const anchor = { x: 9, y: 191 };

  it('名前欄から文字を取り出せる', () => {
    const name = extractCharacterName(frame, anchor);
    expect(name).not.toBeNull();
    // 「ぶらにゃ.」が収まる程度の大きさ
    expect(name!.width).toBeGreaterThan(20);
    expect(name!.width).toBeLessThan(120);
    expect(name!.height).toBeGreaterThan(5);
    expect(name!.height).toBeLessThan(14);
  });

  it('同じ画面からは同じ指紋が出る', () => {
    const a = extractCharacterName(frame, anchor)!;
    const b = extractCharacterName(frame, anchor)!;
    expect(fingerprintSimilarity(a, b)).toBe(1);
  });

  it('アンカーが画面外ならnullを返す', () => {
    expect(extractCharacterName(frame, { x: 9, y: 10 })).toBeNull();
  });
});
