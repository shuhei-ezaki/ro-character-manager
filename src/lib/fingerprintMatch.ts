// 指紋どうしの照合。
//
// 同じキャラ名でも、基本情報ウィンドウ(黒文字)とチャット欄(明るい文字)では
// 文字の縁の出方がわずかに変わり、切り出し位置も1pxずれることがある。
// そのため、ぴったり同じビット列であることを求めず、
// 少しずらしながら重なり具合(IoU)が一番良い組み合わせで比べる。

import type { TextFingerprint } from './textMask';

export function unpackBits(bits: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) {
    out[i] = (bits[i >> 3] >> (i & 7)) & 1;
  }
  return out;
}

function iouWithShift(
  a: Uint8Array,
  aw: number,
  ah: number,
  b: Uint8Array,
  bw: number,
  bh: number,
  dx: number,
  dy: number,
): number {
  let intersection = 0;
  let union = 0;

  const minX = Math.min(0, dx);
  const maxX = Math.max(aw, bw + dx);
  const minY = Math.min(0, dy);
  const maxY = Math.max(ah, bh + dy);

  for (let y = minY; y < maxY; y++) {
    for (let x = minX; x < maxX; x++) {
      const inA = x >= 0 && x < aw && y >= 0 && y < ah ? a[y * aw + x] : 0;
      const bx = x - dx;
      const by = y - dy;
      const inB = bx >= 0 && bx < bw && by >= 0 && by < bh ? b[by * bw + bx] : 0;
      if (inA || inB) {
        union++;
        if (inA && inB) intersection++;
      }
    }
  }

  return union === 0 ? 0 : intersection / union;
}

/**
 * 2つの指紋の似ている度合い(0〜1)。1なら完全に同じ形。
 * 大きさが大きく違う場合は比べるまでもなく0とする。
 */
export function fingerprintSimilarity(a: TextFingerprint, b: TextFingerprint, maxShift = 1): number {
  if (Math.abs(a.width - b.width) > 3 || Math.abs(a.height - b.height) > 3) return 0;

  const bitsA = unpackBits(a.bits, a.width, a.height);
  const bitsB = unpackBits(b.bits, b.width, b.height);

  let best = 0;
  for (let dy = -maxShift; dy <= maxShift; dy++) {
    for (let dx = -maxShift; dx <= maxShift; dx++) {
      const score = iouWithShift(bitsA, a.width, a.height, bitsB, b.width, b.height, dx, dy);
      if (score > best) best = score;
    }
  }
  return best;
}
