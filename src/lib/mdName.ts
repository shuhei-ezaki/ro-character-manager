// チャット欄の「メモリアルダンジョン[○○]に入場しました」行から、
// 間に挟まれた○○の部分をMD名として切り出す。
//
// 文字として読む(OCR)のではなく、固定の文言をテンプレートとして探し、
// その間の見た目を指紋にして同じMDかどうかを見分ける。

import type { BinaryMap } from './binary';
import { columnRuns, fingerprintRegion, hasTextIn, type Rect, type TextFingerprint } from './textMask';
import { findTextMatches, textScoreAt, type TextTemplate } from './textMatch';

/** チャット1行ぶんの高さ(実機で計測)。折り返した続きは次の行に出る。 */
export const CHAT_LINE_HEIGHT = 14;

/** 括弧1文字の幅の上限(実機では3px)。これより太ければ括弧ではない */
const MAX_PAREN_WIDTH = 4;
/** 開き括弧の手前にある空白の幅の下限(文字間の隙間は1px程度) */
const MIN_SPACE_BEFORE_PAREN = 3;
/**
 * 本文が途切れたとみなす空白の幅。
 * チャット欄の外はゲーム画面なので、明るい部分が文字として拾われる。
 * 本文中の空白はせいぜい数pxなので、大きく空いたらそこで行は終わりとみなす。
 */
const MAX_TEXT_GAP = 12;
/**
 * プレフィックステンプレートの左端から、実際の文字が始まるまでの余白。
 * 折り返した行もこの位置から始まる。手前にはチャット欄の枠線があるので、
 * そこから読むと枠線を文字として拾ってしまう。
 */
const PREFIX_LEFT_MARGIN = 4;

// 入場者名を囲む半角括弧の字形。数字や名前中の細い文字とは区別する。
function actorParen(close: boolean): TextTemplate {
  const strokes = [2, 1, 1, 0, 0, 0, 0, 0, 1, 1, 2];
  const bits = new Uint8Array(strokes.length * 3);
  strokes.forEach((x, y) => { bits[y * 3 + (close ? 2 - x : x)] = 1; });
  return { id: close ? ')' : '(', label: close ? ')' : '(', width: 3, height: strokes.length, bits };
}
const OPEN_ACTOR = actorParen(false);
const CLOSE_ACTOR = actorParen(true);

export interface MdNameCandidate {
  /** MD名部分の範囲(余白を切り詰めたあと、フレーム座標) */
  rect: Rect;
  /** 折り返した名前を画面上の複数の領域から再構成する場合。 */
  parts?: Rect[];
  fingerprint: TextFingerprint;
  /** 前後の固定文言の一致率のうち低い方 */
  score: number;
  /**
   * 行末の括弧内に出るキャラ名。
   * 「〜に入場しました： <ID>（<キャラ名>）」の括弧の中を切り出したもの。
   * 折り返した行をつないでから切り出すため、指紋の座標は画面上の位置とは対応しない。
   */
  actor?: { fingerprint: TextFingerprint };
}

export interface FindMdNamesOptions {
  /** 背景を除いた入場ログの文字だけのマスクで、MD名・後置文言の折り返しも探す。 */
  wrapped?: boolean;
  threshold?: number;
  /** MD名の最大幅(これを超えて離れた位置のサフィックスは別の行とみなす) */
  maxNameWidth?: number;
  /** 行の上下ブレをどこまで許容するか */
  rowTolerance?: number;
  /** 1行の最大幅(折り返し判定とキャラ名探索の範囲) */
  maxLineWidth?: number;
}

export function findMdNames(
  binary: BinaryMap,
  prefix: TextTemplate,
  suffix: TextTemplate,
  options: FindMdNamesOptions = {},
): MdNameCandidate[] {
  const threshold = options.threshold ?? 0.6;
  const maxNameWidth = options.maxNameWidth ?? 400;
  const rowTolerance = options.rowTolerance ?? 2;
  const maxLineWidth = options.maxLineWidth ?? 600;

  const prefixHits = findTextMatches(binary, prefix, { threshold });
  const results: MdNameCandidate[] = [];

  for (const prefixHit of prefixHits) {
    const prefixRows = new Set(prefixHits.filter((h) => Math.abs(h.x - prefixHit.x) <= 2).map((h) => h.y));
    const nameLeft = prefixHit.x + prefix.width;
    const suffixHit = findSuffixOnSameRow(
      binary,
      suffix,
      nameLeft,
      prefixHit.y,
      maxNameWidth,
      rowTolerance,
      threshold,
    );
    const search: ActorSearch = {
      lineLeft: prefixHit.x, rowY: prefixHit.y, rowHeight: prefix.height, tailStart: nameLeft,
      maxLineWidth, prefixRows,
    };
    if (!suffixHit) {
      if (options.wrapped) {
        const candidate = wrappedName(binary, search, suffix, maxNameWidth, threshold, prefixHit.score);
        if (candidate) results.push(candidate);
      }
      continue;
    }

    const region: Rect = {
      x: nameLeft,
      y: prefixHit.y,
      width: suffixHit.x - nameLeft,
      height: prefix.height,
    };
    if (region.width <= 0) continue;

    // 範囲は前後の固定文言で確定しているので、切り詰めずにそのまま指紋にする
    const fingerprint = fingerprintRegion(binary, region, false);
    if (!fingerprint) continue;

    results.push({
      rect: fingerprint.rect,
      fingerprint,
      score: Math.min(prefixHit.score, suffixHit.score),
      actor:
        findActorName(binary, { ...search, tailStart: suffixHit.x + suffix.width, rowY: suffixHit.y }) ?? undefined,
    });
  }

  // 画面の上から順に並べる
  results.sort((a, b) => a.rect.y - b.rect.y);
  return results;
}

/**
 * プレフィックスの右側、同じ行の高さにあるサフィックスを探す。
 * 「しきい値を最初に超えた位置」ではなく「一番よく一致する位置」を返す。
 * そうしないと二値化の揺れで切り出し幅が1pxずれ、同じMDでも指紋が変わってしまう。
 */
function findSuffixOnSameRow(
  binary: BinaryMap,
  suffix: TextTemplate,
  fromX: number,
  rowY: number,
  maxNameWidth: number,
  rowTolerance: number,
  threshold: number,
): TextMatchResult | null {
  const maxX = Math.min(fromX + maxNameWidth, binary.width - suffix.width);
  let best: TextMatchResult | null = null;

  for (let x = fromX; x <= maxX; x++) {
    for (let dy = -rowTolerance; dy <= rowTolerance; dy++) {
      const score = textScoreAt(binary, x, rowY + dy, suffix);
      if (score >= threshold && (best === null || score > best.score)) {
        best = { x, y: rowY + dy, score };
      }
    }
  }

  return best;
}

interface TextMatchResult {
  x: number;
  y: number;
  score: number;
}

interface ActorSearch {
  /** 行の左端(折り返した続きの行はここから始まる) */
  lineLeft: number;
  /** 固定文言の後ろ、本文の続きが始まる位置 */
  tailStart: number;
  rowY: number;
  rowHeight: number;
  maxLineWidth: number;
  /** 別の入場メッセージが始まる行(折り返しと区別するため) */
  prefixRows: Set<number>;
}

interface TailSegment {
  x: number;
  y: number;
  width: number;
}

/**
 * 固定文言より後ろの本文を、折り返しをたどって集める。
 * チャット欄は幅が狭いため、1件の入場メッセージが2〜3行にまたがることがある。
 */
function collectTailSegments(binary: BinaryMap, search: ActorSearch, stopAtClosingParen = true): TailSegment[] {
  const { lineLeft, tailStart, rowY, rowHeight, maxLineWidth, prefixRows } = search;
  const segments: TailSegment[] = [];

  let row = rowY;
  let rowStart = tailStart;

  for (let i = 0; i < 4; i++) {
    const runs = columnRuns(binary, {
      x: rowStart,
      y: row,
      width: Math.min(lineLeft + maxLineWidth, binary.width) - rowStart,
      height: rowHeight,
    });

    const textEnd = findTextEnd(runs, rowStart);
    if (textEnd !== null) {
      segments.push({ x: rowStart, y: row, width: textEnd - rowStart + 1 });
      if (stopAtClosingParen && parenAt(binary, textEnd - CLOSE_ACTOR.width + 1, row, rowHeight, CLOSE_ACTOR)) break;
    }

    const nextRow = row + CHAT_LINE_HEIGHT;
    if (prefixRows.has(nextRow)) break;
    if (!hasTextIn(binary, { x: lineLeft + PREFIX_LEFT_MARGIN, y: nextRow, width: 24, height: rowHeight })) break;

    row = nextRow;
    rowStart = lineLeft + PREFIX_LEFT_MARGIN;
  }

  return segments;
}

function wrappedName(
  binary: BinaryMap, search: ActorSearch, suffix: TextTemplate,
  maxNameWidth: number, threshold: number, prefixScore: number,
): MdNameCandidate | null {
  const segments = collectTailSegments(binary, search, false);
  if (!segments.some((s) => s.y > search.rowY)) return null;
  // 後置文のテンプレートには末尾の余白も含まれる。行末の文字で打ち切った分を戻す。
  const last = segments[segments.length - 1];
  last.width = Math.min(last.width + MAX_TEXT_GAP, binary.width - last.x);
  const line = stitchSegments(binary, segments, search.rowHeight);
  const hit = findSuffixOnSameRow(line, suffix, 0, 0, maxNameWidth, 0, threshold);
  if (!hit || hit.x === 0) return null;
  const fingerprint = fingerprintRegion(line, { x: 0, y: 0, width: hit.x, height: line.height }, false);
  if (!fingerprint) return null;
  let offset = 0;
  const parts: Rect[] = [];
  for (const segment of segments) {
    const width = Math.min(segment.width, hit.x - offset);
    if (width > 0) parts.push({ ...segment, width, height: line.height });
    const tail = hit.x + suffix.width - offset;
    if (tail > 0 && tail <= segment.width && parts.length > 0) {
      const actor = findActorName(binary, { ...search, rowY: segment.y, tailStart: segment.x + tail });
      return { rect: parts[0], parts, fingerprint, score: Math.min(prefixScore, hit.score), actor: actor ?? undefined };
    }
    offset += segment.width + 1;
  }
  return null;
}

function parenAt(binary: BinaryMap, x: number, row: number, height: number, template: TextTemplate): boolean {
  for (let y = row; y <= row + height - template.height; y++) {
    if (textScoreAt(binary, x, y, template) === 1) return true;
  }
  return false;
}

/** 大きく空いた所で打ち切り、本文の終わりの列を返す。文字が無ければ null。 */
function findTextEnd(runs: { start: number; end: number }[], rowStart: number): number | null {
  if (runs.length === 0) return null;
  if (runs[0].start - rowStart > MAX_TEXT_GAP) return null;

  let end = runs[0].end;
  for (let i = 1; i < runs.length; i++) {
    if (runs[i].start - end - 1 > MAX_TEXT_GAP) break;
    end = runs[i].end;
  }
  return end;
}

/**
 * 折り返した行を横につなぎ、1行ぶんとして扱えるようにする。
 * 行の切れ目には1列だけ空きを入れて、文字どうしがつながらないようにする
 * (空白と見分けがつく程度の狭い隙間にしておく)。
 */
function stitchSegments(binary: BinaryMap, segments: TailSegment[], height: number): BinaryMap {
  const width = segments.reduce((sum, s) => sum + s.width, 0) + Math.max(0, segments.length - 1);
  if (width <= 0) return { width: 0, height: 0, data: new Uint8Array(0) };

  const data = new Uint8Array(width * height);
  let offset = 0;

  for (const segment of segments) {
    for (let y = 0; y < height; y++) {
      const srcY = segment.y + y;
      if (srcY < 0 || srcY >= binary.height) continue;
      for (let x = 0; x < segment.width; x++) {
        const srcX = segment.x + x;
        if (srcX < 0 || srcX >= binary.width) continue;
        data[y * width + offset + x] = binary.data[srcY * binary.width + srcX];
      }
    }
    offset += segment.width + 1;
  }

  return { width, height, data };
}

/**
 * 「〜に入場しました： <ID>（<キャラ名>）」の括弧の中を切り出す。
 *
 * 括弧は3px幅しかなくテンプレート照合では安定しないため、
 * 「文字がある列のまとまり」の並びから括弧を見つける。
 * 閉じ括弧は本文の最後、開き括弧は「細くて手前に空白がある」まとまり。
 * 名前の中に空白が入ることがある(例: 相川 紗帆)ので、単純に最後の空白では切らない。
 */
function findActorName(binary: BinaryMap, search: ActorSearch): { fingerprint: TextFingerprint } | null {
  const segments = collectTailSegments(binary, search);
  if (segments.length === 0) return null;

  const line = stitchSegments(binary, segments, search.rowHeight);
  if (line.width === 0) return null;

  // 閉じ括弧が読めた行で完結する。名前内のピリオドや細字を開き括弧と取り違えない。
  const closeX = line.width - CLOSE_ACTOR.width;
  if (parenAt(line, closeX, 0, line.height, CLOSE_ACTOR)) {
    for (let x = 0; x + OPEN_ACTOR.width < closeX; x++) {
      if (!parenAt(line, x, 0, line.height, OPEN_ACTOR)) continue;
      const start = x + OPEN_ACTOR.width;
      const fingerprint = fingerprintRegion(line, { x: start, y: 0, width: closeX - start, height: line.height });
      return fingerprint ? { fingerprint } : null;
    }
  }

  const runs = columnRuns(line, { x: 0, y: 0, width: line.width, height: line.height });
  if (runs.length < 3) return null;

  const close = runs[runs.length - 1];
  if (close.end - close.start > MAX_PAREN_WIDTH) return null;

  let open: { start: number; end: number } | null = null;
  for (let i = runs.length - 2; i >= 1; i--) {
    const run = runs[i];
    const gapBefore = run.start - runs[i - 1].end - 1;
    if (run.end - run.start <= MAX_PAREN_WIDTH && gapBefore >= MIN_SPACE_BEFORE_PAREN) {
      open = run;
      break;
    }
  }
  if (!open) return null;

  const width = close.start - open.end - 1;
  if (width <= 0) return null;

  const fingerprint = fingerprintRegion(line, { x: open.end + 1, y: 0, width, height: line.height });
  if (!fingerprint) return null;

  return { fingerprint };
}
