import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mdEnterPrefix, mdEnterSuffix } from '../anchors/chat';
import { adaptiveBinarize, CHAT_TEXT_BINARIZE } from './binary';
import { hammingRatio } from './hamming';
import { recognizeMdName, sameMdPrint } from './mdGroups';
import { findMdNames } from './mdName';
import { extractCharacterName } from './charName';
import { fingerprintSimilarity, unpackBits } from './fingerprintMatch';
import { mdNameTemplates } from '../anchors/mdNames';
import { decodeBits } from '../storage';
import type { GrayFrame } from './frameDiff';

describe('findMdNames', () => {
  // 実機のチャット欄(全体画像の 600,780 を原点とする 500x280)
  const frame: GrayFrame = {
    width: 500,
    height: 280,
    data: new Uint8Array(readFileSync(resolve(process.cwd(), 'src/lib/__fixtures__/chat-region-500x280.gray'))),
  };
  const binary = adaptiveBinarize(
    frame,
    CHAT_TEXT_BINARIZE.polarity,
    CHAT_TEXT_BINARIZE.radius,
    CHAT_TEXT_BINARIZE.margin,
  );
  const candidates = findMdNames(binary, mdEnterPrefix, mdEnterSuffix);

  it('入場メッセージの行を複数見つける', () => {
    expect(candidates.length).toBeGreaterThanOrEqual(8);
  });

  it('MD名の範囲が妥当な大きさになる', () => {
    for (const candidate of candidates) {
      expect(candidate.rect.width).toBeGreaterThan(50);
      expect(candidate.rect.width).toBeLessThan(400);
      expect(candidate.fingerprint.height).toBeGreaterThan(5);
    }
  });

  it('同じMD名の行どうしは同じ指紋になる', () => {
    // フィクスチャの行はほとんどが「生体工学研究所の記録(4thモード)」
    const reference = candidates[0].fingerprint;
    const sameSize = candidates.filter(
      (c) => c.fingerprint.width === reference.width && c.fingerprint.height === reference.height,
    );
    expect(sameSize.length).toBeGreaterThanOrEqual(8);

    for (const candidate of sameSize) {
      expect(hammingRatio(candidate.fingerprint.bits, reference.bits)).toBeLessThan(0.03);
      for (const other of sameSize) {
        expect(sameMdPrint(candidate.fingerprint, other.fingerprint)).toBe(true);
      }
    }
  });

  it('別のMD名は別の指紋になる', () => {
    // フィクスチャには「(4thモード)」と「(会話モード)」の行が含まれる
    const sizes = new Set(candidates.map((c) => `${c.fingerprint.width}x${c.fingerprint.height}`));
    expect(sizes.size).toBeGreaterThanOrEqual(2);
    const reference = candidates[0].fingerprint;
    for (const candidate of candidates.filter((c) => c.rect.width !== reference.width)) {
      expect(sameMdPrint(reference, candidate.fingerprint)).toBe(false);
    }
  });

  it('旧形式の実画面の指紋からもモードを含むテキスト名を読み取る', () => {
    for (const { fingerprint } of candidates) {
      const expected = new Map([[179, '生体工学研究所の記録（4thモード）'], [187, '生体工学研究所の記録（会話モード）']]);
      expect(expected.has(fingerprint.width)).toBe(true);
      expect(recognizeMdName(fingerprint)).toBe(expected.get(fingerprint.width));
      expect(recognizeMdName({ ...fingerprint, bits: new Uint8Array(fingerprint.bits.length) })).toBeUndefined();
    }
  });

  it('MD名や入場文が折り返しても、自キャラ名を括弧内から最後の記号まで読む', () => {
    const current = extractCharacterName({
      width: 260, height: 240,
      data: new Uint8Array(readFileSync(resolve(process.cwd(), 'src/lib/__fixtures__/info-window-260x240.gray'))),
    }, { x: 9, y: 191 })!;
    const [template] = mdNameTemplates;
    const [size, packed] = template.textKey.split(':');
    const [w, h] = size.split('x').map(Number);
    const letters = unpackBits(decodeBits(packed), w, h);
    const row = new Uint8Array(520 * 14);
    function stamp(x: number, y: number, width: number, data: Uint8Array) {
      for (let i = 0; i < data.length; i++) row[(y + Math.floor(i / width)) * 520 + x + i % width] = data[i];
    }
    stamp(0, 0, mdEnterPrefix.width, mdEnterPrefix.bits);
    stamp(114, 2, w, letters);
    const suffixX = 114 + 179;
    stamp(suffixX, 0, mdEnterSuffix.width, mdEnterSuffix.bits);
    stamp(392, 2, 2, new Uint8Array(18).fill(1));
    const paren = [2, 1, 1, 0, 0, 0, 0, 0, 1, 1, 2];
    for (const [y, x] of paren.entries()) {
      row[(2 + y) * 520 + 400 + x] = 1;
      row[(2 + y) * 520 + 405 + current.width + 2 - x] = 1;
    }
    stamp(404, 2, current.width, unpackBits(current.bits, current.width, current.height));
    // 名前内・後置文内・入場者名の直前の空列で改行した同じログを再生する。
    for (const near of [190, 335, 398]) {
      let split = near;
      while (Array.from({ length: 14 }, (_, y) => row[y * 520 + split]).some(Boolean)) split++;
      const screen = { width: 540, height: 42, data: new Uint8Array(540 * 42) };
      for (let y = 0; y < 14; y++) {
        screen.data.set(row.subarray(y * 520, y * 520 + split), y * 540);
        screen.data.set(row.subarray(y * 520 + split + 1, (y + 1) * 520), (y + 14) * 540 + 4);
      }
      const [line] = findMdNames(screen, mdEnterPrefix, mdEnterSuffix, { wrapped: true });
      expect(line?.actor, `折り返し位置 ${split}`).toBeTruthy();
      expect(fingerprintSimilarity(current, line.actor!.fingerprint)).toBe(1);
      expect(recognizeMdName(line.fingerprint)).toBe(template.name);
    }
  });

  it('長い名前の末尾だけ別の字に変わる場合は、全体の類似度が高くてもまとめない', () => {
    const width = 160;
    const a = new Uint8Array(160).fill(0x55);
    const b = a.slice();
    for (let y = 0; y < 8; y++) b[y * (width / 8) + width / 8 - 1] = 0x33;
    expect(sameMdPrint({ width, height: 8, bits: a }, { width, height: 8, bits: b })).toBe(false);
  });
});
