// 二値化した画面から、指定範囲の文字部分だけを取り出して指紋にする。
//
// 判定(textMatch)と指紋化で同じ二値化結果を使うことで、
// 「見つけた文字」と「指紋にした文字」がずれないようにしている。

import type { BinaryMap } from './binary';
import { packBits } from './hamming';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextFingerprint {
  width: number;
  height: number;
  /** ビットを詰めた指紋。1=文字 */
  bits: Uint8Array;
  /** 余白を切り詰めたあとの範囲(フレーム座標) */
  rect: Rect;
}

export function cropBinary(binary: BinaryMap, rect: Rect): BinaryMap {
  const x0 = Math.max(0, rect.x);
  const y0 = Math.max(0, rect.y);
  const width = Math.max(0, Math.min(rect.x + rect.width, binary.width) - x0);
  const height = Math.max(0, Math.min(rect.y + rect.height, binary.height) - y0);
  const data = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    const src = (y0 + y) * binary.width + x0;
    data.set(binary.data.subarray(src, src + width), y * width);
  }

  return { width, height, data };
}

/**
 * 指定した帯の中で「文字がある列」のまとまりを左から順に返す。
 * 文字と文字の間は空列で区切られるため、これでだいたい1文字ずつの固まりが取れる。
 * 括弧のような小さすぎる字はテンプレート照合が不安定なので、
 * 「最初のまとまりが開き括弧、最後が閉じ括弧」という並びの方を手がかりにする。
 */
export function columnRuns(
  binary: BinaryMap,
  rect: Rect,
  minGap = 1,
): { start: number; end: number }[] {
  const x0 = Math.max(0, rect.x);
  const x1 = Math.min(binary.width, rect.x + rect.width);
  const y0 = Math.max(0, rect.y);
  const y1 = Math.min(binary.height, rect.y + rect.height);

  const runs: { start: number; end: number }[] = [];
  let runStart = -1;
  let gap = 0;

  for (let x = x0; x < x1; x++) {
    let hasText = false;
    for (let y = y0; y < y1; y++) {
      if (binary.data[y * binary.width + x] === 1) {
        hasText = true;
        break;
      }
    }

    if (hasText) {
      if (runStart < 0) runStart = x;
      gap = 0;
    } else if (runStart >= 0) {
      gap++;
      if (gap >= minGap) {
        runs.push({ start: runStart, end: x - gap });
        runStart = -1;
        gap = 0;
      }
    }
  }

  if (runStart >= 0) runs.push({ start: runStart, end: x1 - 1 });
  return runs;
}

/** 指定した帯に文字があるか。 */
export function hasTextIn(binary: BinaryMap, rect: Rect): boolean {
  return columnRuns(binary, rect).length > 0;
}

/** 文字が無い行・列を上下左右から切り詰める。 */
export function trimBinary(binary: BinaryMap): { map: BinaryMap; offsetX: number; offsetY: number } {
  let minX = binary.width;
  let minY = binary.height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < binary.height; y++) {
    for (let x = 0; x < binary.width; x++) {
      if (binary.data[y * binary.width + x] === 0) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  if (maxX < 0) {
    return { map: { width: 0, height: 0, data: new Uint8Array(0) }, offsetX: 0, offsetY: 0 };
  }

  const width = maxX - minX + 1;
  const height = maxY - minY + 1;
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      data[y * width + x] = binary.data[(minY + y) * binary.width + (minX + x)];
    }
  }

  return { map: { width, height, data }, offsetX: minX, offsetY: minY };
}

/**
 * 指定範囲の文字部分をビット列(指紋)にする。
 *
 * trim=true は余白を切り詰める(範囲に余白が含まれる場合向け)。
 * ただし切り詰め位置は二値化のわずかな揺れで前後するため、
 * 範囲そのものが確定している場合(前後の固定文言で挟んだMD名など)は
 * trim=false にして、同じ表示なら必ず同じ大きさの指紋が出るようにする。
 */
export function fingerprintRegion(binary: BinaryMap, rect: Rect, trim = true): TextFingerprint | null {
  const cropped = cropBinary(binary, rect);
  if (cropped.width === 0 || cropped.height === 0) return null;

  if (!trim) {
    return {
      width: cropped.width,
      height: cropped.height,
      bits: packBits(Array.from(cropped.data, (v) => v === 1)),
      rect: { x: Math.max(0, rect.x), y: Math.max(0, rect.y), width: cropped.width, height: cropped.height },
    };
  }

  const { map, offsetX, offsetY } = trimBinary(cropped);
  if (map.width === 0 || map.height === 0) return null;

  return {
    width: map.width,
    height: map.height,
    bits: packBits(Array.from(map.data, (v) => v === 1)),
    rect: {
      x: Math.max(0, rect.x) + offsetX,
      y: Math.max(0, rect.y) + offsetY,
      width: map.width,
      height: map.height,
    },
  };
}
