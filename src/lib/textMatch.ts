// 二値化した画面から、固定文言のテンプレートを探す。
//
// 文字は細く、背景(チャット欄は半透明で奥の3Dワールドが透ける)も毎回変わるため、
// 輝度そのものではなく「文字と判定された画素の形がどれだけ重なるか」で照合する。
// 重なり具合は IoU (共通部分 ÷ 和集合) で測る。何も文字が無い場所は0になるので、
// 「背景が一致しただけで高得点」にならない。

import { boxSum, buildIntegralImage, type BinaryMap, type IntegralImage } from './binary';

export interface TextTemplate {
  id: string;
  label: string;
  width: number;
  height: number;
  /** 1=文字, 0=背景 (width*height) */
  bits: Uint8Array;
}

export interface TextMatch {
  x: number;
  y: number;
  /** 0〜1。1なら文字の形が完全に一致 */
  score: number;
}

export interface FindTextOptions {
  /** 発見とみなす重なり具合 */
  threshold?: number;
  /** 近すぎる検出をまとめる距離 */
  minSeparation?: number;
  /** 探す範囲(省略時は画面全体) */
  region?: { x: number; y: number; width: number; height: number };
}

export function countTextPixels(template: TextTemplate): number {
  let count = 0;
  for (let i = 0; i < template.bits.length; i++) count += template.bits[i];
  return count;
}

/** テンプレートを (x,y) に置いた時の重なり具合(IoU)。 */
export function textScoreAt(binary: BinaryMap, x: number, y: number, template: TextTemplate): number {
  if (x < 0 || y < 0 || x + template.width > binary.width || y + template.height > binary.height) {
    return 0;
  }

  let intersection = 0;
  let union = 0;
  for (let ty = 0; ty < template.height; ty++) {
    const frameRow = (y + ty) * binary.width + x;
    const tplRow = ty * template.width;
    for (let tx = 0; tx < template.width; tx++) {
      const a = template.bits[tplRow + tx];
      const b = binary.data[frameRow + tx];
      if (a === 1 || b === 1) {
        union++;
        if (a === 1 && b === 1) intersection++;
      }
    }
  }

  return union === 0 ? 0 : intersection / union;
}

/**
 * しきい値を超える位置をすべて返す。
 * 全位置でIoUを計算すると重いので、まず「その範囲にある文字画素の数」が
 * テンプレートとかけ離れている位置を積分画像で弾いてから計算する。
 */
export function findTextMatches(
  binary: BinaryMap,
  template: TextTemplate,
  options: FindTextOptions = {},
): TextMatch[] {
  const threshold = options.threshold ?? 0.6;
  const minSeparation = options.minSeparation ?? Math.max(2, Math.floor(template.height / 2));

  const expected = countTextPixels(template);
  if (expected === 0) return [];

  const integral: IntegralImage = buildIntegralImage(binary.width, binary.height, binary.data);

  const region = options.region ?? { x: 0, y: 0, width: binary.width, height: binary.height };
  const startX = Math.max(0, region.x);
  const startY = Math.max(0, region.y);
  const endX = Math.min(binary.width, region.x + region.width) - template.width;
  const endY = Math.min(binary.height, region.y + region.height) - template.height;

  // IoUがしきい値を超えるには、共通部分が expected*threshold 以上必要。
  // その範囲の文字画素がそれより少ない位置は計算するまでもなく除外できる。
  const minCount = expected * threshold;
  const maxCount = expected / threshold;

  const hits: TextMatch[] = [];
  for (let y = startY; y <= endY; y++) {
    for (let x = startX; x <= endX; x++) {
      const count = boxSum(integral, x, y, x + template.width, y + template.height);
      if (count < minCount || count > maxCount) continue;

      const score = textScoreAt(binary, x, y, template);
      if (score >= threshold) hits.push({ x, y, score });
    }
  }

  hits.sort((a, b) => b.score - a.score);

  const kept: TextMatch[] = [];
  for (const hit of hits) {
    const duplicate = kept.some(
      (k) => Math.abs(k.x - hit.x) < minSeparation && Math.abs(k.y - hit.y) < minSeparation,
    );
    if (!duplicate) kept.push(hit);
  }

  return kept;
}
