// 検出したMD名の指紋を、登録済みのMDと照合して一覧に追加する。
//
// 文字として読めるわけではないので、名前は後からユーザーが付ける。
// 名前が付くまでは切り抜き画像をラベルとして一覧に表示する(仕様書の方針どおり)。

import { hammingRatio } from './lib/hamming';
import {
  decodeBits, encodeBits, storage, type CharacterEntry, type MdEntry, type PrintEntry, type RecordEntry,
} from './storage';
import type { MdNameResultMessage, MdNameSighting } from './worker/protocol';

/** 同じMD名とみなすビットの差の上限 */
const SAME_PRINT_THRESHOLD = 0.03;
// 未登録のMDは2フレーム連続で見えたときに登録する。
let previousFrame: MdNameResultMessage | null = null;

export function resetMdDetection(): void {
  previousFrame = null;
}

function matchesPrint(sighting: MdNameSighting, print: PrintEntry): boolean {
  if (print.width !== sighting.width || print.height !== sighting.height) return false;
  return hammingRatio(sighting.bits, decodeBits(print.bits)) < SAME_PRINT_THRESHOLD;
}

type Fingerprint = NonNullable<MdNameResultMessage['characterPrint']>;

function matchesSighting(a: Fingerprint, b: Fingerprint): boolean {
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

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// 日本時間の午前5時は UTC の前日20時。端末のタイムゾーンに依存しない。
export function nextEntryAt(md: MdEntry, at: number): number {
  const resetDayStart = Math.floor((at + 4 * HOUR) / DAY) * DAY - 4 * HOUR;
  return Math.max(resetDayStart + (md.resetCount ?? 1) * DAY, at + (md.minimumHours ?? 0) * HOUR);
}

/** 同じ名前欄を見ていた2回の読み取りなら、最初に入場行が見えた時刻を使う。 */
function firstSelfSighting(previous: MdNameResultMessage | null, character: Fingerprint | null, sighting: MdNameSighting, at: number): number {
  const last = previous?.characterPrint;
  if (!previous || !last || !character || last.width !== character.width || last.height !== character.height) return at;
  if (!last.bits.every((byte, i) => byte === character.bits[i])) return at;
  return previous.sightings.some((s) => s.isSelf && matchesSighting(s, sighting)) ? previous.at : at;
}

export function registerMdSightings(frame: MdNameResultMessage): RegisterResult {
  const { sightings, at, characterPrint, currentCharacter } = frame;
  const previous = previousFrame;
  previousFrame = frame;
  const data = storage.loadData();
  const prints = storage.loadPrints();
  const added: MdEntry[] = [];
  const recorded: MdEntry[] = [];
  let known = 0;
  let newCharacter = false;
  let character: CharacterEntry | undefined;
  if (characterPrint) {
    const { width, height, bits } = characterPrint;
    const encoded = encodeBits(bits);
    // 基本情報欄どうしの比較では、似た別名をまとめないよう文字の形を厳密に照合する。
    const print = prints.characterPrints.find((p) => p.width === width && p.height === height && p.bits === encoded);
    character = print && data.characters.find((c) => c.printId === print.id);
    if (!character && sightings.some((s) => s.isSelf)) {
      const id = crypto.randomUUID();
      character = { id, printId: print?.id ?? id, name: `キャラ${data.characters.length + 1}` };
      data.characters.push(character);
      if (!print) {
        prints.characterPrints.push({
          id, width, height, bits: encoded,
          thumbnail: currentCharacter ? toDataUrl(currentCharacter) : undefined,
        });
      }
      newCharacter = true;
    }
  }
  const visible = new Set<string>();
  const detectedMds = new Set<string>();

  for (const sighting of sightings) {
    const print = prints.mdPrints.find((p) => matchesPrint(sighting, p));
    let md = print && data.mds.find((m) => m.printId === print.id);
    if (md) {
      known++;
    } else {
      if (!previous?.sightings.some((s) => matchesSighting(s, sighting))) continue;
      const id = crypto.randomUUID();
      prints.mdPrints.push({
        id, bits: encodeBits(sighting.bits), width: sighting.width,
        height: sighting.height, thumbnail: toDataUrl(sighting.thumbnail),
      });
      md = { id, name: '', printId: id, recordOn: 'enter' };
      data.mds.push(md);
      added.push(md);
    }
    detectedMds.add(md.id);
    if (!character || !sighting.isSelf || visible.has(md.id)) continue;
    visible.add(md.id);
    if (character.visibleMdIds?.includes(md.id)) continue;

    const firstSeen = added.includes(md) ? firstSelfSighting(previous, characterPrint, sighting, at) : at;
    const coolingDown = data.records.some((r) => r.targetType === 'md' && r.targetId === md.id &&
      r.characterId === character.id && nextEntryAt(md, r.at) > firstSeen);
    if (coolingDown) continue;
    data.records.push({
      id: crypto.randomUUID(), at: firstSeen, characterId: character.id,
      targetId: md.id, targetType: 'md', source: 'auto',
    });
    recorded.push(md);
  }
  let visibilityChanged = false;
  for (const c of data.characters) {
    const oldIds = c.visibleMdIds ?? [];
    // 別キャラを操作中でも、チャットから消えた行は次の入場として再検出できる。
    const ids = c === character ? [...visible] : oldIds.filter((id) => detectedMds.has(id));
    if (ids.length !== oldIds.length || ids.some((id) => !oldIds.includes(id))) {
      c.visibleMdIds = ids;
      visibilityChanged = true;
    }
  }
  if (newCharacter || added.length) storage.savePrints(prints);
  if (newCharacter || added.length || recorded.length || visibilityChanged) storage.saveData(data);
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

export function setMdCooldown(id: string, resetCount: number, minimumHours: number): void {
  if (!Number.isSafeInteger(resetCount) || resetCount < 1 ||
      !Number.isFinite(minimumHours) || minimumHours < 0) return;
  const data = storage.loadData();
  const md = data.mds.find((m) => m.id === id);
  if (!md) return;
  if (!Number.isFinite(new Date(nextEntryAt({ ...md, resetCount, minimumHours }, Date.now())).getTime())) return;
  md.resetCount = resetCount;
  md.minimumHours = minimumHours;
  storage.saveData(data);
}

export function cancelEntry(recordId: string): void {
  const data = storage.loadData();
  data.records = data.records.filter((r) => r.id !== recordId || r.targetType !== 'md');
  storage.saveData(data);
}

interface CharacterRow {
  id: string;
  name: string;
  thumbnail?: string;
  record?: RecordEntry;
  nextAt?: number;
}

export interface MdListItem {
  md: MdEntry;
  print?: PrintEntry;
  rows: CharacterRow[];
}

export function loadMdList(): MdListItem[] {
  const data = storage.loadData();
  const prints = storage.loadPrints();

  return data.mds.map((md) => {
    const rows = new Map<string, CharacterRow>();
    for (const c of data.characters) {
      rows.set(c.id, { id: c.id, name: c.name,
        thumbnail: prints.characterPrints.find((p) => p.id === c.printId)?.thumbnail });
    }
    for (const record of data.records) {
      if (record.targetType !== 'md' || record.targetId !== md.id) continue;
      const row = rows.get(record.characterId) ?? { id: record.characterId, name: 'キャラ不明（過去の記録）' };
      if (!row.record || row.record.at <= record.at) {
        row.record = record;
        row.nextAt = nextEntryAt(md, record.at);
        rows.set(row.id, row);
      }
    }
    return {
      md,
      print: prints.mdPrints.find((p) => p.id === md.printId),
      rows: [...rows.values()],
    };
  });
}
