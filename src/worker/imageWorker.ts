/// <reference lib="webworker" />
// 重い画像処理をまとめて担当する。メインスレッドには判定結果だけを返す。
//
// 1回のチェックの流れ:
//   1. 画面が変わったか (1/8縮小のグレースケール差分)
//   2. 変わっていれば、アンカーの位置を確認する
//      - 既知の位置があれば、そこだけ照合して済ませる(数十画素の比較)
//      - ずれていた・未知なら全体を探し直す

import { anchorTemplates } from '../anchors';
import { mdEnterPrefix, mdEnterSuffix } from '../anchors/chat';
import {
  downscaleFrame,
  findAnchor,
  scaleTemplate,
  scoreAt,
  type AnchorTemplate,
} from '../lib/anchorMatch';
import { adaptiveBinarize, CHAT_TEXT_BINARIZE } from '../lib/binary';
import { extractCharacterName } from '../lib/charName';
import { entryTextMask, mdTextKey } from '../lib/mdTextKey';
import { mapScene } from '../lib/mapScene';
import { fingerprintRegion } from '../lib/textMask';
import { fingerprintSimilarity } from '../lib/fingerprintMatch';
import { diffRatio, toGrayscale, type GrayFrame } from '../lib/frameDiff';
import { findMdNames, type MdNameCandidate } from '../lib/mdName';
import type { FoundAnchor, MdNameResultMessage, MdNameSighting, WorkerInMessage, WorkerOutMessage } from './protocol';

const DIFF_DOWNSCALE = 8;
const CHANGE_THRESHOLD = 0.02; // 要実機調整
const ANCHOR_THRESHOLD = 0.95;
const ANCHOR_SCALES = [1, 1.25, 1.5];
/**
 * 入場メッセージの括弧内の名前を「自キャラ」とみなす一致度。
 * 名前欄(黒文字)とチャット欄(明るい文字)では縁の出方が変わるため、
 * 完全一致は求めず、形の重なり具合で判断する。実機で要調整。
 */
const SELF_MATCH_THRESHOLD = 0.7;

interface CachedAnchor {
  x: number;
  y: number;
  scale: number;
}

let canvas: OffscreenCanvas | null = null;
let ctx: OffscreenCanvasRenderingContext2D | null = null;
let lastSmall: GrayFrame | null = null;
let lastFull: GrayFrame | null = null;
let lastDetection: MdNameResultMessage | null = null;
const cache = new Map<string, CachedAnchor>();

self.onmessage = (ev: MessageEvent<WorkerInMessage>) => {
  const msg = ev.data;
  if (msg.type === 'init') {
    cache.clear();
    for (const a of msg.anchors) {
      cache.set(a.id, { x: a.x, y: a.y, scale: a.scale });
    }
    return;
  }
  if (msg.type === 'frame') {
    handleFrame(msg.bitmap, msg.at);
  }
};

function post(message: WorkerOutMessage): void {
  self.postMessage(message);
}

function handleFrame(bitmap: ImageBitmap, at: number): void {
  const width = bitmap.width;
  const height = bitmap.height;

  if (!canvas || canvas.width !== width || canvas.height !== height) {
    canvas = new OffscreenCanvas(width, height);
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  }

  ctx!.drawImage(bitmap, 0, 0);
  bitmap.close();

  const imageData = ctx!.getImageData(0, 0, width, height);
  const full = toGrayscale({ width, height, data: imageData.data });

  checkChanged(full, at);
  // 名前やチャット1行だけの変化も判定対象。完全に同じ画面は前回の検出結果で2回目の確認を行う。
  if (lastFull?.width === width && lastFull.height === height &&
      full.data.every((value, i) => value === lastFull!.data[i])) {
    if (lastDetection) post({ ...lastDetection, at });
    return;
  }
  lastFull = full;
  const anchors = detectAnchors(full, at);
  lastDetection = detectMdNames(full, imageData, at, anchors);
  post(lastDetection);
}

function detectMdNames(full: GrayFrame, imageData: ImageData, at: number, anchors: FoundAnchor[]): MdNameResultMessage {
  const binary = adaptiveBinarize(
    full,
    CHAT_TEXT_BINARIZE.polarity,
    CHAT_TEXT_BINARIZE.radius,
    CHAT_TEXT_BINARIZE.margin,
  );

  // いまのキャラ名(基本情報ウィンドウ)。アンカーが見つかっていないと読めない
  const gear = anchors.find((a) => a.id === 'toolbar-gear');
  const currentName = gear ? extractCharacterName(full, gear) : null;

  const ink = entryTextMask(imageData);
  const colorLines = findMdNames(ink, mdEnterPrefix, mdEnterSuffix, { wrapped: true });
  const otherLines = findMdNames(binary, mdEnterPrefix, mdEnterSuffix).filter((line) =>
    !colorLines.some((c) => Math.abs(line.rect.x - c.rect.x) <= 2 && Math.abs(line.rect.y - c.rect.y) <= 2));
  const lines = [...colorLines, ...otherLines];
  const sightings: MdNameSighting[] = lines.map((c) => {
    const thumbnail = cropMdName(imageData, c);
    // MDの保存形式は従来と揃え、入場者名の照合には背景を除いた文字を使う。
    const fingerprint = c.parts ? c.fingerprint : fingerprintRegion(binary, c.rect, false) ?? c.fingerprint;
    const similarity =
      currentName && c.actor ? fingerprintSimilarity(currentName, c.actor.fingerprint) : null;

    return {
      isSelf: similarity !== null && similarity >= SELF_MATCH_THRESHOLD,
      selfScore: similarity,
      width: fingerprint.width,
      height: fingerprint.height,
      bits: fingerprint.bits,
      x: c.rect.x,
      y: c.rect.y,
      score: c.score,
      textKey: mdTextKey(thumbnail),
      thumbnail,
    };
  });

  const rect = currentName?.rect;
  const currentCharacter = rect ? cropRgba(imageData, rect.x, rect.y, rect.width, rect.height) : null;

  return { type: 'md-name-result', at, sightings, currentCharacter, characterPrint: currentName,
    scene: currentName ? mapScene(imageData) : undefined };
}

function cropMdName(source: ImageData, candidate: MdNameCandidate): MdNameSighting['thumbnail'] {
  const { rect, parts, fingerprint } = candidate;
  if (!parts) return cropRgba(source, rect.x, rect.y, rect.width, rect.height);
  const { width, height } = fingerprint;
  const data = new Uint8ClampedArray(width * height * 4);
  let offset = 0;
  for (const part of parts) {
    for (let y = 0; y < height; y++) {
      const start = ((part.y + y) * source.width + part.x) * 4;
      data.set(source.data.subarray(start, start + part.width * 4), (y * width + offset) * 4);
    }
    offset += part.width + 1;
  }
  return { width, height, data };
}

/** 一覧に表示するための切り抜き(元の色のまま)。 */
function cropRgba(
  source: ImageData,
  x: number,
  y: number,
  width: number,
  height: number,
): { width: number; height: number; data: Uint8ClampedArray } {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row++) {
    const src = ((y + row) * source.width + x) * 4;
    data.set(source.data.subarray(src, src + width * 4), row * width * 4);
  }
  return { width, height, data };
}

function checkChanged(full: GrayFrame, at: number): boolean {
  const small = downscaleFrame(full, DIFF_DOWNSCALE);

  let changed = true;
  let ratio = 1;
  if (lastSmall) {
    ratio = diffRatio(lastSmall, small);
    changed = ratio > CHANGE_THRESHOLD;
  }
  lastSmall = small;

  post({ type: 'diff-result', at, changed, ratio });
  return changed;
}

function detectAnchors(full: GrayFrame, at: number): FoundAnchor[] {
  const found: FoundAnchor[] = [];
  const missing: string[] = [];
  let searched = false;

  for (const template of anchorTemplates) {
    const cached = cache.get(template.id);

    if (cached) {
      const scaled = scaleTemplate(template, cached.scale);
      const score = scoreAt(full, cached.x, cached.y, scaled);
      if (score >= ANCHOR_THRESHOLD) {
        found.push(toFoundAnchor(template, scaled, cached.x, cached.y, cached.scale, score));
        continue;
      }
      // ずれていたので探し直す
      cache.delete(template.id);
    }

    searched = true;
    const match = findAnchor(full, template, { threshold: ANCHOR_THRESHOLD, scales: ANCHOR_SCALES });
    if (match) {
      cache.set(template.id, { x: match.x, y: match.y, scale: match.scale });
      const scaled = scaleTemplate(template, match.scale);
      found.push(toFoundAnchor(template, scaled, match.x, match.y, match.scale, match.score));
    } else {
      missing.push(template.label);
    }
  }

  post({ type: 'anchor-result', at, found, missing, searched });
  return found;
}

function toFoundAnchor(
  template: AnchorTemplate,
  scaled: AnchorTemplate,
  x: number,
  y: number,
  scale: number,
  score: number,
): FoundAnchor {
  return {
    id: template.id,
    label: template.label,
    x,
    y,
    width: scaled.width,
    height: scaled.height,
    scale,
    score,
  };
}
