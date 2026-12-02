// 入場ログから読めたMD名と登録済みの指紋を照合し、キャラ別に記録する。

import { findMdGroup, groupMds, mdNameKey, recognizeMdName, sameMdPrint } from './lib/mdGroups';
import {
  encodeBits, storage, type CharacterEntry, type MdEntry, type PrintEntry, type RecordEntry,
} from './storage';
import type { MdNameResultMessage, MdNameSighting } from './worker/protocol';

// MD名の再検出と、基本情報の名前欄の連続一致を確認する。
let previousFrame: MdNameResultMessage | null = null;

export function resetMdDetection(): void {
  previousFrame = null;
}

type Fingerprint = NonNullable<MdNameResultMessage['characterPrint']>;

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
  characterAdded: boolean;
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

function sameCharacter(a: Fingerprint | null | undefined, b: Fingerprint | null): boolean {
  return !!a && !!b && a.width === b.width && a.height === b.height &&
    a.bits.length === b.bits.length && a.bits.every((byte, i) => byte === b.bits[i]);
}

export function registerMdSightings(frame: MdNameResultMessage): RegisterResult {
  const { sightings, at, characterPrint, currentCharacter } = frame;
  const previous = previousFrame;
  const confirmedName = sameCharacter(previous?.characterPrint, characterPrint);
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
    if (!character && (confirmedName || sightings.some((s) => s.isSelf))) {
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
  const groups = sightings.length ? groupMds(data.mds, prints.mdPrints) : [];

  for (const sighting of sightings) {
    const name = recognizeMdName(sighting);
    let group = findMdGroup(groups, sighting, name);
    if (group) {
      known++;
    } else {
      // 同じフレームの基本情報と入場者名が一致すれば、次の読み取りまで行が残る必要はない。
      const confirmedSelfEntry = !!character && sighting.isSelf;
      if (!confirmedSelfEntry && !previous?.sightings.some((s) => sameMdPrint(s, sighting))) continue;
      const id = crypto.randomUUID();
      const entry = {
        id, textKey: sighting.textKey, bits: encodeBits(sighting.bits), width: sighting.width,
        height: sighting.height, thumbnail: toDataUrl(sighting.thumbnail),
      };
      prints.mdPrints.push(entry);
      const md: MdEntry = { id, name: name ?? '', printId: id, recordOn: 'enter' };
      group = { md, ids: new Set([id]), prints: [{ entry, fingerprint: sighting }] };
      groups.push(group);
      data.mds.push(md);
      added.push(md);
    }
    const { md, ids } = group;
    for (const id of ids) detectedMds.add(id);
    if (!character || !sighting.isSelf || visible.has(md.id)) continue;
    visible.add(md.id);
    if (character.visibleMdIds?.some((id) => ids.has(id))) continue;

    const coolingDown = data.records.some((r) => r.targetType === 'md' && ids.has(r.targetId) &&
      r.characterId === character.id && nextEntryAt(md, r.at) > at);
    if (coolingDown) continue;
    data.records.push({
      id: crypto.randomUUID(), at, characterId: character.id,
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
  return { characterAdded: newCharacter, added, known, recorded };
}

export function deleteMd(id: string): void {
  const data = storage.loadData();
  const prints = storage.loadPrints();
  const group = groupMds(data.mds, prints.mdPrints).find((g) => g.ids.has(id));
  if (!group) return;

  data.mds = data.mds.filter((m) => !group.ids.has(m.id));
  const removed = new Set(group.prints.map((p) => p.entry.id));
  for (const md of data.mds) if (md.printId) removed.delete(md.printId);
  prints.mdPrints = prints.mdPrints.filter((p) => !removed.has(p.id));
  storage.saveData(data);
  storage.savePrints(prints);
}

export function saveMdSettings(id: string, name: string, resetCount: number, minimumHours: number): void {
  if (!Number.isSafeInteger(resetCount) || resetCount < 1 ||
      !Number.isFinite(minimumHours) || minimumHours < 0) return;
  const data = storage.loadData();
  const groups = groupMds(data.mds, storage.loadPrints().mdPrints);
  const edited = groups.find((g) => g.ids.has(id));
  if (!edited) return;
  if (!Number.isFinite(new Date(nextEntryAt({ ...edited.md, resetCount, minimumHours }, Date.now())).getTime())) return;
  const key = mdNameKey(name);
  for (const group of groups) {
    if (group !== edited && (!key || key !== mdNameKey(group.md.name))) continue;
    for (const md of data.mds.filter((m) => group.ids.has(m.id))) {
      md.name = name.trim();
      md.resetCount = resetCount;
      md.minimumHours = minimumHours;
    }
  }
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

export function loadMdOverview() {
  const data = storage.loadData();
  const prints = storage.loadPrints();
  const characters = data.characters.map(({ id, name, printId }) => ({
    id, name, thumbnail: prints.characterPrints.find((p) => p.id === printId)?.thumbnail,
  }));
  const items: MdListItem[] = groupMds(data.mds, prints.mdPrints).map(({ md, ids, prints: groupPrints }) => {
    const rows = new Map<string, CharacterRow>();
    for (const c of characters) rows.set(c.id, { ...c });
    for (const record of data.records) {
      if (record.targetType !== 'md' || !ids.has(record.targetId)) continue;
      const row = rows.get(record.characterId) ?? { id: record.characterId, name: 'キャラ不明（過去の記録）' };
      if (!row.record || row.record.at <= record.at) {
        row.record = record;
        row.nextAt = nextEntryAt(md, record.at);
        rows.set(row.id, row);
      }
    }
    return {
      md,
      print: (groupPrints.find((p) => p.entry.thumbnail) ?? groupPrints[0])?.entry,
      rows: [...rows.values()],
    };
  });
  return { characters, items };
}
