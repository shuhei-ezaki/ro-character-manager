// 基本情報ウィンドウからいまのキャラ名を取り出す。
//
// 名前欄はアンカー(ツールバーの歯車アイコン)から一定の位置にあるので、
// アンカーが見つかればそこからの相対位置で切り出せる。
// チャット欄と違って背景は明るく文字は黒いので、暗い側を文字とみなす。

import { adaptiveBinarize } from './binary';
import type { GrayFrame } from './frameDiff';
import { fingerprintRegion, type TextFingerprint } from './textMask';

/**
 * 歯車アイコンのアンカー位置から見た、名前欄の位置と大きさ。
 * 実機のスクリーンショットで計測(アンカー(16,191) に対し 名前は x18..62 / y34..44)。
 */
export const CHAR_NAME_REGION = {
  offsetX: 7,
  offsetY: -157,
  width: 180,
  height: 12,
};

export const CHAR_NAME_BINARIZE = {
  polarity: 'darker' as const,
  radius: 8,
  margin: 45,
};

export function extractCharacterName(
  frame: GrayFrame,
  anchor: { x: number; y: number },
): TextFingerprint | null {
  const rect = {
    x: anchor.x + CHAR_NAME_REGION.offsetX,
    y: anchor.y + CHAR_NAME_REGION.offsetY,
    width: CHAR_NAME_REGION.width,
    height: CHAR_NAME_REGION.height,
  };
  if (rect.x < 0 || rect.y < 0 || rect.x + rect.width > frame.width || rect.y + rect.height > frame.height) {
    return null;
  }

  // 名前欄だけを二値化する。範囲が狭いので背景の明るさも素直に推定できる
  const region: GrayFrame = {
    width: rect.width,
    height: rect.height,
    data: new Uint8Array(rect.width * rect.height),
  };
  for (let y = 0; y < rect.height; y++) {
    const src = (rect.y + y) * frame.width + rect.x;
    region.data.set(frame.data.subarray(src, src + rect.width), y * rect.width);
  }

  const binary = adaptiveBinarize(
    region,
    CHAR_NAME_BINARIZE.polarity,
    CHAR_NAME_BINARIZE.radius,
    CHAR_NAME_BINARIZE.margin,
  );

  return fingerprintRegion(binary, { x: 0, y: 0, width: rect.width, height: rect.height });
}
