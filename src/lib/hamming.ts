// キャラ/職業/MD名の「指紋」(ビット列)どうしを比較するためのハミング距離計算。
// 指紋はビットをバイトにパックした Uint8Array として持つ想定。

export function hammingDistance(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length) {
    return Math.max(a.length, b.length) * 8;
  }
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    let x = a[i] ^ b[i];
    while (x) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
}

/** 差分ビットの比率(0〜1)。仕様書の「違いが3%未満なら同一」判定に使う。 */
export function hammingRatio(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length || a.length === 0) {
    return 1;
  }
  return hammingDistance(a, b) / (a.length * 8);
}

/** bool配列をビットパックした Uint8Array に変換する(指紋生成用)。 */
export function packBits(bits: ArrayLike<boolean>): Uint8Array {
  const out = new Uint8Array(Math.ceil(bits.length / 8));
  for (let i = 0; i < bits.length; i++) {
    if (bits[i]) {
      out[i >> 3] |= 1 << (i & 7);
    }
  }
  return out;
}
