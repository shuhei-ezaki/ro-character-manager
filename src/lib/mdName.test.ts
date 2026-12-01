import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mdEnterPrefix, mdEnterSuffix } from '../anchors/chat';
import { adaptiveBinarize, CHAT_TEXT_BINARIZE } from './binary';
import { hammingRatio } from './hamming';
import { findMdNames } from './mdName';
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
    }
  });

  it('別のMD名は別の指紋になる', () => {
    // フィクスチャには「(4thモード)」と「(会話モード)」の行が含まれる
    const sizes = new Set(candidates.map((c) => `${c.fingerprint.width}x${c.fingerprint.height}`));
    expect(sizes.size).toBeGreaterThanOrEqual(2);
  });
});
