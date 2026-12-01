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
    expect(name!.rect).toEqual({ x: 18, y: 34, width: 45, height: 11 });
  });

  it('同じ画面からは同じ指紋が出る', () => {
    const a = extractCharacterName(frame, anchor)!;
    const b = extractCharacterName(frame, anchor)!;
    expect(fingerprintSimilarity(a, b)).toBe(1);
  });

  it('アンカーが画面外ならnullを返す', () => {
    expect(extractCharacterName(frame, { x: 9, y: 10 })).toBeNull();
  });

  it('ステータスが1行増えて歯車が16px下がっても、同じ名前を同じ範囲から読む', () => {
    const expanded = { ...frame, data: frame.data.slice() };
    // タイトルとレベル欄はそのままに、下の行・ツールバーを1行分ずらす。
    expanded.data.copyWithin(82 * frame.width, 66 * frame.width);
    const original = extractCharacterName(frame, anchor)!;
    const result = extractCharacterName(expanded, { x: anchor.x, y: anchor.y + 16 });
    expect(result?.rect).toEqual(original.rect);
    expect(result?.bits).toEqual(original.bits);
  });

  it('タイトルバーを確認できないときは、残っているステータスの文字を採用しない', () => {
    const covered = { ...frame, data: frame.data.slice() };
    for (let y = 32; y < 47; y++) {
      covered.data.fill(255, y * frame.width + 205, y * frame.width + 220);
    }
    expect(extractCharacterName(covered, { x: anchor.x, y: anchor.y + 16 })).toBeNull();
  });
});
