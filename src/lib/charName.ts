// 基本情報ウィンドウからいまのキャラ名を取り出す。
//
// ステータスの行数によって歯車から名前欄までの距離が変わる。
// 歯車の上にある基本情報タイトルバーを見つけ、両端のボタンの間を読む。
// チャット欄と違って背景は明るく文字は黒いので、暗い側を文字とみなす。

import { infoTitleLeft, infoTitleRight } from '../anchors/infoTitle';
import { scaleTemplate, scoreAt } from './anchorMatch';
import { adaptiveBinarize } from './binary';
import type { GrayFrame } from './frameDiff';
import { fingerprintRegion, type Rect, type TextFingerprint } from './textMask';

interface GearPosition { x: number; y: number; scale?: number }

function findTitleText(frame: GrayFrame, gear: GearPosition): Rect | null {
  const scale = gear.scale ?? 1;
  const px = (value: number) => Math.round(value * scale);
  const left = scaleTemplate(infoTitleLeft, scale);
  const right = scaleTemplate(infoTitleRight, scale);
  // 等倍のタイトルバーではボタンの左端どうしが203px離れている。
  const spacing = px(203);
  const xMin = Math.max(0, gear.x - px(20));
  const xMax = Math.min(gear.x + px(10), frame.width - spacing - right.width);
  const yMin = Math.max(0, gear.y - px(250));
  const yMax = Math.min(gear.y - px(60), frame.height - px(12));
  let bestScore = 0;
  let rect: Rect | null = null;
  for (let y = yMin; y <= yMax; y++) {
    for (let x = xMin; x <= xMax; x++) {
      const leftScore = scoreAt(frame, x, y, left);
      if (leftScore < 0.94) continue;
      const score = Math.min(leftScore, scoreAt(frame, x + spacing, y, right));
      if (score < 0.94 || score <= bestScore) continue;
      bestScore = score;
      rect = { x: x + px(12), y, width: spacing - px(13), height: px(12) };
    }
  }
  return rect;
}

export const CHAR_NAME_BINARIZE = {
  polarity: 'darker' as const,
  radius: 8,
  margin: 45,
};

export function extractCharacterName(
  frame: GrayFrame,
  anchor: GearPosition,
): TextFingerprint | null {
  const rect = findTitleText(frame, anchor);
  if (!rect) return null;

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

  const name = fingerprintRegion(binary, { x: 0, y: 0, width: rect.width, height: rect.height });
  if (!name) return null;
  name.rect.x += rect.x;
  name.rect.y += rect.y;
  return name;
}
