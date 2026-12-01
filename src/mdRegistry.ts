// 検出したMD名の指紋を、登録済みのMDと照合して一覧に追加する。
//
// 文字として読めるわけではないので、名前は後からユーザーが付ける。
// 名前が付くまでは切り抜き画像をラベルとして一覧に表示する(仕様書の方針どおり)。

import { hammingRatio } from './lib/hamming';
import { decodeBits, encodeBits, storage, type CtData, type MdEntry, type PrintEntry } from './storage';
import type { MdNameSighting } from './worker/protocol';

/** 同じMD名とみなすビットの差の上限 */
const SAME_PRINT_THRESHOLD = 0.03;
/** 未登録の指紋をこの回数続けて見たら登録する(一瞬の誤検出で増やさないため) */
const REQUIRED_SIGHTINGS = 2;

interface PendingSighting {
  sighting: MdNameSighting;
  count: number;
}

const pending: PendingSighting[] = [];

function matchesPrint(sighting: MdNameSighting, print: PrintEntry): boolean {
  if (print.width !== sighting.width || print.height !== sighting.height) return false;
  return hammingRatio(sighting.bits, decodeBits(print.bits)) < SAME_PRINT_THRESHOLD;
}

function matchesSighting(a: MdNameSighting, b: MdNameSighting): boolean {
  if (a.width !== b.width || a.height !== b.height) return false;
  return hammingRatio(a.bits, b.bits) < SAME_PRINT_THRESHOLD;
}

function toDataUrl(thumbnail: MdNameSighting['thumbnail']): string | undefined {
  const canvas = document.createElement('canvas');
  canvas.width = thumbnail.width;
  canvas.height = thumbnail.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  // Workerから受け取った配列をそのまま渡せないため、ImageDataが受け付ける形に詰め直す
  const pixels = new Uint8ClampedArray(thumbnail.data.length);
  pixels.set(thumbnail.data);
  ctx.putImageData(new ImageData(pixels, thumbnail.width, thumbnail.height), 0, 0);
  return canvas.toDataURL('image/png');
}

export interface RegisterResult {
  added: MdEntry[];
  known: number;
  /** 自キャラの入場として新しく記録したMD */
  recorded: MdEntry[];
}

/** 同じMDへの入場を短時間に何度も記録しないための間隔 */
const RECORD_COOLDOWN_MS = 60 * 60 * 1000;

/**
 * 自キャラの入場を記録する。
 * チャット欄には同じ行が残り続けるため、直近に記録済みなら何もしない。
 */
function recordEntry(data: CtData, mdId: string, at: number): boolean {
  const recent = data.records.find(
    (r) => r.targetId === mdId && r.targetType === 'md' && at - r.at < RECORD_COOLDOWN_MS,
  );
  if (recent) return false;

  data.records.push({
    id: crypto.randomUUID(),
    at,
    characterId: '',
    targetId: mdId,
    targetType: 'md',
    source: 'auto',
  });
  return true;
}

/**
 * 検出した指紋を処理する。
 * 登録済みなら何もせず、未登録なら数回続けて見えた時点で一覧に追加する。
 */
export function registerMdSightings(sightings: MdNameSighting[], at = Date.now()): RegisterResult {
  const data = storage.loadData();
  const prints = storage.loadPrints();

  const added: MdEntry[] = [];
  const recorded: MdEntry[] = [];
  let known = 0;
  let dataChanged = false;
  const seenThisRound: MdNameSighting[] = [];

  for (const sighting of sightings) {
    const knownPrint = prints.mdPrints.find((p) => matchesPrint(sighting, p));
    if (knownPrint) {
      known++;
      // 登録済みのMDでも、自キャラの入場なら記録する
      const md = data.mds.find((m) => m.printId === knownPrint.id);
      if (md && sighting.isSelf && recordEntry(data, md.id, at)) {
        recorded.push(md);
        dataChanged = true;
      }
      continue;
    }

    // 同じ画面に同じMD名の行が何行も出るため、1回のチェック内での重複は数えない
    if (seenThisRound.some((s) => matchesSighting(s, sighting))) continue;
    seenThisRound.push(sighting);

    const entry = pending.find((p) => matchesSighting(p.sighting, sighting));
    if (!entry) {
      pending.push({ sighting, count: 1 });
      continue;
    }

    entry.count++;
    entry.sighting = sighting;
    if (entry.count < REQUIRED_SIGHTINGS) continue;

    const id = crypto.randomUUID();
    const print: PrintEntry = {
      id,
      bits: encodeBits(sighting.bits),
      width: sighting.width,
      height: sighting.height,
      thumbnail: toDataUrl(sighting.thumbnail),
    };
    const md: MdEntry = { id, name: '', printId: id, recordOn: 'enter' };

    prints.mdPrints.push(print);
    data.mds.push(md);
    added.push(md);
    dataChanged = true;
    pending.splice(pending.indexOf(entry), 1);

    if (sighting.isSelf && recordEntry(data, md.id, at)) {
      recorded.push(md);
    }
  }

  if (added.length > 0) {
    storage.savePrints(prints);
  }
  if (dataChanged) {
    storage.saveData(data);
  }

  return { added, known, recorded };
}

export function renameMd(id: string, name: string): void {
  const data = storage.loadData();
  const md = data.mds.find((m) => m.id === id);
  if (!md) return;
  md.name = name;
  storage.saveData(data);
}

export function deleteMd(id: string): void {
  const data = storage.loadData();
  const prints = storage.loadPrints();
  const md = data.mds.find((m) => m.id === id);
  if (!md) return;

  data.mds = data.mds.filter((m) => m.id !== id);
  prints.mdPrints = prints.mdPrints.filter((p) => p.id !== md.printId);
  storage.saveData(data);
  storage.savePrints(prints);
}

export interface MdListItem {
  md: MdEntry;
  print?: PrintEntry;
  /** 自キャラの最終入場時刻 */
  lastEntryAt?: number;
}

export function loadMdList(): MdListItem[] {
  const data = storage.loadData();
  const prints = storage.loadPrints();

  return data.mds.map((md) => {
    const entries = data.records.filter((r) => r.targetType === 'md' && r.targetId === md.id);
    return {
      md,
      print: prints.mdPrints.find((p) => p.id === md.printId),
      lastEntryAt: entries.length > 0 ? Math.max(...entries.map((r) => r.at)) : undefined,
    };
  });
}
