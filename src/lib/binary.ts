// 文字を背景から分離するための二値化。
//
// 画面全体で1つのしきい値を使うと、チャット欄の暗い背景とゲーム画面の明るい部分が
// 混ざって破綻するため、画素ごとに「その周辺の明るさ」を基準にする(適応的二値化)。
// 周辺の平均は積分画像で求めるので、窓の大きさに関係なく一定の計算量で済む。

import type { GrayFrame } from './frameDiff';

/**
 * チャット欄の文字を取り出す時の条件。
 *
 * テンプレートの生成時と実行時で同じ条件を使わないと照合できないため、ここに集約する。
 * 実機のチャット欄で調整した結果、margin を大きめに取った方が
 * 背景(奥の3Dワールド)の違いによる輪郭の揺れを拾わず、同じ文言から同じ指紋が安定して出る。
 * (margin=25 では同じMD名でもビットの差が最大6.7%出たが、45では2.2%に収まる)
 */
export const CHAT_TEXT_BINARIZE = {
  polarity: 'brighter' as const,
  radius: 8,
  margin: 45,
};

/** 1=文字, 0=背景 */
export interface BinaryMap {
  width: number;
  height: number;
  data: Uint8Array;
}

/** 文字が背景より暗いか明るいか。名前欄は黒文字(darker)、チャット欄は明るい文字(brighter)。 */
export type TextPolarity = 'darker' | 'brighter';

export interface IntegralImage {
  width: number;
  height: number;
  /** (width+1) * (height+1) の累積和 */
  data: Float64Array;
}

export function buildIntegralImage(width: number, height: number, values: ArrayLike<number>): IntegralImage {
  const stride = width + 1;
  const data = new Float64Array(stride * (height + 1));

  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    for (let x = 0; x < width; x++) {
      rowSum += values[y * width + x];
      data[(y + 1) * stride + (x + 1)] = data[y * stride + (x + 1)] + rowSum;
    }
  }

  return { width, height, data };
}

/** [x0, x1) × [y0, y1) の合計。範囲は画像内に収めてから呼ぶこと。 */
export function boxSum(integral: IntegralImage, x0: number, y0: number, x1: number, y1: number): number {
  const stride = integral.width + 1;
  return (
    integral.data[y1 * stride + x1] -
    integral.data[y0 * stride + x1] -
    integral.data[y1 * stride + x0] +
    integral.data[y0 * stride + x0]
  );
}

/**
 * 周辺(半径 radius の窓)の平均から margin 以上離れた画素を文字とみなす。
 * 背景の色や明るさを決め打ちしないので、スキンの違いや半透明の背景に影響されない。
 */
export function adaptiveBinarize(
  frame: GrayFrame,
  polarity: TextPolarity,
  radius = 8,
  margin = 25,
): BinaryMap {
  const { width, height, data } = frame;
  const integral = buildIntegralImage(width, height, data);
  const out = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height, y + radius + 1);

    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width, x + radius + 1);

      const mean = boxSum(integral, x0, y0, x1, y1) / ((x1 - x0) * (y1 - y0));
      const value = data[y * width + x];
      const isText = polarity === 'darker' ? value < mean - margin : value > mean + margin;
      out[y * width + x] = isText ? 1 : 0;
    }
  }

  return { width, height, data: out };
}
