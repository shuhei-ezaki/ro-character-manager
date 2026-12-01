// アンカー(ROのUIに必ず同じ形で出る小さな部品)を画面から探す処理。
// 仕様書「読み取り位置の自動検出」の2段階探索:
//   1. 粗探し: 画面とアンカーを縮小し、一致率が高い候補位置を拾う
//   2. 精密照合: 候補の周辺だけ等倍で照合し、しきい値を超えたら発見とする
// アンカーはマスク付きで、背景が透ける画素は照合から外す。

import type { GrayFrame } from './frameDiff';

export interface AnchorTemplate {
  id: string;
  label: string;
  width: number;
  height: number;
  /** 輝度値 (width*height) */
  gray: Uint8Array;
  /** 1=照合対象, 0=除外(背景が透ける部分) (width*height) */
  mask: Uint8Array;
}

export interface AnchorCandidate {
  x: number;
  y: number;
  score: number;
}

export interface AnchorMatch extends AnchorCandidate {
  scale: number;
}

export interface FindAnchorOptions {
  /** 粗探しで何分の1に縮小するか */
  coarseFactor?: number;
  /** 試す倍率。表示スケールが違う環境向け */
  scales?: number[];
  /** 発見とみなす一致率 */
  threshold?: number;
  /** 粗探しから精密照合に送る候補数 */
  candidates?: number;
}

/**
 * テンプレートを (x,y) に置いた時の一致率(0〜1)。
 * マスクが1の画素だけを見るので、背景が変わっても影響を受けない。
 */
export function scoreAt(frame: GrayFrame, x: number, y: number, template: AnchorTemplate): number {
  if (x < 0 || y < 0 || x + template.width > frame.width || y + template.height > frame.height) {
    return 0;
  }

  let diff = 0;
  let count = 0;
  for (let ty = 0; ty < template.height; ty++) {
    const frameRow = (y + ty) * frame.width + x;
    const tplRow = ty * template.width;
    for (let tx = 0; tx < template.width; tx++) {
      if (template.mask[tplRow + tx] === 0) continue;
      diff += Math.abs(frame.data[frameRow + tx] - template.gray[tplRow + tx]);
      count++;
    }
  }

  if (count === 0) return 0;
  return 1 - diff / (count * 255);
}

export function downscaleFrame(frame: GrayFrame, factor: number): GrayFrame {
  const width = Math.floor(frame.width / factor);
  const height = Math.floor(frame.height / factor);
  const data = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let dy = 0; dy < factor; dy++) {
        const row = (y * factor + dy) * frame.width + x * factor;
        for (let dx = 0; dx < factor; dx++) {
          sum += frame.data[row + dx];
        }
      }
      data[y * width + x] = sum / (factor * factor);
    }
  }

  return { width, height, data };
}

/** 縮小時、ブロック内に除外画素が1つでもあればそのブロックごと除外する。 */
export function downscaleTemplate(template: AnchorTemplate, factor: number): AnchorTemplate {
  const width = Math.floor(template.width / factor);
  const height = Math.floor(template.height / factor);
  const gray = new Uint8Array(width * height);
  const mask = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let masked = true;
      for (let dy = 0; dy < factor; dy++) {
        const row = (y * factor + dy) * template.width + x * factor;
        for (let dx = 0; dx < factor; dx++) {
          sum += template.gray[row + dx];
          if (template.mask[row + dx] === 0) masked = false;
        }
      }
      const i = y * width + x;
      gray[i] = sum / (factor * factor);
      mask[i] = masked ? 1 : 0;
    }
  }

  return { id: template.id, label: template.label, width, height, gray, mask };
}

export function scaleTemplate(template: AnchorTemplate, scale: number): AnchorTemplate {
  if (scale === 1) return template;

  const width = Math.max(1, Math.round(template.width * scale));
  const height = Math.max(1, Math.round(template.height * scale));
  const gray = new Uint8Array(width * height);
  const mask = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    const sy = Math.min(template.height - 1, Math.floor(y / scale));
    for (let x = 0; x < width; x++) {
      const sx = Math.min(template.width - 1, Math.floor(x / scale));
      const si = sy * template.width + sx;
      const di = y * width + x;
      gray[di] = template.gray[si];
      mask[di] = template.mask[si];
    }
  }

  return { id: template.id, label: template.label, width, height, gray, mask };
}

export function coarseSearch(frame: GrayFrame, template: AnchorTemplate, topN: number): AnchorCandidate[] {
  const results: AnchorCandidate[] = [];

  for (let y = 0; y + template.height <= frame.height; y++) {
    for (let x = 0; x + template.width <= frame.width; x++) {
      const score = scoreAt(frame, x, y, template);
      if (results.length < topN) {
        results.push({ x, y, score });
        results.sort((a, b) => b.score - a.score);
      } else if (score > results[results.length - 1].score) {
        results[results.length - 1] = { x, y, score };
        results.sort((a, b) => b.score - a.score);
      }
    }
  }

  return results;
}

/**
 * しきい値を超える位置を「すべて」返す(チャット欄の同じ文言が複数行に出るため)。
 * 近すぎる検出は同じものとみなして、一致率が高い方だけを残す。
 */
export function findAllMatches(
  frame: GrayFrame,
  template: AnchorTemplate,
  options: FindAnchorOptions & { minSeparation?: number } = {},
): AnchorCandidate[] {
  const factor = options.coarseFactor ?? 4;
  const threshold = options.threshold ?? 0.95;
  // 縮小すると輪郭がぼけて一致率が下がるため、粗探しの通過ラインは緩めにする
  const coarseThreshold = threshold - 0.1;
  const minSeparation = options.minSeparation ?? Math.floor(template.height / 2) + 1;

  const frameSmall = downscaleFrame(frame, factor);
  const templateSmall = downscaleTemplate(template, factor);
  if (templateSmall.width === 0 || templateSmall.height === 0) return [];

  const refined: AnchorCandidate[] = [];
  for (let y = 0; y + templateSmall.height <= frameSmall.height; y++) {
    for (let x = 0; x + templateSmall.width <= frameSmall.width; x++) {
      if (scoreAt(frameSmall, x, y, templateSmall) < coarseThreshold) continue;

      const best = refineAround(frame, template, x * factor, y * factor, factor);
      if (best.score >= threshold) {
        refined.push(best);
      }
    }
  }

  // 一致率が高い順に、近接する重複を落とす
  refined.sort((a, b) => b.score - a.score);
  const kept: AnchorCandidate[] = [];
  for (const candidate of refined) {
    const duplicate = kept.some(
      (k) =>
        Math.abs(k.x - candidate.x) < minSeparation && Math.abs(k.y - candidate.y) < minSeparation,
    );
    if (!duplicate) kept.push(candidate);
  }

  return kept;
}

function refineAround(
  frame: GrayFrame,
  template: AnchorTemplate,
  centerX: number,
  centerY: number,
  radius: number,
): AnchorCandidate {
  let best: AnchorCandidate = { x: centerX, y: centerY, score: 0 };

  for (let y = centerY - radius; y <= centerY + radius; y++) {
    for (let x = centerX - radius; x <= centerX + radius; x++) {
      const score = scoreAt(frame, x, y, template);
      if (score > best.score) {
        best = { x, y, score };
      }
    }
  }

  return best;
}

export function findAnchor(
  frame: GrayFrame,
  template: AnchorTemplate,
  options: FindAnchorOptions = {},
): AnchorMatch | null {
  const factor = options.coarseFactor ?? 4;
  const scales = options.scales ?? [1];
  const threshold = options.threshold ?? 0.95;
  const topN = options.candidates ?? 5;

  const frameSmall = downscaleFrame(frame, factor);
  let best: AnchorMatch | null = null;

  for (const scale of scales) {
    const scaled = scaleTemplate(template, scale);
    if (scaled.width > frame.width || scaled.height > frame.height) continue;

    const small = downscaleTemplate(scaled, factor);
    if (small.width === 0 || small.height === 0) continue;

    for (const candidate of coarseSearch(frameSmall, small, topN)) {
      const refined = refineAround(frame, scaled, candidate.x * factor, candidate.y * factor, factor);
      if (best === null || refined.score > best.score) {
        best = { ...refined, scale };
      }
    }

    // しきい値に届いた時点で、それ以上の倍率は試さない
    if (best !== null && best.score >= threshold) return best;
  }

  return null;
}
