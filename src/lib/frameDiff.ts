// 「画面が変わったか」の判定に使う、縮小グレースケール画像どうしの差分ロジック。
// drawImage等のCanvas操作とは分離し、純粋な配列演算だけにしてテスト可能にしている。

export interface RGBAFrame {
  width: number;
  height: number;
  /** RGBAバイト列。長さは width*height*4 */
  data: ArrayLike<number>;
}

export interface GrayFrame {
  width: number;
  height: number;
  /** 長さ width*height の輝度値(0-255) */
  data: Uint8Array;
}

export function toGrayscale(frame: RGBAFrame): GrayFrame {
  const { width, height, data } = frame;
  const out = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    out[i] = (r * 299 + g * 587 + b * 114) / 1000;
  }
  return { width, height, data: out };
}

/**
 * 2枚のグレースケール画像の差分を 0〜1 の比率で返す。
 * サイズが違う場合は比較不能とみなし 1(=全く違う)を返す。
 */
export function diffRatio(a: GrayFrame, b: GrayFrame): number {
  if (a.width !== b.width || a.height !== b.height || a.data.length === 0) {
    return 1;
  }
  let total = 0;
  for (let i = 0; i < a.data.length; i++) {
    total += Math.abs(a.data[i] - b.data[i]);
  }
  return total / (a.data.length * 255);
}
